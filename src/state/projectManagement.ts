/**
 * Working with several saved projects: list, create, open, rename, duplicate, delete, import.
 *
 * This file adds no new source of truth and no new storage rules. It composes three things that exist:
 *   - the repository (`ProjectRepository`): reads and writes saved records, with revision checks;
 *   - the autosave coordinator (`projectPersistence.ts`): knows which project is open and whether its
 *     changes are stored, and is the only thing that may swap the open project (`settle` + `switchTo`);
 *   - the domain: validation (`parseProject` through `importProjectJson`), `renameProject`, `copyProject`.
 *
 * LEAVING A PROJECT SAFELY. Every operation that changes which project is open follows the same steps:
 *   1. read and validate the target FIRST, so a missing or damaged one is refused while nothing has changed;
 *   2. `settle`: finish an open gesture, stop the autosave timer, wait for a write in flight, then SAVE the
 *      project being left. If that cannot be done (a failed save, a conflict) the operation is refused with
 *      `unsaved: true`, and the caller may ask the user and repeat it with `discardUnsaved: true`.
 *      Unsaved work is never thrown away without that explicit choice;
 *   3. `switchTo`: put the target in the editor (validated, history and selection cleared).
 * After step 3 autosave belongs to the new project. A write that was still running for the old one is
 * finished before step 3, so it can never land on the new project, and nothing can recreate a deleted one.
 *
 * Operations run one at a time: a second one while another is running is refused, not queued.
 */
import { importProjectJson } from '../domain/projectJson'
import { copyProject, createEmptyProject, renameProject } from '../domain/projectOperations'
import { fail, ok, type Result } from '../domain/result'
import type { ProjectRepository, ProjectSummary } from '../persistence/repository'
import type { ManageResult, ProjectPersistence } from './projectPersistence'
import type { EditorSession } from './session'

/** A row of the project list. */
export interface ProjectListEntry extends ProjectSummary {
  /** True for the project that is open in the editor. */
  current: boolean
}

export interface SwitchOptions {
  /** The user has agreed to lose the open project's unsaved changes if they cannot be saved. */
  discardUnsaved?: boolean
}

export interface ProjectManagement {
  /** All saved projects, newest first, damaged ones included and flagged. The open project is always listed, under its current name. */
  list: () => Promise<Result<ProjectListEntry[]>>
  /** Creates an empty project and opens it. */
  create: (options?: SwitchOptions) => Promise<ManageResult>
  /** Opens a saved project. */
  open: (id: string, options?: SwitchOptions) => Promise<ManageResult>
  /** Renames a project. For the open one it is an undoable edit saved by autosave; for another it is written straight to storage. */
  rename: (id: string, name: string) => Promise<ManageResult>
  /** Saves a copy of a project as a new project (named "... (copy)"). The open project stays open. */
  duplicate: (id: string) => Promise<ManageResult>
  /**
   * Deletes a saved project, damaged or not. Deleting the OPEN project first opens another one (the newest
   * readable, or a new empty project), so autosave can never write the deleted project back.
   */
  remove: (id: string) => Promise<ManageResult>
  /** Adds the project in a JSON file as a NEW project and opens it. Any failure leaves the open project as it was. */
  importJson: (text: string, options?: SwitchOptions) => Promise<ManageResult>
  /** A stored record exactly as it is, to back up a damaged one. */
  readRecord: (id: string) => Promise<Result<unknown>>
}

export function createProjectManagement(
  session: EditorSession,
  repository: ProjectRepository,
  persistence: ProjectPersistence,
): ProjectManagement {
  let busy = false

  /** Runs one operation at a time. */
  const exclusive = async (run: () => Promise<ManageResult>): Promise<ManageResult> => {
    if (busy) return { ok: false, error: 'Another project operation is still running' }
    busy = true
    try {
      return await run()
    } finally {
      busy = false
    }
  }

  const modeFor = (options?: SwitchOptions) => (options?.discardUnsaved ? 'try' : 'require')

  /** Reads a project that must be openable, with a sentence for every way it can not be. */
  const readOpenable = async (id: string) => {
    const outcome = await repository.load(id)
    if (outcome.status === 'loaded') return { ok: true as const, stored: outcome.stored }
    if (outcome.status === 'missing') return { ok: false as const, error: 'That project no longer exists' }
    if (outcome.status === 'damaged') return { ok: false as const, error: `That project cannot be opened (${outcome.reason})` }
    return { ok: false as const, error: `Storage could not be read (${outcome.message})` }
  }

  const list = async (): Promise<Result<ProjectListEntry[]>> => {
    const listing = await repository.list()
    if (listing.status === 'failed') return fail(`Storage could not be read (${listing.message})`)
    persistence.reportDamaged(listing.projects.filter((project) => project.damaged !== null).length)
    const currentId = persistence.currentProjectId()
    const live = persistence.currentProject()
    const entries = listing.projects.map((project): ProjectListEntry => ({ ...project, current: project.id === currentId }))
    const index = entries.findIndex((entry) => entry.current)
    if (index >= 0) {
      // The open project's name may have been changed since the last save: show what is on screen.
      entries[index] = { ...entries[index]!, name: live.name }
    } else if (currentId !== null) {
      // Not stored yet (storage trouble, or just created): it must still show up, as the open one.
      entries.unshift({ id: live.id, name: live.name, updatedAt: Date.now(), revision: 0, damaged: null, current: true })
    }
    return ok(entries)
  }

  const open = (id: string, options?: SwitchOptions): Promise<ManageResult> =>
    exclusive(async () => {
      if (id === persistence.currentProjectId()) return { ok: true }
      const settled = await persistence.settle(modeFor(options))
      if (!settled.ok) return settled
      const target = await readOpenable(id)
      if (!target.ok) return { ok: false, error: target.error }
      return persistence.switchTo(target.stored.project, target.stored.revision)
    })

  const create = (options?: SwitchOptions): Promise<ManageResult> =>
    exclusive(async () => {
      const settled = await persistence.settle(modeFor(options))
      if (!settled.ok) return settled
      const project = createEmptyProject()
      const saved = await repository.save(project, null)
      if (saved.status !== 'saved') {
        return { ok: false, error: saved.status === 'failed' ? `The new project could not be saved (${saved.message})` : 'The new project could not be created' }
      }
      return persistence.switchTo(project, saved.revision)
    })

  const rename = (id: string, name: string): Promise<ManageResult> =>
    exclusive(async () => {
      if (id === persistence.currentProjectId()) {
        const renamed = session.commands.renameProject(name)
        return renamed.ok ? { ok: true } : { ok: false, error: renamed.error }
      }
      const target = await readOpenable(id)
      if (!target.ok) return { ok: false, error: target.error.replace('cannot be opened', 'cannot be renamed') }
      const renamed = renameProject(target.stored.project, name)
      if (!renamed.ok) return { ok: false, error: renamed.error }
      const saved = await repository.save(renamed.value, target.stored.revision)
      if (saved.status === 'saved') return { ok: true }
      if (saved.status === 'conflict') return { ok: false, error: 'That project was changed in another tab. Reload the list and try again' }
      return { ok: false, error: `The new name could not be saved (${saved.message})` }
    })

  const duplicate = (id: string): Promise<ManageResult> =>
    exclusive(async () => {
      let source
      if (id === persistence.currentProjectId()) {
        source = persistence.currentProject() // includes changes that autosave has not written yet
      } else {
        const target = await readOpenable(id)
        if (!target.ok) return { ok: false, error: target.error.replace('cannot be opened', 'cannot be duplicated') }
        source = target.stored.project
      }
      const copy = copyProject(source)
      const saved = await repository.save(copy, null)
      if (saved.status !== 'saved') {
        return { ok: false, error: saved.status === 'failed' ? `The copy could not be saved (${saved.message})` : 'The copy could not be created' }
      }
      return { ok: true, message: `Created "${copy.name}"` }
    })

  const remove = (id: string): Promise<ManageResult> =>
    exclusive(async () => {
      if (id !== persistence.currentProjectId()) {
        const removed = await repository.remove(id)
        return removed.ok ? { ok: true } : { ok: false, error: `The project could not be deleted (${removed.message})` }
      }

      // Deleting the open project. Its unsaved changes go with it, so nothing is saved; but another project
      // must be open BEFORE the record is removed, or a pending autosave could write it back.
      const settled = await persistence.settle('skip')
      if (!settled.ok) return settled

      let replacement: { project: Parameters<ProjectPersistence['switchTo']>[0]; revision: number } | null = null
      const listing = await repository.list()
      if (listing.status === 'failed') return { ok: false, error: `Storage could not be read (${listing.message})` }
      for (const summary of listing.projects) {
        if (summary.id === id || summary.damaged !== null) continue
        const candidate = await repository.load(summary.id)
        if (candidate.status === 'loaded') {
          replacement = { project: candidate.stored.project, revision: candidate.stored.revision }
          break
        }
      }
      if (replacement === null) {
        const fresh = createEmptyProject()
        const saved = await repository.save(fresh, null)
        if (saved.status !== 'saved') return { ok: false, error: 'There is no other project to open and a new one could not be created, so nothing was deleted' }
        replacement = { project: fresh, revision: saved.revision }
      }

      const switched = await persistence.switchTo(replacement.project, replacement.revision)
      if (!switched.ok) return switched
      const removed = await repository.remove(id)
      if (!removed.ok) return { ok: false, error: `Another project is open now, but the old one could not be deleted (${removed.message})` }
      return { ok: true }
    })

  const importJson = (text: string, options?: SwitchOptions): Promise<ManageResult> =>
    exclusive(async () => {
      // Validate before anything else, so a bad file never asks about unsaved work or touches storage.
      const imported = importProjectJson(text)
      if (!imported.ok) return { ok: false, error: imported.error }
      const settled = await persistence.settle(modeFor(options))
      if (!settled.ok) return settled
      const saved = await repository.save(imported.value, null)
      if (saved.status !== 'saved') {
        return { ok: false, error: saved.status === 'failed' ? `The project could not be saved (${saved.message})` : 'The project could not be imported' }
      }
      const switched = await persistence.switchTo(imported.value, saved.revision)
      return switched.ok ? { ok: true, message: `Imported "${imported.value.name}" as a new project` } : switched
    })

  const readRecord = async (id: string): Promise<Result<unknown>> => {
    const outcome = await repository.readRaw(id)
    if (outcome.status === 'found') return ok(outcome.raw)
    return fail(outcome.status === 'missing' ? 'That project no longer exists' : `Storage could not be read (${outcome.message})`)
  }

  return { list, create, open, rename, duplicate, remove, importJson, readRecord }
}
