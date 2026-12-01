/**
 * Autosave, startup recovery and conflict handling: the bridge between a session and a repository.
 *
 * It is a small coordinator, not a second source of truth. The project store stays the only place
 * the current project lives. This file only WATCHES it, decides when to write it, and reports how
 * that is going in the save-status store. Loading a project into the editor always goes through the
 * `loadProject` command (which validates and clears history), never around it.
 *
 * WHEN A SAVE HAPPENS
 *   - A change to the project starts (or restarts) a timer of `debounceMs` (1 s). Typing, dragging and
 *     resizing change the project many times a second; each change just pushes the timer back, so the
 *     burst becomes one write. If edits never pause, `maxWaitMs` (5 s) forces a write anyway.
 *   - While a transaction is open (a drag in progress, a field being edited) the timer does not write:
 *     the disk only receives finished edits. When the transaction ends the save is scheduled again.
 *     A cancelled transaction puts the old project back, so nothing cancelled can be saved.
 *   - Leaving the page (`flush`, called from the UI on visibilitychange/pagehide) writes at once. It
 *     writes the project as of the last COMPLETED edit: an unfinished drag or field edit is left out,
 *     while every earlier finished edit is included. (An unfinished edit is lost if the page then dies.)
 *
 * WHAT "UNSAVED" MEANS. The project is immutable, so "is there something to save" is one comparison:
 * `store.project !== savedProject` (the very object that was last written, or read at startup). It
 * needs no dirty flag that could drift, and it makes undo behave: undoing back to the saved object is
 * not a change at all, and undoing to anything else is.
 *
 * ORDER OF WRITES. At most ONE write is in flight. A write always sends the project as it is when the
 * write STARTS, never one captured earlier by a timer. Edits made while a write runs are picked up by
 * exactly one follow-up write when it finishes. So an older save can never land after a newer one.
 *
 * CONFLICTS. Every write carries the revision this tab last saw (compare-and-set, see
 * `repository.ts`). If storage holds another revision, nothing is written, autosave PAUSES, and the
 * status becomes `conflict` with the user's changes still on screen. The user then chooses
 * `loadLatest` (take the stored version, discarding local changes) or `keepLocalAsCopy` (save the local
 * version as a new project and carry on with that). Nothing bypasses a conflict until one is chosen.
 *
 * FAILURES. A failed write leaves `savedProject` unchanged, so the project stays "unsaved", the status is
 * `error` with the reason, and the next edit or `retry()` tries again. A failure is never reported as saved.
 *
 * REMAINING DATA-LOSS WINDOW. IndexedDB writes are asynchronous and the browser may close the page before
 * one finishes. `flush` starts the write as early as the browser allows (when the tab is hidden), which
 * covers nearly all cases, but cannot be guaranteed on a crash, a killed process or a power cut. Up to
 * `debounceMs` of the latest edits (and, by design, an unfinished drag or field edit) can be lost that way.
 */
import { copyProject, createEmptyProject } from '../domain/projectOperations'
import { fail, ok, type Result } from '../domain/result'
import type { MotionProject } from '../domain/types'
import type { ProjectRepository, SaveOutcome } from '../persistence/repository'
import type { PersistenceState } from './persistenceStore'
import type { EditorSession } from './session'

export const DEFAULT_DEBOUNCE_MS = 1000
export const DEFAULT_MAX_WAIT_MS = 5000

/**
 * What an operation that changes WHICH project is open reports. `unsaved: true` means the operation was
 * refused only because the open project has changes that could not be saved; the caller may ask the
 * user whether to discard them and try again with a mode that allows it.
 */
export type ManageResult = { ok: true; message?: string } | { ok: false; error: string; unsaved?: boolean }

/**
 * What `settle` does about the open project's unsaved changes before it is left:
 *   require  save them, and refuse if that fails or is impossible (a conflict)
 *   try      try to save them, and carry on without them if that fails (the user agreed to discard)
 *   skip     do not save at all (the project is being deleted)
 */
export type SettleMode = 'require' | 'try' | 'skip'

export interface PersistenceOptions {
  debounceMs?: number
  maxWaitMs?: number
}

export interface ProjectPersistence {
  /** Opens the project to start with and begins watching for changes. Resolves when the editor is ready. */
  start: () => Promise<void>
  /** Writes pending changes now and resolves when storage has answered. Does nothing if there is nothing to save. */
  flush: () => Promise<void>
  /** After a failed save: tries again now. */
  retry: () => Promise<void>
  /** Conflict choice 1: replace the editor's project with the stored one. Local changes are discarded. */
  loadLatest: () => Promise<Result<void>>
  /** Conflict choice 2: save the local project as a new project and continue with that one. */
  keepLocalAsCopy: () => Promise<Result<void>>
  /** True when closing the page now could lose work the user can still see: a failed save, a conflict, a write in flight. */
  hasRiskOfLoss: () => boolean

  // ---- Used by projectManagement.ts to change which project is open ----
  /** Sets (or, with 0, clears) the notice about saved projects that cannot be opened. */
  reportDamaged: (count: number) => void
  /** The id of the open project (the one autosave writes to), or `null` before startup has finished. */
  currentProjectId: () => string | null
  /** The open project as of its last COMPLETED edit (what autosave would write, and what an export contains). */
  currentProject: () => MotionProject
  /**
   * Gets the open project ready to be left: ends an open gesture or field edit (finished, not dropped),
   * stops the autosave timer, waits for a write in flight, then saves what is unsaved according to `mode`.
   * Call `switchTo` right afterwards.
   */
  settle: (mode: SettleMode) => Promise<ManageResult>
  /**
   * Makes `project` (just read from storage, or just created there at `storedRevision`) the open project:
   * it goes through `loadProject` (validated, history cleared), the selection is cleared, a conflict is
   * forgotten, and it becomes the project to restore after a reload. Refuses, changing nothing, if the
   * open project changed after `settle`.
   */
  switchTo: (project: MotionProject, storedRevision: number) => Promise<ManageResult>
  /** Stops watching and clears timers. A write already in flight still finishes, but its result is ignored. */
  dispose: () => void
}

export function createProjectPersistence(
  session: EditorSession,
  repository: ProjectRepository,
  options: PersistenceOptions = {},
): ProjectPersistence {
  const { project: projectStore, history: historyStore, persistence: statusStore } = session.stores
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS
  const maxWaitMs = options.maxWaitMs ?? DEFAULT_MAX_WAIT_MS

  // ---- What this tab knows about storage ----
  /** The project the editor is working on, as far as storage is concerned. */
  let trackedId: string | null = null
  /** The revision this tab last saw for `trackedId`. `null` means "not stored yet". */
  let revision: number | null = null
  /** The exact project object that is in storage (written, or read at startup). `null` if none is. */
  let savedProject: MotionProject | null = null

  // ---- Lifecycle ----
  let started = false
  let ready = false
  let disposed = false
  /** True while WE are putting a project into the store (startup, conflict choices): those changes are not edits. */
  let adopting = false
  /** True from a conflict until the user chooses. Autosave does nothing meanwhile. */
  let conflict = false
  /** Bumped whenever the tracked project is swapped, so a write that was in flight for the old one is ignored. */
  let epoch = 0
  let lastOpenedMarked: string | null = null

  // ---- Scheduling ----
  let timer: ReturnType<typeof setTimeout> | null = null
  let firstChangeAt: number | null = null
  let inFlight: Promise<void> | null = null

  const unsubscribe: Array<() => void> = []

  const setStatus = (patch: Partial<PersistenceState>) => {
    if (!disposed) statusStore.setState(patch)
  }

  const isDirty = () => projectStore.getState().project !== savedProject
  /**
   * The project as of the last COMPLETED edit. While a transaction is open (a drag, a field being
   * typed in) the store already holds its unfinished value, but the transaction remembers the project
   * as it was when it began, which includes every earlier finished edit. Writing that one means an
   * unfinished gesture never reaches the disk, not even when the page is being hidden.
   */
  const committedProject = (): MotionProject => historyStore.getState().open?.before.project ?? projectStore.getState().project
  const isTransactionOpen = () => historyStore.getState().open !== null

  const clearTimer = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  const schedule = () => {
    clearTimer()
    const now = Date.now()
    firstChangeAt ??= now
    // Wait for quiet, but never longer than `maxWaitMs` since the first unsaved change.
    const wait = Math.max(0, Math.min(debounceMs, maxWaitMs - (now - firstChangeAt)))
    timer = setTimeout(onTimer, wait)
  }

  const onTimer = () => {
    timer = null
    // Mid-gesture: do not write a half-finished edit. The history subscription calls `onChange`
    // when the transaction ends, which schedules the save again.
    if (isTransactionOpen()) return
    void saveNow()
  }

  /** Called whenever the project changes or a transaction ends. Decides the status and (re)schedules. */
  const onChange = () => {
    if (!ready || disposed || adopting || conflict) return
    if (!isDirty()) {
      // Back to exactly what is stored (an undo, or a cancelled gesture): nothing to write.
      clearTimer()
      firstChangeAt = null
      if (!inFlight) setStatus({ status: 'saved', message: null })
      return
    }
    if (!inFlight) setStatus({ status: 'unsaved', message: null })
    // A transaction in progress keeps the timer running (so max-wait still counts) but `onTimer` will not write.
    schedule()
  }

  // ---- Writing ----

  const saveNow = (): Promise<void> => {
    clearTimer()
    if (disposed || !ready || conflict) return Promise.resolve()
    if (inFlight) return inFlight // its completion schedules the follow-up if more changed
    if (committedProject() === savedProject) {
      // Everything finished is already stored. An unfinished edit (open transaction) is still unsaved.
      if (!isDirty()) setStatus({ status: 'saved', message: null })
      return Promise.resolve()
    }
    const running = writeCurrentProject().finally(() => {
      if (inFlight === running) inFlight = null
    })
    inFlight = running
    return running
  }

  const writeCurrentProject = async (): Promise<void> => {
    // Read the project NOW, at the moment the write starts: never one captured when a timer was set,
    // and never an unfinished edit (see `committedProject`).
    const project = committedProject()
    const startedEpoch = epoch
    if (project.id !== trackedId) {
      setStatus({ status: 'error', message: 'The open project changed unexpectedly, so it was not saved' })
      return
    }
    firstChangeAt = null
    setStatus({ status: 'saving', message: null })

    const outcome = await repository.save(project, revision)
    // The tracked project was swapped, or the session was disposed, while storage was busy: this result is about the past.
    if (disposed || startedEpoch !== epoch) return

    if (outcome.status === 'saved') {
      revision = outcome.revision
      savedProject = project
      if (lastOpenedMarked !== project.id) {
        lastOpenedMarked = project.id
        void repository.setLastOpenedId(project.id)
      }
      if (isDirty()) {
        // Edited while writing: exactly one follow-up write, with whatever is newest by then.
        setStatus({ status: 'unsaved', savedAt: outcome.updatedAt, message: null })
        schedule()
      } else {
        setStatus({ status: 'saved', savedAt: outcome.updatedAt, message: null })
      }
      return
    }

    if (outcome.status === 'conflict') {
      conflict = true
      clearTimer()
      setStatus({
        status: 'conflict',
        message:
          outcome.storedRevision === null
            ? 'This project was removed or can no longer be read in storage (another tab?). Your changes are still here.'
            : 'This project was changed in another tab. Your changes are still here.',
      })
      return
    }

    // A failed write must never look like a saved one: `savedProject` stays as it was, so the project stays dirty.
    setStatus({ status: 'error', message: outcome.message })
  }

  // ---- Putting a project into the editor ----

  /** Loads a project that came from storage through the validating `loadProject` command, and records that it matches storage. */
  const adopt = (project: MotionProject, storedRevision: number): Result<void> => {
    adopting = true
    try {
      const loaded = session.commands.loadProject(project)
      if (!loaded.ok) return loaded
      const current = projectStore.getState().project
      trackedId = current.id
      revision = storedRevision
      savedProject = current
      epoch += 1
      firstChangeAt = null
      clearTimer()
      return ok(undefined)
    } finally {
      adopting = false
    }
  }

  const markOpened = (id: string) => {
    lastOpenedMarked = id
    void repository.setLastOpenedId(id)
  }

  /** Storage cannot be used right now: keep editing in memory, say so, and let a later save try to create the record. */
  const continueInMemory = (message: string) => {
    trackedId = projectStore.getState().project.id
    revision = null
    savedProject = null
    ready = true
    setStatus({ status: 'error', message: `Saved projects could not be opened (${message}). Changes are kept in memory only.` })
  }

  /**
   * Keeps the toolbar's notice about unreadable saved projects true. Startup sets it, and the project list calls
   * this every time it is read, so deleting a damaged record in the Projects dialog removes the notice instead
   * of leaving a message about something that is gone.
   */
  const reportDamaged = (count: number) => {
    const text = count === 1 ? '1 saved project could not be opened' : `${count} saved projects could not be opened`
    setStatus({ notice: count > 0 ? `${text}. They were left untouched in storage. Open Projects to back them up or delete them.` : null })
  }

  const start = async (): Promise<void> => {
    if (started) return
    started = true
    setStatus({ status: 'loading', message: null, notice: null })

    unsubscribe.push(
      projectStore.subscribe((state, previous) => {
        if (state.project !== previous.project) onChange()
      }),
      // A transaction ending can leave the project unchanged in value but the timer deferred: re-check.
      historyStore.subscribe((state, previous) => {
        if (previous.open !== null && state.open === null) onChange()
      }),
    )

    let damagedCount = 0
    const lastOpenedId = await repository.getLastOpenedId()

    /** Tries one record. Returns 'loaded', 'skipped' (missing or damaged) or 'failed' (storage trouble). */
    const tryOpen = async (id: string): Promise<'loaded' | 'skipped' | 'failed'> => {
      const outcome = await repository.load(id)
      if (disposed) return 'failed'
      if (outcome.status === 'failed') {
        continueInMemory(outcome.message)
        return 'failed'
      }
      if (outcome.status === 'damaged') {
        damagedCount += 1 // left in storage exactly as it is: nothing recoverable is destroyed
        return 'skipped'
      }
      if (outcome.status === 'missing') return 'skipped'
      const adopted = adopt(outcome.stored.project, outcome.stored.revision)
      if (!adopted.ok) {
        damagedCount += 1
        return 'skipped'
      }
      ready = true
      markOpened(id)
      setStatus({ status: 'saved', savedAt: outcome.stored.updatedAt, message: null })
      return 'loaded'
    }

    const finish = () => {
      if (damagedCount > 0 && !disposed) reportDamaged(damagedCount)
    }

    if (lastOpenedId !== null) {
      const result = await tryOpen(lastOpenedId)
      if (result !== 'skipped') return finish()
    }

    const listing = await repository.list()
    if (disposed) return
    if (listing.status === 'failed') {
      continueInMemory(listing.message)
      return
    }
    for (const summary of listing.projects) {
      if (summary.id === lastOpenedId) continue
      if (summary.damaged !== null) {
        damagedCount += 1
        continue
      }
      const result = await tryOpen(summary.id)
      if (result !== 'skipped') return finish()
    }

    // Nothing usable is stored: an empty project becomes the first saved project.
    // `save(…, null)` means "create": it can never overwrite a record, damaged or not, that has the same id.
    // If a record (say a damaged one) already uses the id, the project gets a fresh id and tries again,
    // so the fallback always lands NEXT TO whatever is stored, never on top of it.
    let created: SaveOutcome = { status: 'failed', kind: 'error', message: 'not tried' }
    let initial = projectStore.getState().project
    for (let attempt = 0; attempt < 3; attempt += 1) {
      trackedId = initial.id
      revision = null
      savedProject = null
      created = await repository.save(initial, null)
      if (disposed) return
      if (created.status !== 'conflict') break
      adopting = true
      try {
        session.commands.loadProject(createEmptyProject())
      } finally {
        adopting = false
      }
      initial = projectStore.getState().project
    }
    ready = true // only now: an edit while the first record was being created would race with it
    if (created.status === 'saved') {
      revision = created.revision
      savedProject = initial
      markOpened(initial.id)
      setStatus({ status: 'saved', savedAt: created.updatedAt, message: null })
    } else if (created.status === 'failed') {
      continueInMemory(created.message)
    } else {
      conflict = true
      setStatus({ status: 'conflict', message: 'Could not create a new project: its id is already used in storage. Your changes are still here.' })
    }
    finish()
  }

  // ---- Public operations ----

  const flush = async (): Promise<void> => {
    // A few rounds at most: each writes the newest project, so edits made while writing are covered by the next round.
    for (let round = 0; round < 5; round += 1) {
      clearTimer()
      if (inFlight) await inFlight
      if (disposed || !ready || conflict || committedProject() === savedProject) return
      await saveNow()
      if (statusStore.getState().status === 'error') return // do not hammer a failing storage
    }
  }

  const retry = async (): Promise<void> => {
    if (statusStore.getState().status !== 'error') return
    await saveNow()
  }

  const loadLatest = async (): Promise<Result<void>> => {
    if (!conflict || trackedId === null) return fail('There is no conflict to resolve')
    const outcome = await repository.load(trackedId)
    if (disposed) return fail('The editor was closed')
    if (outcome.status === 'missing') {
      return fail('The stored project no longer exists. Keep your version as a copy instead.')
    }
    if (outcome.status === 'damaged') return fail(`The stored version cannot be opened (${outcome.reason}). Keep your version as a copy instead.`)
    if (outcome.status === 'failed') return fail(`Could not read storage: ${outcome.message}`)

    const adopted = adopt(outcome.stored.project, outcome.stored.revision)
    if (!adopted.ok) return adopted
    conflict = false
    setStatus({ status: 'saved', savedAt: outcome.stored.updatedAt, message: null })
    return ok(undefined)
  }

  const keepLocalAsCopy = async (): Promise<Result<void>> => {
    if (!conflict) return fail('There is no conflict to resolve')
    const local = projectStore.getState().project
    const copy = copyProject(local)
    const outcome = await repository.save(copy, null)
    if (disposed) return fail('The editor was closed')
    if (outcome.status === 'failed') return fail(`Could not save the copy: ${outcome.message}`)
    if (outcome.status === 'conflict') return fail('Could not save the copy because its id is already in use. Try again.')

    // The copy is now the open project. It goes through `loadProject` like any project from storage.
    const adopted = adopt(copy, outcome.revision)
    if (!adopted.ok) return adopted
    conflict = false
    markOpened(copy.id)
    setStatus({ status: 'saved', savedAt: outcome.updatedAt, message: null })
    return ok(undefined)
  }

  const currentProjectId = (): string | null => trackedId

  const currentProject = (): MotionProject => committedProject()

  /** The project as it was when `settle` finished. `switchTo` refuses if the open project is no longer this one. */
  let settledProject: MotionProject | null = null

  const settle = async (mode: SettleMode): Promise<ManageResult> => {
    if (disposed || !ready) return { ok: false, error: 'The editor is still loading' }
    // A drag or a field being edited is FINISHED here, not dropped: the work is kept and then saved below.
    session.commands.endTransaction()
    clearTimer()
    if (inFlight) await inFlight

    // A project that was never stored and has nothing in it (storage was unavailable at startup and nothing
    // was drawn) holds no work, so leaving it must not ask the user to discard anything.
    const holdsWork = () => committedProject() !== savedProject && !(savedProject === null && committedProject().elements.length === 0)
    if (mode !== 'skip' && !conflict && holdsWork()) await saveNow()

    if (mode === 'require' && (conflict || holdsWork())) {
      const reason = conflict
        ? 'This project was changed in another tab, so your changes here cannot be saved'
        : `Your changes to this project could not be saved${statusStore.getState().message ? ` (${statusStore.getState().message})` : ''}`
      return { ok: false, unsaved: true, error: reason }
    }
    settledProject = projectStore.getState().project
    return { ok: true }
  }

  const switchTo = async (project: MotionProject, storedRevision: number): Promise<ManageResult> => {
    if (disposed) return { ok: false, error: 'The editor was closed' }
    // Between `settle` and now an edit could have slipped in. Opening another project would throw it away
    // silently, so refuse: nothing is lost and the caller can try again.
    if (inFlight || settledProject === null || projectStore.getState().project !== settledProject) {
      return { ok: false, error: 'The project changed while switching. Nothing was lost; try again.' }
    }
    const adopted = adopt(project, storedRevision)
    if (!adopted.ok) return { ok: false, error: adopted.error }
    // Duplicated projects share element ids, so a selection could survive `loadProject`. A different project starts with nothing selected.
    session.commands.selectElement(null)
    settledProject = null
    conflict = false
    lastOpenedMarked = project.id
    await repository.setLastOpenedId(project.id) // awaited: a reload right after switching must reopen THIS project
    setStatus({ status: 'saved', message: null })
    return { ok: true }
  }

  const hasRiskOfLoss = (): boolean => {
    const { status } = statusStore.getState()
    return status === 'error' || status === 'conflict' || status === 'saving'
  }

  const dispose = () => {
    disposed = true
    clearTimer()
    for (const stop of unsubscribe.splice(0)) stop()
  }

  return { start, flush, retry, loadLatest, keepLocalAsCopy, hasRiskOfLoss, reportDamaged, currentProjectId, currentProject, settle, switchTo, dispose }
}
