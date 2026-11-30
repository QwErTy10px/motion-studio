/**
 * Autosave, startup recovery and conflict handling, with fake timers and a repository whose timing
 * and failures the test controls. Each test builds its own session and repository: nothing is shared.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from '../domain/elementFactory'
import { addElementToProject, createEmptyProject } from '../domain/projectOperations'
import type { MotionProject } from '../domain/types'
import { createMemoryRepository, type MemoryRepository } from '../persistence/memoryRepository'
import { controllable, type Controllable } from '../testing/controllableRepository'
import { unwrap } from '../testing/unwrap'
import { DEFAULT_DEBOUNCE_MS, DEFAULT_MAX_WAIT_MS, createProjectPersistence, type ProjectPersistence } from './projectPersistence'
import { createEditorSession, type EditorSession } from './session'

interface Harness {
  memory: MemoryRepository
  ctl: Controllable
  session: EditorSession
  persistence: ProjectPersistence
  status: () => ReturnType<EditorSession['stores']['persistence']['getState']>
  project: () => MotionProject
  /** The project as storage holds it now (what a reload would show). */
  stored: (id?: string) => Promise<MotionProject | null>
}

const openHarnesses: Harness[] = []

async function setup(seed?: (memory: MemoryRepository) => Promise<void> | void, start = true): Promise<Harness> {
  const memory = createMemoryRepository()
  await seed?.(memory)
  const ctl = controllable(memory)
  const session = createEditorSession()
  const persistence = createProjectPersistence(session, ctl.repository)
  const harness: Harness = {
    memory,
    ctl,
    session,
    persistence,
    status: () => session.stores.persistence.getState(),
    project: () => session.stores.project.getState().project,
    stored: async (id = harness.project().id) => {
      const loaded = await memory.load(id)
      return loaded.status === 'loaded' ? loaded.stored.project : null
    },
  }
  openHarnesses.push(harness)
  if (start) await persistence.start()
  return harness
}

/** A saved record for `project`, as another tab (or an earlier session) would have left it. */
const record = (project: MotionProject, revision = 1, updatedAt = 1000) => ({ id: project.id, name: project.name, updatedAt, revision, project })

const withElements = (id: string, count: number, name = `Project ${id}`): MotionProject => {
  let project = createEmptyProject({ id, name })
  for (let i = 0; i < count; i++) project = unwrap(addElementToProject(project, createElement(project, 'rectangle')))
  return project
}

const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const move = (h: Harness, id: string, x: number) => unwrap(h.session.commands.updateElement(id, { x }))

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  for (const harness of openHarnesses.splice(0)) harness.persistence.dispose()
  vi.useRealTimers()
})

describe('startup recovery', () => {
  it('creates and saves a first project when storage is empty, and remembers it as the last opened', async () => {
    const h = await setup()
    await tick(0)
    expect(h.status().status).toBe('saved')
    expect(await h.stored()).toEqual(h.project())
    expect(await h.memory.getLastOpenedId()).toBe(h.project().id)
  })

  it('restores the last saved project, with empty history and nothing selected', async () => {
    const saved = withElements('mine', 2)
    const h = await setup(async (memory) => {
      memory.seed('mine', record(saved, 3))
      await memory.setLastOpenedId('mine')
    })
    expect(h.project()).toEqual(saved)
    expect(h.status().status).toBe('saved')
    expect(h.session.stores.history.getState().past).toHaveLength(0)
    expect(h.session.stores.editor.getState().selectedElementId).toBeNull()

    // Saving continues from the stored revision, not from scratch.
    move(h, saved.elements[0]!.id, 77)
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.ctl.saves[0]?.expectedRevision).toBe(3)
    expect((await h.memory.load('mine')).status === 'loaded' && (await h.memory.load('mine'))).toMatchObject({ stored: { revision: 4 } })
  })

  it('restores exactly what the previous session saved (a reload)', async () => {
    const first = await setup()
    unwrap(first.session.commands.addElement('circle'))
    unwrap(first.session.commands.addElement('text'))
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(first.status().status).toBe('saved')
    const saved = first.project()

    const second = createEditorSession()
    const reopened = createProjectPersistence(second, first.ctl.repository)
    openHarnesses.push({ persistence: reopened } as Harness)
    await reopened.start()
    expect(second.stores.project.getState().project).toEqual(saved)
  })

  it('opens the newest valid project when the last opened one is missing, and mentions the damaged one', async () => {
    const h = await setup(async (memory) => {
      memory.seed('a', record(withElements('a', 1), 1, 1000))
      memory.seed('b', record(withElements('b', 2), 1, 2000))
      memory.seed('c', { id: 'c', revision: 1, updatedAt: 5000, project: { nonsense: true } })
      await memory.setLastOpenedId('gone')
    })
    expect(h.project().id).toBe('b')
    expect(h.status().notice).toMatch(/1 saved project could not be opened/)
  })

  it('does not open, change or delete a damaged last-opened record: it starts a new project beside it', async () => {
    const damaged = { id: 'bad', revision: 1, updatedAt: 1, project: { schemaVersion: 1 } }
    const h = await setup(async (memory) => {
      memory.seed('bad', damaged)
      await memory.setLastOpenedId('bad')
    })
    expect(h.project().id).not.toBe('bad')
    expect(h.memory.peek('bad')).toEqual(damaged)
    expect(h.status().status).toBe('saved')
    expect(h.status().notice).toMatch(/left untouched/)
    expect(await h.memory.getLastOpenedId()).toBe(h.project().id)
  })

  it('refuses a project from a newer version of the app, and leaves it alone', async () => {
    const newer = { ...record(withElements('future', 1)), project: { ...withElements('future', 1), schemaVersion: 99 } }
    const h = await setup(async (memory) => {
      memory.seed('future', newer)
      await memory.setLastOpenedId('future')
    })
    expect(h.project().id).not.toBe('future')
    expect(h.memory.peek('future')).toEqual(newer)
  })

  it('damaged records stay identifiable (id, name, time, reason) next to the new project, for a project list later', async () => {
    const h = await setup(async (memory) => {
      memory.seed('bad-1', { id: 'bad-1', name: 'Quarterly pitch', updatedAt: 4000, revision: 7, project: { schemaVersion: 1 } })
      memory.seed('bad-2', { id: 'bad-2', name: 'Newer', updatedAt: 3000, revision: 2, project: { ...withElements('bad-2', 1), schemaVersion: 99 } })
    })
    const listing = await h.memory.list()
    if (listing.status !== 'listed') throw new Error('list failed')
    const byId = Object.fromEntries(listing.projects.map((p) => [p.id, p]))

    expect(listing.projects).toHaveLength(3) // two damaged + the new fallback project
    expect(byId['bad-1']).toMatchObject({ name: 'Quarterly pitch', updatedAt: 4000, revision: 7 })
    expect(byId['bad-1']?.damaged).toEqual(expect.any(String))
    expect(byId['bad-2']).toMatchObject({ name: 'Newer', revision: 2 })
    expect(byId['bad-2']?.damaged).toMatch(/newer version/)
    expect(byId[h.project().id]?.damaged).toBeNull() // the fallback is a normal, readable project
    expect(h.project().id).not.toMatch(/^bad-/)
  })

  it('a damaged record is not touched by later autosaves, conflict copies or reloads either', async () => {
    const damaged = { id: 'bad', name: 'Keep me', updatedAt: 1, revision: 1, project: 'garbage' }
    const h = await setup((memory) => memory.seed('bad', damaged))
    unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    await h.persistence.flush()
    expect(h.memory.peek('bad')).toEqual(damaged)

    const second = createEditorSession()
    const reopened = createProjectPersistence(second, h.memory)
    openHarnesses.push({ persistence: reopened } as Harness)
    await reopened.start()
    expect(second.stores.project.getState().project.id).toBe(h.project().id) // the readable one, not the damaged one
    expect(h.memory.peek('bad')).toEqual(damaged)
  })

  it('a damaged record that happens to use the new project own id is not overwritten: the new project gets another id', async () => {
    const damaged = { id: 'taken', name: 'Damaged', updatedAt: 1, revision: 1, project: null }
    const memory = createMemoryRepository()
    memory.seed('taken', damaged)
    const ctl = controllable(memory)
    const session = createEditorSession({ initialProject: createEmptyProject({ id: 'taken', name: 'Fresh' }) })
    const persistence = createProjectPersistence(session, ctl.repository)
    openHarnesses.push({ persistence } as Harness)
    await persistence.start()

    const id = session.stores.project.getState().project.id
    expect(id).not.toBe('taken')
    expect(session.stores.persistence.getState().status).toBe('saved')
    expect(memory.peek('taken')).toEqual(damaged)
    expect((await memory.load(id)).status).toBe('loaded')
  })

  it('the first project can never overwrite an existing record', async () => {
    const h = await setup(async (memory) => memory.seed('x', { id: 'x', junk: true }))
    expect(h.project().id).not.toBe('x')
    expect(h.ctl.saves[0]?.expectedRevision).toBeNull() // "create", never "replace"
  })

  it('keeps editing in memory, says why, and saves later, when storage cannot be read at startup', async () => {
    const memory = createMemoryRepository()
    const ctl = controllable(memory)
    ctl.failReads(true)
    const session = createEditorSession()
    const persistence = createProjectPersistence(session, ctl.repository)
    openHarnesses.push({ persistence } as Harness)
    await persistence.start()
    expect(session.stores.persistence.getState()).toMatchObject({ status: 'error' })
    expect(session.stores.persistence.getState().message).toMatch(/could not be opened.*memory only/)

    unwrap(session.commands.addElement('rectangle'))
    ctl.failReads(false)
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(session.stores.persistence.getState().status).toBe('saved')
    const id = session.stores.project.getState().project.id
    expect((await memory.load(id)).status).toBe('loaded')
  })

  it('ignores edits made while the saved project is still loading, then shows the saved project', async () => {
    const saved = withElements('mine', 1)
    const h = await setup(async (memory) => {
      memory.seed('mine', record(saved))
      await memory.setLastOpenedId('mine')
    }, false)
    h.ctl.hold('load')
    const starting = h.persistence.start()
    await tick(0)
    expect(h.status().status).toBe('loading')

    unwrap(h.session.commands.addElement('circle')) // would be an edit of the wrong project
    await tick(DEFAULT_MAX_WAIT_MS * 2)
    expect(h.ctl.saves).toHaveLength(0)

    h.ctl.release('load')
    await starting
    expect(h.project()).toEqual(saved)
    expect(h.session.stores.history.getState().past).toHaveLength(0)
    await tick(DEFAULT_MAX_WAIT_MS)
    expect(h.ctl.saves).toHaveLength(0) // the discarded edit was never saved
  })
})

describe('autosave timing', () => {
  it('waits for a quiet moment before writing', async () => {
    const h = await setup()
    const before = h.ctl.saves.length
    unwrap(h.session.commands.addElement('rectangle'))
    expect(h.status().status).toBe('unsaved')
    await tick(DEFAULT_DEBOUNCE_MS - 1)
    expect(h.ctl.saves).toHaveLength(before)
    await tick(1)
    expect(h.ctl.saves).toHaveLength(before + 1)
    expect(h.status().status).toBe('saved')
    expect(await h.stored()).toEqual(h.project())
  })

  it('turns a burst of edits into one write', async () => {
    const h = await setup()
    const id = unwrap(h.session.commands.addElement('rectangle'))
    const before = h.ctl.saves.length
    for (let x = 1; x <= 20; x++) {
      move(h, id, x)
      await tick(100) // faster than the debounce, so the timer keeps restarting
    }
    expect(h.ctl.saves).toHaveLength(before)
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.ctl.saves).toHaveLength(before + 1)
    expect((await h.stored())?.elements[0]?.x).toBe(20)
  })

  it('still writes during an endless stream of edits, after the maximum wait', async () => {
    const h = await setup()
    const id = unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS) // the add is saved
    const before = h.ctl.saves.length
    // An edit every 500 ms, from t=0 to t=4500. A plain debounce would wait until 5500.
    for (let i = 0; i < 10; i++) {
      move(h, id, i + 1)
      await tick(500)
    }
    expect(h.ctl.saves).toHaveLength(before + 1)
    expect(DEFAULT_MAX_WAIT_MS).toBe(5000)
  })

  it('does not write while a transaction is open, then writes the finished edit once', async () => {
    const h = await setup()
    const id = unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    const before = h.ctl.saves.length

    h.session.commands.beginTransaction('Move')
    for (let x = 1; x <= 30; x++) move(h, id, x)
    await tick(DEFAULT_MAX_WAIT_MS * 2) // a long drag: nothing may reach the disk mid-gesture
    expect(h.ctl.saves).toHaveLength(before)

    h.session.commands.endTransaction()
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.ctl.saves).toHaveLength(before + 1)
    expect((await h.stored())?.elements[0]?.x).toBe(30)
  })

  it('a cancelled transaction never reaches the disk', async () => {
    const h = await setup()
    const id = unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    const original = await h.stored()
    const before = h.ctl.saves.length

    h.session.commands.beginTransaction('Move')
    move(h, id, 400)
    await tick(DEFAULT_MAX_WAIT_MS)
    h.session.commands.cancelTransaction()
    await tick(DEFAULT_MAX_WAIT_MS)

    expect(h.ctl.saves).toHaveLength(before)
    expect(await h.stored()).toEqual(original)
    expect(h.status().status).toBe('saved')
  })

  it('a cancelled transaction on top of unsaved work saves the work, not the cancelled value', async () => {
    const h = await setup()
    const id = unwrap(h.session.commands.addElement('rectangle')) // not yet saved
    h.session.commands.beginTransaction('Move')
    move(h, id, 400)
    h.session.commands.cancelTransaction()
    await tick(DEFAULT_DEBOUNCE_MS)
    const stored = await h.stored()
    expect(stored?.elements).toHaveLength(1)
    expect(stored?.elements[0]?.x).not.toBe(400)
  })

  it('flushing (the page is hidden) mid-gesture writes the last COMPLETED state, not the unfinished value', async () => {
    const h = await setup()
    const id = unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    const originalX = h.project().elements[0]!.x

    h.session.commands.beginTransaction('Move')
    move(h, id, 555)
    await h.persistence.flush() // the tab is hidden mid-drag
    expect((await h.stored())?.elements[0]?.x).toBe(originalX) // nothing to write: the finished state is already stored
    expect(h.status().status).toBe('unsaved') // the unfinished edit is still unsaved, and the status says so

    h.session.commands.endTransaction()
    await tick(DEFAULT_DEBOUNCE_MS)
    expect((await h.stored())?.elements[0]?.x).toBe(555) // finishing the gesture saves it as usual
    expect(h.status().status).toBe('saved')
  })

  it('flushing mid-gesture still saves the edits that were finished before the gesture began', async () => {
    const h = await setup()
    const first = unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    const originalX = h.project().elements[0]!.x
    move(h, first, 11) // finished, not yet saved
    unwrap(h.session.commands.addElement('circle')) // finished, not yet saved

    const circle = h.project().elements[1]!
    h.session.commands.beginTransaction('Move')
    unwrap(h.session.commands.updateElement(circle.id, { x: 777 })) // unfinished
    await h.persistence.flush()

    const stored = await h.stored()
    expect(stored?.elements).toHaveLength(2) // the finished add
    expect(stored?.elements[0]?.x).toBe(11) // the finished move (not the original 'originalX')
    expect(stored?.elements[0]?.x).not.toBe(originalX)
    expect(stored?.elements[1]?.x).toBe(circle.x) // not 777
    expect(h.status().status).toBe('unsaved')
  })

  it('a gesture cancelled after a flush leaves the stored project equal to the restored one, with no extra write', async () => {
    const h = await setup()
    const id = unwrap(h.session.commands.addElement('rectangle'))
    unwrap(h.session.commands.addElement('circle'))
    h.session.commands.beginTransaction('Move')
    move(h, id, 400)
    await h.persistence.flush() // writes the finished adds
    const writes = h.ctl.saves.length

    h.session.commands.cancelTransaction()
    await tick(DEFAULT_MAX_WAIT_MS)
    expect(h.ctl.saves).toHaveLength(writes)
    expect(await h.stored()).toEqual(h.project())
    expect(h.status().status).toBe('saved')
  })

  it('flushing a transaction that has changed nothing does not rewrite the project', async () => {
    const h = await setup()
    unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    const writes = h.ctl.saves.length
    h.session.commands.beginTransaction('Move')
    await h.persistence.flush()
    expect(h.ctl.saves).toHaveLength(writes)
    expect(h.status().status).toBe('saved')
  })

  it('retry while a transaction is open writes the last completed state', async () => {
    const h = await setup()
    unwrap(h.session.commands.addElement('rectangle'))
    h.ctl.failSaves({ status: 'failed', kind: 'error', message: 'nope' })
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.status().status).toBe('error')

    h.session.commands.beginTransaction('Edit X')
    unwrap(h.session.commands.updateElement(h.project().elements[0]!.id, { x: 321 }))
    h.ctl.failSaves(null)
    // (the unfinished edit moved the status to "unsaved"; a retry is the same write path the timer uses)
    await h.persistence.flush()
    const stored = await h.stored()
    expect(stored?.elements).toHaveLength(1)
    expect(stored?.elements[0]?.x).not.toBe(321)
  })

  it('flush writes at once and resolves when storage has answered', async () => {
    const h = await setup()
    unwrap(h.session.commands.addElement('rectangle'))
    const before = h.ctl.saves.length
    await h.persistence.flush()
    expect(h.ctl.saves).toHaveLength(before + 1)
    expect(h.status().status).toBe('saved')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('flush with nothing to save writes nothing', async () => {
    const h = await setup()
    const before = h.ctl.saves.length
    await h.persistence.flush()
    expect(h.ctl.saves).toHaveLength(before)
  })
})

describe('undo and redo are saved', () => {
  it('Undo and Redo change what is stored', async () => {
    const h = await setup()
    unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    expect((await h.stored())?.elements).toHaveLength(1)

    unwrap(h.session.commands.undo())
    await tick(DEFAULT_DEBOUNCE_MS)
    expect((await h.stored())?.elements).toHaveLength(0)

    unwrap(h.session.commands.redo())
    await tick(DEFAULT_DEBOUNCE_MS)
    expect((await h.stored())?.elements).toHaveLength(1)
    expect(h.status().status).toBe('saved')
  })

  it('undoing back to what is already stored needs no write', async () => {
    const h = await setup()
    const before = h.ctl.saves.length
    unwrap(h.session.commands.addElement('rectangle'))
    unwrap(h.session.commands.undo()) // within the debounce: back to the saved project
    await tick(DEFAULT_MAX_WAIT_MS)
    expect(h.ctl.saves).toHaveLength(before)
    expect(h.status().status).toBe('saved')
  })

  it('a project that is not saved yet shows as unsaved after an undo that does not reach the stored one', async () => {
    const h = await setup()
    unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    unwrap(h.session.commands.addElement('circle'))
    unwrap(h.session.commands.undo())
    expect(h.status().status).toBe('saved') // the undo returned to the saved project
    unwrap(h.session.commands.undo())
    expect(h.status().status).toBe('unsaved') // now it differs from the stored one
  })
})

describe('edits during a save, and the order of writes', () => {
  it('sends the project as it is when the write starts, and one follow-up write for later edits', async () => {
    const h = await setup()
    const id = unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    const before = h.ctl.saves.length

    h.ctl.hold('save')
    move(h, id, 10)
    await tick(DEFAULT_DEBOUNCE_MS) // the write starts and is held
    expect(h.ctl.saves).toHaveLength(before + 1)
    expect(h.status().status).toBe('saving')

    move(h, id, 20)
    move(h, id, 30)
    expect(h.status().status).toBe('saving') // typing does not hide that a write is running
    await tick(DEFAULT_DEBOUNCE_MS * 3)
    expect(h.ctl.saves).toHaveLength(before + 1) // no second write while one is running

    h.ctl.release('save')
    await tick(0)
    expect(h.status().status).toBe('unsaved') // the first write landed, but newer edits are not stored
    await tick(DEFAULT_DEBOUNCE_MS)

    expect(h.ctl.saves).toHaveLength(before + 2) // exactly one follow-up
    expect(h.ctl.saves[before]?.project.elements[0]?.x).toBe(10) // the first write held x=10, as it was at its start
    expect(h.ctl.saves[before + 1]?.project.elements[0]?.x).toBe(30)
    expect((await h.stored())?.elements[0]?.x).toBe(30)
    expect(h.status().status).toBe('saved')
  })

  it('writes are in order: each uses the revision the previous one produced', async () => {
    const h = await setup()
    const id = unwrap(h.session.commands.addElement('rectangle'))
    for (let x = 1; x <= 5; x++) {
      move(h, id, x)
      await tick(DEFAULT_DEBOUNCE_MS)
    }
    const revisions = h.ctl.saves.map((save) => save.expectedRevision)
    expect(revisions).toEqual([null, 1, 2, 3, 4, 5])
  })

  it('the result of a write that finishes after the session was disposed changes nothing', async () => {
    const h = await setup()
    unwrap(h.session.commands.addElement('rectangle'))
    h.ctl.hold('save')
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.status().status).toBe('saving')

    h.persistence.dispose()
    h.ctl.release('save')
    await tick(DEFAULT_MAX_WAIT_MS)
    expect(h.status().status).toBe('saving') // a late answer does not touch the status of a closed session
    expect(vi.getTimerCount()).toBe(0)
  })

  it('reports the status honestly through a whole edit', async () => {
    const h = await setup()
    const seen: string[] = []
    h.session.stores.persistence.subscribe((state) => {
      if (seen[seen.length - 1] !== state.status) seen.push(state.status)
    })
    unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(seen).toEqual(['unsaved', 'saving', 'saved'])
    expect(h.status().savedAt).not.toBeNull()
  })
})

describe('failed saves', () => {
  const diskFull = { status: 'failed', kind: 'quota', message: 'The browser has no storage space left for this project' } as const

  it('a failed save is reported as failed, never as saved, and the stored project is unchanged', async () => {
    const h = await setup()
    const id = unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    const stored = await h.stored()
    const savedAt = h.status().savedAt

    h.ctl.failSaves(diskFull)
    move(h, id, 99)
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.status()).toMatchObject({ status: 'error', message: diskFull.message, savedAt })
    expect(await h.stored()).toEqual(stored)
    expect(h.persistence.hasRiskOfLoss()).toBe(true)
  })

  it('does not retry in a loop by itself', async () => {
    const h = await setup()
    h.ctl.failSaves(diskFull)
    unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    const attempts = h.ctl.saves.length
    await tick(DEFAULT_MAX_WAIT_MS * 4)
    expect(h.ctl.saves).toHaveLength(attempts)
  })

  it('retry saves the still-unsaved project once storage works again', async () => {
    const h = await setup()
    const id = unwrap(h.session.commands.addElement('rectangle'))
    h.ctl.failSaves(diskFull)
    move(h, id, 5)
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.status().status).toBe('error')

    h.ctl.failSaves(null)
    await h.persistence.retry()
    expect(h.status()).toMatchObject({ status: 'saved', message: null })
    expect(await h.stored()).toEqual(h.project())
  })

  it('the next edit after a failure tries again by itself', async () => {
    const h = await setup()
    const id = unwrap(h.session.commands.addElement('rectangle'))
    h.ctl.failSaves(diskFull)
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.status().status).toBe('error')

    h.ctl.failSaves(null)
    move(h, id, 8)
    expect(h.status().status).toBe('unsaved')
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.status().status).toBe('saved')
    expect(await h.stored()).toEqual(h.project())
  })

  it('retry does nothing when there is no failure', async () => {
    const h = await setup()
    const before = h.ctl.saves.length
    await h.persistence.retry()
    expect(h.ctl.saves).toHaveLength(before)
  })
})

describe('the editor never saves into the wrong project', () => {
  it('refuses to save when the open project was swapped by something other than this controller', async () => {
    const h = await setup()
    const before = h.ctl.saves.length
    unwrap(h.session.commands.loadProject(withElements('intruder', 1)))
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.ctl.saves).toHaveLength(before)
    expect(h.status().status).toBe('error')
    expect(h.status().message).toMatch(/changed unexpectedly/)
    expect(h.memory.peek('intruder')).toBeUndefined()
  })
})

describe('conflicts between tabs', () => {
  /** Another tab saves the same project: the stored revision moves on without this tab knowing. */
  async function otherTabSaves(h: Harness, edit: (project: MotionProject) => MotionProject) {
    const id = h.project().id
    const loaded = await h.memory.load(id)
    if (loaded.status !== 'loaded') throw new Error('nothing stored')
    const saved = await h.memory.save(edit(loaded.stored.project), loaded.stored.revision)
    if (saved.status !== 'saved') throw new Error('the other tab could not save')
    return saved
  }
  const addCircle = (project: MotionProject) => unwrap(addElementToProject(project, createElement(project, 'circle')))

  async function inConflict() {
    const h = await setup()
    await tick(0)
    await otherTabSaves(h, addCircle) // the other tab adds a circle
    unwrap(h.session.commands.addElement('rectangle')) // this tab adds a rectangle
    await tick(DEFAULT_DEBOUNCE_MS)
    return h
  }

  it('detects a stale write, writes nothing, and keeps the local work on screen', async () => {
    const h = await inConflict()
    expect(h.status().status).toBe('conflict')
    expect(h.status().message).toMatch(/another tab/)
    expect(h.project().elements.map((e) => e.type)).toEqual(['rectangle'])
    expect((await h.stored())?.elements.map((e) => e.type)).toEqual(['circle']) // the other tab's work is intact
    expect(h.persistence.hasRiskOfLoss()).toBe(true)
  })

  it('autosave stays paused until the user chooses: more edits write nothing', async () => {
    const h = await inConflict()
    const attempts = h.ctl.saves.length
    unwrap(h.session.commands.addElement('text'))
    await tick(DEFAULT_MAX_WAIT_MS * 3)
    await h.persistence.flush()
    await h.persistence.retry()
    expect(h.ctl.saves).toHaveLength(attempts)
    expect(h.status().status).toBe('conflict')
    expect((await h.stored())?.elements.map((e) => e.type)).toEqual(['circle'])
  })

  it('"load latest" takes the stored version, clears history, and autosave works again', async () => {
    const h = await inConflict()
    unwrap(h.session.commands.loadProject(h.project())) // (no effect on the test: history is checked below)
    unwrap(h.session.commands.addElement('text')) // make some history first
    expect(h.session.stores.history.getState().past.length).toBeGreaterThan(0)

    unwrap(await h.persistence.loadLatest())
    expect(h.project().elements.map((e) => e.type)).toEqual(['circle'])
    expect(h.session.stores.history.getState().past).toHaveLength(0)
    expect(h.status()).toMatchObject({ status: 'saved', message: null })

    // Saving continues, against the revision that was just loaded.
    unwrap(h.session.commands.addElement('button'))
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.status().status).toBe('saved')
    expect((await h.stored())?.elements.map((e) => e.type)).toEqual(['circle', 'button'])
  })

  it('"keep mine as a copy" saves the local version as a new project and continues with it', async () => {
    const h = await inConflict()
    const originalId = h.project().id
    const local = h.project()

    unwrap(await h.persistence.keepLocalAsCopy())
    const copy = h.project()
    expect(copy.id).not.toBe(originalId)
    expect(copy.name).toMatch(/\(copy\)$/)
    expect(copy.elements).toEqual(local.elements)
    expect(h.status()).toMatchObject({ status: 'saved', message: null })

    expect((await h.stored(copy.id))?.elements.map((e) => e.type)).toEqual(['rectangle'])
    expect((await h.stored(originalId))?.elements.map((e) => e.type)).toEqual(['circle']) // untouched
    expect(await h.memory.getLastOpenedId()).toBe(copy.id)

    unwrap(h.session.commands.addElement('text'))
    await tick(DEFAULT_DEBOUNCE_MS)
    expect((await h.stored(copy.id))?.elements).toHaveLength(2)
    expect((await h.stored(originalId))?.elements).toHaveLength(1)
  })

  it('the choices refuse to run when there is no conflict', async () => {
    const h = await setup()
    expect((await h.persistence.loadLatest()).ok).toBe(false)
    expect((await h.persistence.keepLocalAsCopy()).ok).toBe(false)
  })

  it('"load latest" explains itself, and keeps the conflict, when the stored project was deleted', async () => {
    const h = await inConflict()
    await h.memory.remove(h.project().id)
    const result = await h.persistence.loadLatest()
    expect(result).toMatchObject({ ok: false })
    expect(h.status().status).toBe('conflict')
    expect(h.project().elements.map((e) => e.type)).toEqual(['rectangle']) // nothing was lost
    unwrap(await h.persistence.keepLocalAsCopy()) // the way out
    expect(h.status().status).toBe('saved')
  })

  it('a conflict on the very first save of a deleted project says so', async () => {
    const h = await setup()
    await h.memory.remove(h.project().id)
    unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.status()).toMatchObject({ status: 'conflict' })
    expect(h.status().message).toMatch(/removed or can no longer be read/)
  })

  it('two real tabs on one storage: the second to save gets the conflict', async () => {
    const h = await setup()
    await tick(0)
    const tabB = createEditorSession()
    const persistenceB = createProjectPersistence(tabB, h.memory)
    openHarnesses.push({ persistence: persistenceB } as Harness)
    await persistenceB.start()
    expect(tabB.stores.project.getState().project.id).toBe(h.project().id) // both tabs opened the same project

    unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    unwrap(tabB.commands.addElement('circle'))
    await tick(DEFAULT_DEBOUNCE_MS)

    expect(h.status().status).toBe('saved')
    expect(tabB.stores.persistence.getState().status).toBe('conflict')
    expect(tabB.stores.project.getState().project.elements.map((e) => e.type)).toEqual(['circle'])
    expect((await h.stored())?.elements.map((e) => e.type)).toEqual(['rectangle'])
  })
})

describe('cleanup', () => {
  it('dispose stops the timer and the subscriptions: later edits schedule and write nothing', async () => {
    const h = await setup()
    const before = h.ctl.saves.length
    unwrap(h.session.commands.addElement('rectangle'))
    expect(vi.getTimerCount()).toBe(1)

    h.persistence.dispose()
    expect(vi.getTimerCount()).toBe(0)
    unwrap(h.session.commands.addElement('circle'))
    expect(vi.getTimerCount()).toBe(0)
    await tick(DEFAULT_MAX_WAIT_MS * 2)
    expect(h.ctl.saves).toHaveLength(before)
  })

  it('starting twice does not duplicate subscriptions or writes', async () => {
    const h = await setup()
    await h.persistence.start()
    const before = h.ctl.saves.length
    unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.ctl.saves).toHaveLength(before + 1)
  })

  it('leaves no timer running once everything is saved', async () => {
    const h = await setup()
    unwrap(h.session.commands.addElement('rectangle'))
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(vi.getTimerCount()).toBe(0)
  })
})
