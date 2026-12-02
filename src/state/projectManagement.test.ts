/**
 * Several projects: create, open, rename, duplicate, delete, import, and above all the safety of
 * switching. Each test builds its own session, repository and fake timers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from '../domain/elementFactory'
import projectV1Text from '../domain/fixtures/projectV1.motion.json?raw'
import { CURRENT_SCHEMA_VERSION } from '../domain/migrations'
import { exportFileName, MAX_IMPORT_CHARACTERS, serializeProject } from '../domain/projectJson'
import { addElementToProject, createEmptyProject } from '../domain/projectOperations'
import type { MotionProject } from '../domain/types'
import { createMemoryRepository, type MemoryRepository } from '../persistence/memoryRepository'
import { controllable, type Controllable } from '../testing/controllableRepository'
import { animatedProject } from '../testing/animatedProject'
import { unwrap } from '../testing/unwrap'
import { createProjectManagement, type ProjectManagement } from './projectManagement'
import { DEFAULT_DEBOUNCE_MS, createProjectPersistence, type ProjectPersistence } from './projectPersistence'
import { createEditorSession, type EditorSession } from './session'

interface Harness {
  memory: MemoryRepository
  ctl: Controllable
  session: EditorSession
  persistence: ProjectPersistence
  manage: ProjectManagement
  project: () => MotionProject
  status: () => ReturnType<EditorSession['stores']['persistence']['getState']>
  stored: (id: string) => Promise<MotionProject | null>
  ids: () => Promise<string[]>
}

const open: Harness[] = []

const withElements = (id: string, count: number, name = `Project ${id}`): MotionProject => {
  let project = createEmptyProject({ id, name })
  for (let i = 0; i < count; i++) project = unwrap(addElementToProject(project, createElement(project, 'rectangle')))
  return project
}
const record = (project: MotionProject, revision = 1, updatedAt = 1000) => ({ id: project.id, name: project.name, updatedAt, revision, project })

/** Starts an editor on a repository that already holds `projects` (the first one listed is opened). */
async function setup(projects: MotionProject[] = [], seed?: (memory: MemoryRepository) => void | Promise<void>): Promise<Harness> {
  const memory = createMemoryRepository()
  projects.forEach((project, index) => memory.seed(project.id, record(project, 1, 5000 - index * 1000)))
  if (projects[0]) await memory.setLastOpenedId(projects[0].id)
  await seed?.(memory)
  const ctl = controllable(memory)
  const session = createEditorSession()
  const persistence = createProjectPersistence(session, ctl.repository)
  const manage = createProjectManagement(session, ctl.repository, persistence)
  const harness: Harness = {
    memory,
    ctl,
    session,
    persistence,
    manage,
    project: () => session.stores.project.getState().project,
    status: () => session.stores.persistence.getState(),
    stored: async (id) => {
      const loaded = await memory.load(id)
      return loaded.status === 'loaded' ? loaded.stored.project : null
    },
    ids: async () => {
      const listing = await memory.list()
      return listing.status === 'listed' ? listing.projects.map((p) => p.id) : []
    },
  }
  open.push(harness)
  await persistence.start()
  return harness
}

const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const move = (h: Harness, id: string, x: number) => unwrap(h.session.commands.updateElement(id, { x }))
const firstId = (h: Harness) => h.project().elements[0]!.id

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  for (const h of open.splice(0)) h.persistence.dispose()
  vi.useRealTimers()
})

describe('creating and opening', () => {
  it('create opens a new empty project, and the one that was open is saved and unchanged', async () => {
    const h = await setup([withElements('a', 2)])
    const before = h.project()
    const result = await h.manage.create()
    expect(result.ok).toBe(true)
    expect(h.project().id).not.toBe('a')
    expect(h.project().elements).toHaveLength(0)
    expect(await h.stored('a')).toEqual(before)
    expect(await h.ids()).toHaveLength(2)
    expect(await h.memory.getLastOpenedId()).toBe(h.project().id)
    expect(h.status().status).toBe('saved')
  })

  it('open switches to another saved project exactly as stored', async () => {
    const a = withElements('a', 1)
    const b = withElements('b', 3)
    const h = await setup([a, b])
    expect(h.project().id).toBe('a')
    unwrap(await h.manage.open('b').then((r) => (r.ok ? { ok: true as const, value: undefined } : { ok: false as const, error: r.error })))
    expect(h.project()).toEqual(b)
    expect(await h.memory.getLastOpenedId()).toBe('b')
    expect(h.status().status).toBe('saved')
  })

  it('switching resets the history and the selection', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)])
    unwrap(h.session.commands.addElement('circle')) // history entry, selection
    expect(h.session.stores.history.getState().past.length).toBeGreaterThan(0)
    expect(h.session.stores.editor.getState().selectedElementId).not.toBeNull()
    await h.manage.open('b')
    expect(h.session.stores.history.getState().past).toHaveLength(0)
    expect(h.session.stores.history.getState().future).toHaveLength(0)
    expect(h.session.stores.editor.getState().selectedElementId).toBeNull()
    expect(h.session.commands.undo().ok).toBe(false) // cannot undo into the other project
  })

  it('a selection cannot survive into a copy that shares its element ids', async () => {
    const h = await setup([withElements('a', 1)])
    unwrap(h.session.commands.selectElement(firstId(h)))
    await h.manage.duplicate('a')
    const copyId = (await h.ids()).find((id) => id !== 'a')!
    await h.manage.open(copyId)
    expect(h.project().elements[0]!.id).toBe((await h.stored('a'))!.elements[0]!.id) // the copy shares the element id
    expect(h.session.stores.editor.getState().selectedElementId).toBeNull()
  })

  it('opening the project that is already open does nothing', async () => {
    const h = await setup([withElements('a', 1)])
    const writes = h.ctl.saves.length
    expect((await h.manage.open('a')).ok).toBe(true)
    expect(h.ctl.saves).toHaveLength(writes)
  })

  it('each project keeps its own data across switches', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)])
    move(h, firstId(h), 111)
    await h.manage.open('b')
    move(h, firstId(h), 222)
    await h.manage.open('a')
    expect(h.project().elements[0]!.x).toBe(111)
    await h.manage.open('b')
    expect(h.project().elements[0]!.x).toBe(222)
    await tick(DEFAULT_DEBOUNCE_MS * 3)
    expect((await h.stored('a'))!.elements[0]!.x).toBe(111)
    expect((await h.stored('b'))!.elements[0]!.x).toBe(222)
  })

  it('refuses a missing, damaged or unreadable target and leaves the open project alone', async () => {
    const h = await setup([withElements('a', 1)], (memory) => memory.seed('bad', { id: 'bad', name: 'Broken', updatedAt: 1, revision: 1, project: 'x' }))
    const before = h.project()
    expect(await h.manage.open('nope')).toMatchObject({ ok: false, error: expect.stringMatching(/no longer exists/) })
    expect(await h.manage.open('bad')).toMatchObject({ ok: false, error: expect.stringMatching(/cannot be opened/) })
    h.ctl.failReads(true)
    expect(await h.manage.open('a2')).toMatchObject({ ok: false })
    h.ctl.failReads(false)
    expect(h.project()).toBe(before)
    expect(h.status().status).toBe('saved')
  })

  it('an empty project that was never stored (storage was down at startup) is left without asking about unsaved work', async () => {
    const memory = createMemoryRepository()
    const ctl = controllable(memory)
    ctl.failReads(true) // startup cannot read storage: the editor runs in memory
    const session = createEditorSession()
    const persistence = createProjectPersistence(session, ctl.repository)
    const manage = createProjectManagement(session, ctl.repository, persistence)
    open.push({ persistence } as Harness)
    await persistence.start()
    ctl.failReads(false)
    ctl.failSaves({ status: 'failed', kind: 'error', message: 'down' })

    const result = await manage.create()
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/could not be saved/) })
    expect((result as { unsaved?: boolean }).unsaved).toBeUndefined() // nothing to lose, so no discard question

    unwrap(session.commands.addElement('circle')) // now there IS work that cannot be saved
    expect(await manage.create()).toMatchObject({ ok: false, unsaved: true })
  })

  it('one operation at a time: a second one while the first runs is refused', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)])
    h.ctl.hold('load')
    const first = h.manage.open('b')
    await tick(0)
    expect(await h.manage.create()).toMatchObject({ ok: false, error: expect.stringMatching(/still running/) })
    h.ctl.release('load')
    expect((await first).ok).toBe(true)
  })
})

describe('switching never loses or mixes up work', () => {
  it('changes still waiting for autosave are saved to the project being left, not lost and not given to the new one', async () => {
    const a = withElements('a', 1)
    const b = withElements('b', 1)
    const h = await setup([a, b])
    move(h, firstId(h), 123) // the debounce timer is still running
    await h.manage.open('b')

    expect((await h.stored('a'))!.elements[0]!.x).toBe(123)
    expect(await h.stored('b')).toEqual(b)
    expect(vi.getTimerCount()).toBe(0)
    await tick(DEFAULT_DEBOUNCE_MS * 5)
    expect(await h.stored('b')).toEqual(b) // nothing was written onto the new project
    expect(h.ctl.saves.every((save) => save.project.id !== 'b')).toBe(true)
  })

  it('a save already in flight finishes for the old project first; nothing lands on the new one', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)])
    h.ctl.hold('save')
    move(h, firstId(h), 77)
    await tick(DEFAULT_DEBOUNCE_MS) // the write starts and is held
    expect(h.status().status).toBe('saving')

    const switching = h.manage.open('b')
    await tick(0)
    expect(h.project().id).toBe('a') // still waiting for the write
    h.ctl.release('save')
    expect((await switching).ok).toBe(true)

    expect(h.project().id).toBe('b')
    expect((await h.stored('a'))!.elements[0]!.x).toBe(77)
    expect(h.ctl.saves.filter((save) => save.project.id === 'b')).toHaveLength(0)
    await tick(DEFAULT_DEBOUNCE_MS * 3)
    expect(h.status().status).toBe('saved')
  })

  it('an unfinished gesture is finished and saved into the project it belongs to', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)])
    h.session.commands.beginTransaction('Move')
    move(h, firstId(h), 456)
    await h.manage.open('b')
    expect((await h.stored('a'))!.elements[0]!.x).toBe(456)
    expect(h.session.stores.history.getState().open).toBeNull()
  })

  it('saving continues for the new project with ITS revision', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)])
    await h.manage.open('b')
    move(h, firstId(h), 9)
    await tick(DEFAULT_DEBOUNCE_MS)
    const last = h.ctl.saves[h.ctl.saves.length - 1]!
    expect(last.project.id).toBe('b')
    expect(last.expectedRevision).toBe(1)
    expect((await h.stored('b'))!.elements[0]!.x).toBe(9)
  })

  it('refuses to switch when the open project cannot be saved, keeps everything, and says it is the unsaved work', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)])
    h.ctl.failSaves({ status: 'failed', kind: 'quota', message: 'no space' })
    move(h, firstId(h), 31)
    const result = await h.manage.open('b')
    expect(result).toMatchObject({ ok: false, unsaved: true })
    expect(h.project().id).toBe('a')
    expect(h.project().elements[0]!.x).toBe(31)
  })

  it('switches anyway when the user agrees to discard, and the stored copy of the old project stays as it was', async () => {
    const a = withElements('a', 1)
    const h = await setup([a, withElements('b', 1)])
    h.ctl.failSaves({ status: 'failed', kind: 'quota', message: 'no space' })
    move(h, firstId(h), 31)
    const result = await h.manage.open('b', { discardUnsaved: true })
    expect(result.ok).toBe(true)
    expect(h.project().id).toBe('b')
    expect(await h.stored('a')).toEqual(a) // the discarded edit never reached storage
    expect(h.status().status).toBe('saved') // the status describes the new project, not the failure
  })

  it('refuses to switch during an unresolved conflict, and keeps the local work', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)])
    // Another tab saves 'a' first.
    const loaded = await h.memory.load('a')
    if (loaded.status !== 'loaded') throw new Error('expected loaded')
    await h.memory.save(withElements('a', 2), loaded.stored.revision)
    move(h, firstId(h), 5)
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.status().status).toBe('conflict')

    const refused = await h.manage.open('b')
    expect(refused).toMatchObject({ ok: false, unsaved: true, error: expect.stringMatching(/another tab/) })
    expect(h.project().id).toBe('a')
    expect(h.project().elements[0]!.x).toBe(5)

    expect((await h.manage.open('b', { discardUnsaved: true })).ok).toBe(true) // a deliberate choice
    expect(h.project().id).toBe('b')
    expect((await h.stored('a'))!.elements).toHaveLength(2) // the other tab's work is untouched
  })

  it('an edit that slips in while switching is not thrown away: the switch is refused', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)])
    h.ctl.hold('load')
    const switching = h.manage.open('b')
    await tick(0)
    move(h, firstId(h), 808) // made after the project was saved, before the switch
    h.ctl.release('load')
    const result = await switching
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/changed while switching/) })
    expect(h.project().id).toBe('a')
    expect(h.project().elements[0]!.x).toBe(808)
  })

  it('after a reload the project that was switched to is the one that opens', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 2)])
    await h.manage.open('b')
    const second = createEditorSession()
    const reopened = createProjectPersistence(second, h.memory)
    open.push({ persistence: reopened } as Harness)
    await reopened.start()
    expect(second.stores.project.getState().project.id).toBe('b')
  })
})

describe('renaming', () => {
  it('renames the open project as an undoable edit that autosave stores', async () => {
    const h = await setup([withElements('a', 1)])
    expect((await h.manage.rename('a', '  Pitch deck ')).ok).toBe(true)
    expect(h.project().name).toBe('Pitch deck')
    await tick(DEFAULT_DEBOUNCE_MS)
    expect((await h.stored('a'))!.name).toBe('Pitch deck')
    unwrap(h.session.commands.undo())
    expect(h.project().name).toBe('Project a')
  })

  it('renames another saved project straight in storage, leaving the open one alone', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)])
    const open = h.project()
    expect((await h.manage.rename('b', 'Renamed')).ok).toBe(true)
    expect((await h.stored('b'))!.name).toBe('Renamed')
    expect(h.project()).toBe(open)
    const listing = unwrap(await h.manage.list())
    expect(listing.find((entry) => entry.id === 'b')!.name).toBe('Renamed')
  })

  it('refuses an empty or too long name, a damaged record and a missing one', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)], (memory) => memory.seed('bad', { id: 'bad', revision: 1, updatedAt: 1, project: 1 }))
    expect((await h.manage.rename('a', '   ')).ok).toBe(false)
    expect((await h.manage.rename('b', 'x'.repeat(101))).ok).toBe(false)
    expect(await h.manage.rename('bad', 'Fixed')).toMatchObject({ ok: false, error: expect.stringMatching(/cannot be renamed/) })
    expect((await h.manage.rename('ghost', 'Name')).ok).toBe(false)
    expect((await h.stored('b'))!.name).toBe('Project b')
    expect(h.memory.peek('bad')).toEqual({ id: 'bad', revision: 1, updatedAt: 1, project: 1 })
  })

  it('refuses to rename a project that another tab changed meanwhile', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)])
    h.ctl.hold('save') // the rename has read revision 1 and is about to write ...
    const renaming = h.manage.rename('b', 'Mine')
    await tick(0)
    await h.memory.save(withElements('b', 2), 1) // ... when another tab saves revision 2
    h.ctl.release('save')
    expect(await renaming).toMatchObject({ ok: false, error: expect.stringMatching(/another tab/) })
    expect((await h.stored('b'))!.elements).toHaveLength(2)
  })
})

describe('duplicating', () => {
  it('saves a copy with a new id and name, leaves the open project open', async () => {
    const b = withElements('b', 2)
    const h = await setup([withElements('a', 1), b])
    expect(await h.manage.duplicate('b')).toMatchObject({ ok: true, message: 'Created "Project b (copy)"' })
    expect(h.project().id).toBe('a')
    const ids = await h.ids()
    expect(ids).toHaveLength(3)
    const copy = (await h.stored(ids.find((id) => id !== 'a' && id !== 'b')!))!
    expect(copy.name).toBe('Project b (copy)')
    expect(copy.elements).toEqual(b.elements)
    expect(await h.stored('b')).toEqual(b)
  })

  it('duplicating the open project includes changes that are not saved yet', async () => {
    const h = await setup([withElements('a', 1)])
    move(h, firstId(h), 999) // not written yet
    await h.manage.duplicate('a')
    const copyId = (await h.ids()).find((id) => id !== 'a')!
    expect((await h.stored(copyId))!.elements[0]!.x).toBe(999)
  })

  it('refuses a damaged project', async () => {
    const h = await setup([withElements('a', 1)], (memory) => memory.seed('bad', { id: 'bad', revision: 1, updatedAt: 1, project: 1 }))
    expect(await h.manage.duplicate('bad')).toMatchObject({ ok: false, error: expect.stringMatching(/cannot be duplicated/) })
    expect(await h.ids()).toHaveLength(2)
  })
})

describe('deleting', () => {
  it('deletes another project, damaged or not, without touching the open one', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)], (memory) => memory.seed('bad', { id: 'bad', revision: 1, updatedAt: 1, project: 1 }))
    const open = h.project()
    expect((await h.manage.remove('b')).ok).toBe(true)
    expect((await h.manage.remove('bad')).ok).toBe(true)
    expect(await h.ids()).toEqual(['a'])
    expect(h.project()).toBe(open)
  })

  it('deleting the open project opens the newest other one first', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1), withElements('c', 1)])
    expect((await h.manage.remove('a')).ok).toBe(true)
    expect(h.project().id).toBe('b') // the newest of the rest
    expect(await h.ids()).toEqual(['b', 'c'])
    expect(await h.memory.getLastOpenedId()).toBe('b')
    expect(h.session.stores.history.getState().past).toHaveLength(0)
  })

  it('deleting the only project leaves a new empty one open', async () => {
    const h = await setup([withElements('a', 3)])
    expect((await h.manage.remove('a')).ok).toBe(true)
    expect(h.project().id).not.toBe('a')
    expect(h.project().elements).toHaveLength(0)
    expect(await h.ids()).toEqual([h.project().id])
  })

  it('does not skip over damaged records when picking what to open, and leaves them', async () => {
    const damaged = { id: 'bad', name: 'Broken', updatedAt: 9000, revision: 1, project: 1 }
    const h = await setup([withElements('a', 1), withElements('c', 1)], (memory) => memory.seed('bad', damaged))
    await h.manage.remove('a')
    expect(h.project().id).toBe('c')
    expect(h.memory.peek('bad')).toEqual(damaged)
  })

  it('a pending autosave cannot bring a deleted project back', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)])
    move(h, firstId(h), 600) // an autosave is scheduled
    await h.manage.remove('a')
    await tick(DEFAULT_DEBOUNCE_MS * 5)
    await h.persistence.flush()
    expect(await h.stored('a')).toBeNull()
    expect(h.memory.peek('a')).toBeUndefined()
    expect(h.ctl.saves.filter((save) => save.project.id === 'a' && save.project.elements[0]?.x === 600)).toHaveLength(0)
  })

  it('a write already in flight finishes BEFORE the delete, so it cannot recreate the record afterwards', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)])
    h.ctl.hold('save')
    move(h, firstId(h), 601)
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.status().status).toBe('saving')

    const deleting = h.manage.remove('a')
    await tick(0)
    h.ctl.release('save')
    expect((await deleting).ok).toBe(true)
    await tick(DEFAULT_DEBOUNCE_MS * 3)
    expect(h.memory.peek('a')).toBeUndefined()
    expect(h.project().id).toBe('b')
  })

  it('the record is removed only AFTER another project is open: if the switch is refused, nothing is deleted', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)])
    h.ctl.hold('list')
    const deleting = h.manage.remove('a')
    await tick(0)
    move(h, firstId(h), 4242) // an edit slips in before the switch
    h.ctl.release('list')
    const result = await deleting
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/changed while switching/) })
    expect(h.memory.peek('a')).toBeDefined() // still stored, still open: autosave has not lost its target
    expect(h.project().id).toBe('a')
    await tick(DEFAULT_DEBOUNCE_MS)
    expect((await h.stored('a'))!.elements[0]!.x).toBe(4242)
  })

  it('if no other project can be opened or created, nothing is deleted', async () => {
    const h = await setup([withElements('a', 1)])
    h.ctl.failSaves({ status: 'failed', kind: 'error', message: 'down' })
    const result = await h.manage.remove('a')
    expect(result.ok).toBe(false)
    expect(h.project().id).toBe('a')
    expect(h.memory.peek('a')).toBeDefined()
  })

  it('reports a failed delete without pretending', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)])
    const failing = { ...h.ctl.repository, remove: async () => ({ ok: false as const, message: 'locked' }) }
    const manage = createProjectManagement(h.session, failing, h.persistence)
    expect(await manage.remove('b')).toMatchObject({ ok: false, error: expect.stringMatching(/could not be deleted/) })
    expect(h.memory.peek('b')).toBeDefined()
  })

  it('another tab that deleted our open project turns our next save into a conflict, never a silent recreate', async () => {
    const h = await setup([withElements('a', 1)])
    await h.memory.remove('a') // "another tab" deletes it
    move(h, firstId(h), 1)
    await tick(DEFAULT_DEBOUNCE_MS)
    expect(h.status().status).toBe('conflict')
    expect(h.memory.peek('a')).toBeUndefined()
  })
})

describe('importing', () => {
  const file = (project: MotionProject) => serializeProject(project)

  it('adds the project as a NEW project (new id, same content) and opens it', async () => {
    const original = withElements('shared-id', 2, 'From a file')
    const h = await setup([withElements('a', 1)])
    const result = await h.manage.importJson(file(original))
    expect(result).toMatchObject({ ok: true, message: 'Imported "From a file" as a new project' })
    expect(h.project().id).not.toBe('shared-id')
    expect(h.project().elements).toEqual(original.elements)
    expect(await h.ids()).toHaveLength(2)
    expect(await h.memory.getLastOpenedId()).toBe(h.project().id)
  })

  it('importing a project whose id already exists never overwrites it', async () => {
    const existing = withElements('a', 1, 'Existing')
    const h = await setup([existing])
    await h.manage.importJson(file(withElements('a', 4, 'Imposter')))
    expect(await h.stored('a')).toEqual(existing)
    expect(await h.ids()).toHaveLength(2)
    await h.manage.importJson(file(withElements('a', 4, 'Imposter'))) // and again
    expect(await h.ids()).toHaveLength(3)
  })

  it.each([
    ['not JSON', 'this is not json'],
    ['an empty file', ''],
    ['a JSON value that is not a project', '[1, 2, 3]'],
    ['an object missing fields', '{"schemaVersion":1,"id":"x"}'],
    ['a project from a newer version', JSON.stringify({ ...withElements('x', 1), schemaVersion: 99 })],
    ['an unknown extra key', JSON.stringify({ ...withElements('x', 1), extra: true })],
    ['duplicate element ids', (() => { const one = withElements('x', 1).elements[0]; return JSON.stringify({ ...withElements('x', 1), elements: [one, one] }) })()],
    ['an invalid element', JSON.stringify({ ...withElements('x', 1), elements: [{ ...withElements('x', 1).elements[0], width: -1 }] })],
    ['a file that is too large', ' '.repeat(MAX_IMPORT_CHARACTERS + 1)],
  ])('refuses %s with a message, and the open project and storage are unchanged', async (_label, text) => {
    const h = await setup([withElements('a', 1)])
    h.session.commands.addElement('circle') // unsaved work: a bad file must not even ask about it
    const before = h.project()
    const writes = h.ctl.saves.length
    const result = await h.manage.importJson(text)
    expect(result).toMatchObject({ ok: false })
    expect((result as { unsaved?: boolean }).unsaved).toBeUndefined()
    expect((result as { error: string }).error.length).toBeGreaterThan(5)
    expect(h.project()).toBe(before)
    expect(h.ctl.saves).toHaveLength(writes)
    expect(await h.ids()).toHaveLength(1)
  })

  it('a project over the element limit is refused', async () => {
    const h = await setup([withElements('a', 1)])
    const tooMany = { ...withElements('x', 1), elements: Array.from({ length: 1001 }, (_, i) => ({ ...withElements('x', 1).elements[0]!, id: `e${i}` })) }
    expect(await h.manage.importJson(JSON.stringify(tooMany))).toMatchObject({ ok: false, error: expect.stringMatching(/at most 1000 elements/) })
  })

  it('when the open project cannot be saved, a VALID import asks first and works once the user agrees', async () => {
    const h = await setup([withElements('a', 1)])
    h.ctl.failSaves({ status: 'failed', kind: 'error', message: 'down' })
    move(h, firstId(h), 3)
    h.ctl.failSaves({ status: 'failed', kind: 'error', message: 'down' })
    expect(await h.manage.importJson(file(withElements('x', 1)))).toMatchObject({ ok: false, unsaved: true })
    expect(h.project().id).toBe('a')
    h.ctl.failSaves(null)
    expect((await h.manage.importJson(file(withElements('x', 1)))).ok).toBe(true)
  })

  it('a storage failure while importing leaves the open project open', async () => {
    const h = await setup([withElements('a', 1)])
    const before = h.project()
    await tick(0)
    h.ctl.failSaves({ status: 'failed', kind: 'quota', message: 'full' })
    const result = await h.manage.importJson(file(withElements('x', 1)))
    expect(result).toMatchObject({ ok: false })
    expect(h.project()).toBe(before)
  })
})

describe('the project list', () => {
  it('shows every record newest first, flags the open one and the damaged ones, and uses the live name', async () => {
    const h = await setup([withElements('a', 1), withElements('b', 1)], (memory) =>
      memory.seed('bad', { id: 'bad', name: 'Pitch', updatedAt: 9000, revision: 3, project: 1 }),
    )
    unwrap(h.session.commands.renameProject('A, renamed'))
    const list = unwrap(await h.manage.list())
    expect(list.map((e) => e.id)).toEqual(['bad', 'a', 'b'])
    expect(list.find((e) => e.id === 'a')).toMatchObject({ current: true, name: 'A, renamed', damaged: null })
    expect(list.find((e) => e.id === 'bad')).toMatchObject({ current: false, name: 'Pitch', revision: 3, damaged: expect.any(String) })
  })

  it('keeps the notice about unreadable projects true: it follows what the list finds', async () => {
    const h = await setup([withElements('a', 1)], (memory) => {
      memory.seed('bad-1', { id: 'bad-1', name: 'One', updatedAt: 1, revision: 1, project: 1 })
      memory.seed('bad-2', { id: 'bad-2', name: 'Two', updatedAt: 2, revision: 1, project: 1 })
    })
    expect(h.status().notice).toBeNull() // startup opened the last project without listing the others
    unwrap(await h.manage.list())
    expect(h.status().notice).toMatch(/2 saved projects could not be opened/)
    await h.manage.remove('bad-1')
    unwrap(await h.manage.list())
    expect(h.status().notice).toMatch(/1 saved project could not be opened/)
    await h.manage.remove('bad-2')
    unwrap(await h.manage.list())
    expect(h.status().notice).toBeNull()
  })

  it('lists the open project even when it is not stored (storage trouble), and fails clearly when storage cannot be read', async () => {
    const memory = createMemoryRepository()
    const ctl = controllable(memory)
    ctl.failReads(true)
    const session = createEditorSession()
    const persistence = createProjectPersistence(session, ctl.repository)
    const manage = createProjectManagement(session, ctl.repository, persistence)
    open.push({ persistence } as Harness)
    await persistence.start()
    expect(await manage.list()).toMatchObject({ ok: false })
    ctl.failReads(false)
    const list = unwrap(await manage.list())
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ current: true })
  })

  it('reads a damaged record back exactly, to back it up', async () => {
    const raw = { id: 'bad', name: 'Pitch', updatedAt: 9000, revision: 3, project: { half: 'written' } }
    const h = await setup([withElements('a', 1)], (memory) => memory.seed('bad', raw))
    expect(unwrap(await h.manage.readRecord('bad'))).toEqual(raw)
    expect((await h.manage.readRecord('ghost')).ok).toBe(false)
  })
})

describe('exporting', () => {
  it('exports the project as of the last completed edit: plain project data only', async () => {
    const h = await setup([withElements('a', 2, 'My: pitch?')])
    const { fileName, json } = unwrap(h.session.commands.exportProject())
    expect(fileName).toBe('My- pitch.motion.json')
    const data = JSON.parse(json) as Record<string, unknown>
    expect(Object.keys(data).sort()).toEqual(['animation', 'canvas', 'elements', 'id', 'name', 'schemaVersion'])
    expect(data.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
    expect(json).not.toMatch(/revision|updatedAt|selectedElementId|past|future/)
  })

  it('does not wait for autosave, and leaves out an unfinished edit', async () => {
    const h = await setup([withElements('a', 1)])
    const id = firstId(h)
    move(h, id, 40) // finished, not saved yet
    h.session.commands.beginTransaction('Move')
    move(h, id, 80) // unfinished
    const exported = JSON.parse(unwrap(h.session.commands.exportProject()).json) as MotionProject
    expect(exported.elements[0]!.x).toBe(40)
    expect(h.ctl.saves).toHaveLength(0) // autosave did not run: the export did not wait for it
  })

  it('an export imports back as an equal project with a new id', async () => {
    const h = await setup([withElements('a', 3, 'Round trip')])
    const exported = unwrap(h.session.commands.exportProject()).json
    await h.manage.importJson(exported)
    const copy = h.project()
    const original = (await h.stored('a'))!
    expect(copy.id).not.toBe(original.id)
    expect({ ...copy, id: 'x' }).toEqual({ ...original, id: 'x' })
  })

  it('makes safe file names', () => {
    expect(exportFileName('Plain')).toBe('Plain.motion.json')
    expect(exportFileName('a/b\\c:d*e?f"g<h>i|j')).toBe('a-b-c-d-e-f-g-h-i-j.motion.json')
    expect(exportFileName('   ')).toBe('project.motion.json')
    expect(exportFileName('...')).toBe('project.motion.json')
    expect(exportFileName('CON')).toBe('_CON.motion.json')
    expect(exportFileName('x'.repeat(200)).length).toBeLessThanOrEqual(80 + '.motion.json'.length)
    expect(exportFileName('Café ünïcode')).toBe('Café ünïcode.motion.json')
  })
})

describe('older and animated projects', () => {
  const v1Id = () => (JSON.parse(projectV1Text) as { id: string }).id
  const v1Record = () => ({ id: v1Id(), name: 'Saved by the previous version', updatedAt: 9000, revision: 2, project: JSON.parse(projectV1Text) as unknown })

  it('a saved version 1 project opens as version 2 at startup, and is rewritten as version 2 only when saved', async () => {
    const h = await setup([], async (memory) => {
      memory.seed(v1Id(), v1Record())
      await memory.setLastOpenedId(v1Id())
    })
    expect(h.project()).toMatchObject({ id: v1Id(), schemaVersion: 2, animation: { durationMs: 5000, tracks: [] } })
    expect(h.project().elements.map((e) => e.scale)).toEqual([1, 1])
    expect(h.status().status).toBe('saved')
    // Opening it did not touch the stored record...
    expect((h.memory.peek(v1Id()) as { project: { schemaVersion: number } }).project.schemaVersion).toBe(1)
    // ...the first real edit does, and it is written as version 2 on top of the same revision.
    move(h, firstId(h), 123)
    await tick(DEFAULT_DEBOUNCE_MS + 10)
    expect(h.memory.peek(v1Id())).toMatchObject({ revision: 3, project: { schemaVersion: 2 } })
  })

  it('opening a version 1 project from the list works like opening any other', async () => {
    const h = await setup([withElements('a', 1)], (memory) => memory.seed(v1Id(), v1Record()))
    expect((await h.manage.open(v1Id())).ok).toBe(true)
    expect(h.project().id).toBe(v1Id())
    expect(h.project().schemaVersion).toBe(2)
  })

  it('importing a real version 1 file works: new project id, same element ids, default scale, empty animation', async () => {
    const h = await setup([withElements('a', 1)])
    const result = await h.manage.importJson(projectV1Text)
    expect(result.ok).toBe(true)
    expect(h.project().id).not.toBe(v1Id())
    expect(h.project().schemaVersion).toBe(2)
    expect(h.project().elements.map((e) => e.id)).toEqual((JSON.parse(projectV1Text) as { elements: { id: string }[] }).elements.map((e) => e.id))
    expect(h.project().elements.map((e) => e.scale)).toEqual([1, 1])
    expect(h.project().animation.tracks).toEqual([])
  })

  it('an animated project imports with its tracks intact, and survives export then import', async () => {
    const original = animatedProject()
    const h = await setup([withElements('x', 1)])
    expect((await h.manage.importJson(serializeProject(original))).ok).toBe(true)
    expect({ ...h.project(), id: original.id }).toEqual(original)
    const exported = unwrap(h.session.commands.exportProject()).json
    expect((await h.manage.importJson(exported)).ok).toBe(true)
    expect({ ...h.project(), id: original.id }).toEqual(original)
  })

  it('a file whose animation points at a missing element is refused, and nothing changes', async () => {
    const h = await setup([withElements('a', 1)])
    const before = h.project()
    const broken = JSON.parse(serializeProject(animatedProject())) as { animation: { tracks: { elementId: string }[] } }
    broken.animation.tracks[1]!.elementId = 'ghost'
    const result = await h.manage.importJson(JSON.stringify(broken))
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/Track refers to an element that does not exist/) })
    expect(h.project()).toBe(before)
    expect(await h.ids()).toEqual(['a'])
  })

  it('duplicating an animated project copies its animation, and the copy is a separate project', async () => {
    const animated = animatedProject()
    const h = await setup([withElements('a', 1), animated])
    expect((await h.manage.duplicate(animated.id)).ok).toBe(true)
    const copyId = (await h.ids()).find((id) => id !== 'a' && id !== animated.id)!
    const copy = (await h.stored(copyId))!
    expect(copy.animation).toEqual(animated.animation)
    expect(copy.elements).toEqual(animated.elements)
    expect(copy.id).not.toBe(animated.id)
  })

  it('an animated project is saved with its animation and comes back whole', async () => {
    const animated = animatedProject()
    const h = await setup([animated])
    move(h, 'a', 55)
    await tick(DEFAULT_DEBOUNCE_MS + 10)
    const stored = (await h.stored(animated.id))!
    expect(stored.animation).toEqual(animated.animation)
    expect(stored.elements[0]!.x).toBe(55)
  })

  describe('legacy element ids', () => {
    const ODD_IDS = ['my element / 1', 'a-very-long-descriptive-element-name-that-goes-on-and-on-and-on-forever', '图层 1 😀']
    const oddV1 = () => {
      const project = JSON.parse(projectV1Text) as { elements: Record<string, unknown>[] } & Record<string, unknown>
      const template = project.elements[0]!
      project.elements = ODD_IDS.map((id, index) => ({ ...template, id, name: `Layer ${index} 图层 😀` }))
      return project
    }
    const idsOf = (project: MotionProject) => project.elements.map((element) => element.id)

    it('a stored version 1 project with such ids opens, with valid ids and the same names and order; it is rewritten only when saved', async () => {
      const raw = { id: v1Id(), name: 'Odd ids', updatedAt: 9000, revision: 2, project: oddV1() }
      const h = await setup([], async (memory) => {
        memory.seed(v1Id(), raw)
        await memory.setLastOpenedId(v1Id())
      })
      expect(h.status().status).toBe('saved')
      expect(h.project().elements.map((e) => e.name)).toEqual([0, 1, 2].map((i) => `Layer ${i} 图层 😀`))
      expect(idsOf(h.project()).every((id) => /^[A-Za-z0-9._:-]{1,48}$/.test(id))).toBe(true)
      expect(h.memory.peek(v1Id())).toEqual(raw) // opening did not touch the stored record
      const openedIds = idsOf(h.project())
      move(h, firstId(h), 321)
      await tick(DEFAULT_DEBOUNCE_MS + 10)
      expect(idsOf((await h.stored(v1Id()))!)).toEqual(openedIds) // saved with the replaced ids
    })

    it('importing a version 1 file with such ids works, keeps names and text, and the export imports back to an equal project', async () => {
      const h = await setup([withElements('a', 1)])
      const result = await h.manage.importJson(JSON.stringify(oddV1()))
      expect(result.ok).toBe(true)
      expect(idsOf(h.project()).every((id) => /^[A-Za-z0-9._:-]{1,48}$/.test(id))).toBe(true)
      expect(new Set(idsOf(h.project())).size).toBe(3)
      expect(h.project().elements.map((e) => e.name)).toEqual([0, 1, 2].map((i) => `Layer ${i} 图层 😀`))
      const exported = unwrap(h.session.commands.exportProject()).json
      expect((await h.manage.importJson(exported)).ok).toBe(true)
      expect(idsOf(h.project())).toEqual(idsOf(JSON.parse(exported) as MotionProject))
    })

    it('a version 2 file with an id that is not allowed is refused with a message that says why, and nothing changes', async () => {
      const h = await setup([withElements('a', 1)])
      const before = h.project()
      const file = JSON.parse(serializeProject(animatedProject())) as { elements: { id: string }[] }
      file.elements[0]!.id = 'not allowed / here'
      expect(await h.manage.importJson(JSON.stringify(file))).toMatchObject({ ok: false, error: expect.stringMatching(/^elements\[0\]\.id: An id may contain only letters, digits/) })
      expect(h.project()).toBe(before)
      expect(await h.ids()).toEqual(['a'])
    })

    it('KNOWN LIMITATION: a file whose project id is longer than 128 characters is refused (the import would replace that id anyway)', async () => {
      const h = await setup([withElements('a', 1)])
      const file = { ...JSON.parse(projectV1Text), id: 'long-'.repeat(40) } as Record<string, unknown>
      expect(await h.manage.importJson(JSON.stringify(file))).toMatchObject({ ok: false, error: 'id: A project id must be at most 128 characters' })
      expect(await h.ids()).toEqual(['a'])
    })
  })

  it('deleting an element and saving stores the project without its tracks', async () => {
    const animated = animatedProject()
    const h = await setup([animated])
    unwrap(h.session.commands.deleteElement('a'))
    await tick(DEFAULT_DEBOUNCE_MS + 10)
    expect((await h.stored(animated.id))!.animation.tracks.map((t) => t.id)).toEqual(['t-b-opacity'])
  })
})
