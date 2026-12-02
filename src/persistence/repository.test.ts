/**
 * The repository contract, run against BOTH implementations (in-memory and IndexedDB on
 * fake-indexeddb). If the two ever disagree, the in-memory one used by the state tests would stop
 * being a faithful stand-in for the real database, so they are held to the same tests.
 */
import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { beforeEach, describe, expect, it } from 'vitest'
import projectV1Text from '../domain/fixtures/projectV1.motion.json?raw'
import { createElement } from '../domain/elementFactory'
import { isValidId } from '../domain/ids'
import { addElementToProject, createEmptyProject } from '../domain/projectOperations'
import type { MotionProject } from '../domain/types'
import { animatedProject } from '../testing/animatedProject'
import { unwrap } from '../testing/unwrap'
import { createIndexedDbRepository } from './indexedDbRepository'
import { createMemoryRepository } from './memoryRepository'
import type { ProjectRepository } from './repository'

interface Harness {
  repository: ProjectRepository
  /** Plants a raw record exactly as given, bypassing every check (a damaged or foreign record). */
  seed: (id: string, raw: unknown) => Promise<void>
  /** Reads the raw stored value back. */
  raw: (id: string) => Promise<unknown>
}

let counter = 0

const factories: Array<[string, () => Harness]> = [
  [
    'in-memory',
    () => {
      const repository = createMemoryRepository()
      return { repository, seed: async (id, raw) => repository.seed(id, raw), raw: async (id) => repository.peek(id) }
    },
  ],
  [
    'IndexedDB',
    () => {
      const databaseName = `contract-${(counter += 1)}`
      const repository = createIndexedDbRepository({ databaseName })
      const withDb = async <T>(use: (db: Awaited<ReturnType<typeof openDB>>) => Promise<T>) => {
        await repository.list() // makes sure the database and its stores exist
        const db = await openDB(databaseName)
        try {
          return await use(db)
        } finally {
          db.close()
        }
      }
      return {
        repository,
        seed: (_id, raw) => withDb((db) => db.put('projects', raw).then(() => undefined)),
        raw: (id) => withDb((db) => db.get('projects', id)),
      }
    },
  ],
]

function projectWithElements(id: string, count: number): MotionProject {
  let project = createEmptyProject({ id, name: `Project ${id}` })
  for (let i = 0; i < count; i++) project = unwrap(addElementToProject(project, createElement(project, 'rectangle')))
  return project
}

const validRecord = (project: MotionProject, revision = 1, updatedAt = 1000) => ({
  id: project.id,
  name: project.name,
  updatedAt,
  revision,
  project,
})

describe('in-memory repository', () => {
  it('reports a record that is not even an object as damaged (IndexedDB cannot hold one under a key path)', async () => {
    const repository = createMemoryRepository()
    repository.seed('bad', 'just a string')
    expect(await repository.load('bad')).toMatchObject({ status: 'damaged' })
    expect(repository.peek('bad')).toBe('just a string')
  })
})

describe.each(factories)('%s repository', (_name, create) => {
  let h: Harness
  beforeEach(() => {
    h = create()
  })

  describe('saving and loading', () => {
    it('reports a missing record as missing', async () => {
      expect(await h.repository.load('nothing')).toEqual({ status: 'missing' })
    })

    it('creates a record with revision 1 and reads back an equal project', async () => {
      const project = projectWithElements('p1', 3)
      const saved = await h.repository.save(project, null)
      expect(saved).toMatchObject({ status: 'saved', revision: 1 })

      const loaded = await h.repository.load('p1')
      expect(loaded.status).toBe('loaded')
      if (loaded.status !== 'loaded') return
      expect(loaded.stored.project).toEqual(project)
      expect(loaded.stored.revision).toBe(1)
      expect(typeof loaded.stored.updatedAt).toBe('number')
    })

    it('stores a copy: changing the project afterwards does not change the record', async () => {
      const project = projectWithElements('p1', 1)
      await h.repository.save(project, null)
      const loaded = await h.repository.load('p1')
      if (loaded.status !== 'loaded') throw new Error('expected loaded')
      expect(loaded.stored.project).not.toBe(project)
    })

    it('raises the revision by one with every save', async () => {
      const first = projectWithElements('p1', 1)
      expect(await h.repository.save(first, null)).toMatchObject({ revision: 1 })
      expect(await h.repository.save(projectWithElements('p1', 2), 1)).toMatchObject({ revision: 2 })
      expect(await h.repository.save(projectWithElements('p1', 3), 2)).toMatchObject({ revision: 3 })
      const loaded = await h.repository.load('p1')
      expect(loaded.status === 'loaded' && loaded.stored.project.elements).toHaveLength(3)
    })

    it('keeps projects apart by id', async () => {
      await h.repository.save(projectWithElements('a', 1), null)
      await h.repository.save(projectWithElements('b', 2), null)
      const a = await h.repository.load('a')
      const b = await h.repository.load('b')
      expect(a.status === 'loaded' && a.stored.project.elements.length).toBe(1)
      expect(b.status === 'loaded' && b.stored.project.elements.length).toBe(2)
    })
  })

  describe('stale writes', () => {
    it('refuses to create a record that already exists, and changes nothing', async () => {
      await h.repository.save(projectWithElements('p1', 1), null)
      const second = await h.repository.save(projectWithElements('p1', 5), null)
      expect(second).toEqual({ status: 'conflict', storedRevision: 1 })
      const loaded = await h.repository.load('p1')
      expect(loaded.status === 'loaded' && loaded.stored.project.elements).toHaveLength(1)
    })

    it('refuses a save made against an old revision, and changes nothing', async () => {
      await h.repository.save(projectWithElements('p1', 1), null) // revision 1
      await h.repository.save(projectWithElements('p1', 2), 1) // another tab: revision 2
      const stale = await h.repository.save(projectWithElements('p1', 9), 1) // this tab still thinks 1
      expect(stale).toEqual({ status: 'conflict', storedRevision: 2 })
      const loaded = await h.repository.load('p1')
      expect(loaded.status === 'loaded' && loaded.stored.project.elements).toHaveLength(2)
    })

    it('reports a conflict when the record was deleted after it was loaded', async () => {
      await h.repository.save(projectWithElements('p1', 1), null)
      await h.repository.remove('p1')
      expect(await h.repository.save(projectWithElements('p1', 2), 1)).toEqual({ status: 'conflict', storedRevision: null })
    })

    it('two saves started at once from the same revision: exactly one wins', async () => {
      await h.repository.save(projectWithElements('p1', 1), null)
      const [a, b] = await Promise.all([
        h.repository.save(projectWithElements('p1', 2), 1),
        h.repository.save(projectWithElements('p1', 3), 1),
      ])
      expect([a.status, b.status].sort()).toEqual(['conflict', 'saved'])
      const loaded = await h.repository.load('p1')
      expect(loaded.status === 'loaded' && loaded.stored.revision).toBe(2)
    })
  })

  describe('damaged records are never loaded and never destroyed', () => {
    const goodProject = projectWithElements('bad', 1)
    const cases: Array<[string, unknown]> = [
      ['no revision', { ...validRecord(goodProject), revision: undefined }],
      ['a revision of zero', validRecord(goodProject, 0)],
      ['a fractional revision', validRecord(goodProject, 1.5)],
      ['no save time', { ...validRecord(goodProject), updatedAt: 'yesterday' }],
      ['a project that is not valid', { ...validRecord(goodProject), project: { schemaVersion: 1, id: 'bad', name: 'x' } }],
      ['a project that is not an object', { ...validRecord(goodProject), project: 42 }],
      ['a project with no schemaVersion', { ...validRecord(goodProject), project: { ...goodProject, schemaVersion: undefined } }],
      ['a project from a newer version of the app', { ...validRecord(goodProject), project: { ...goodProject, schemaVersion: 99 } }],
      ['a project with another id than its record', { ...validRecord(goodProject), project: { ...goodProject, id: 'someone-else' } }],
      [
        'an element that breaks a rule',
        { ...validRecord(goodProject), project: { ...goodProject, elements: [{ ...goodProject.elements[0], width: -5 }] } },
      ],
    ]

    it.each(cases)('load reports %s as damaged and leaves it as it was', async (_label, raw) => {
      await h.seed('bad', typeof raw === 'object' && raw !== null ? { ...raw, id: 'bad' } : raw)
      const before = await h.raw('bad')
      const outcome = await h.repository.load('bad')
      expect(outcome.status).toBe('damaged')
      if (outcome.status === 'damaged') expect(outcome.reason.length).toBeGreaterThan(0)
      expect(await h.raw('bad')).toEqual(before)
    })

    it('a save can never overwrite a record it could not read', async () => {
      await h.seed('bad', { id: 'bad', garbage: true })
      const before = await h.raw('bad')
      expect((await h.repository.save(goodProject, null)).status).toBe('conflict')
      expect((await h.repository.save(goodProject, 1)).status).toBe('conflict')
      expect(await h.raw('bad')).toEqual(before)
    })

    it('list shows damaged records, flagged, next to good ones', async () => {
      await h.repository.save(projectWithElements('good', 1), null)
      await h.seed('bad', { id: 'bad', name: 'Old name', revision: 'x', updatedAt: 5 })
      const listing = await h.repository.list()
      expect(listing.status).toBe('listed')
      if (listing.status !== 'listed') return
      const byId = Object.fromEntries(listing.projects.map((p) => [p.id, p]))
      expect(byId.good?.damaged).toBeNull()
      expect(byId.good?.name).toBe('Project good')
      expect(byId.bad?.damaged).toEqual(expect.any(String))
      expect(byId.bad?.name).toBe('Old name')
    })
  })

  describe('records written by the previous version of the app (schema version 1)', () => {
    const v1Project = () => JSON.parse(projectV1Text) as Record<string, unknown> & { id: string; name: string; elements: Record<string, unknown>[] }
    const v1Record = (project: unknown = v1Project()) => ({ id: v1Project().id, name: 'Old project', updatedAt: 1234, revision: 3, project })

    it('loads as a version 2 project with the same ids, default scale and an empty animation', async () => {
      await h.seed(v1Project().id, v1Record())
      const outcome = await h.repository.load(v1Project().id)
      expect(outcome.status).toBe('loaded')
      if (outcome.status !== 'loaded') return
      expect(outcome.stored.revision).toBe(3)
      expect(outcome.stored.updatedAt).toBe(1234)
      expect(outcome.stored.project.schemaVersion).toBe(2)
      expect(outcome.stored.project.elements.map((e) => e.id)).toEqual(v1Project().elements.map((e) => e.id))
      expect(outcome.stored.project.elements.map((e) => e.scale)).toEqual([1, 1])
      expect(outcome.stored.project.animation).toEqual({ durationMs: 5000, tracks: [] })
    })

    it('does not rewrite the stored record just by reading or listing it', async () => {
      await h.seed(v1Project().id, v1Record())
      const before = await h.raw(v1Project().id)
      await h.repository.load(v1Project().id)
      await h.repository.list()
      expect(await h.raw(v1Project().id)).toEqual(before)
      expect((before as { project: { schemaVersion: number } }).project.schemaVersion).toBe(1)
    })

    it('is listed as an ordinary project, not as damaged', async () => {
      await h.seed(v1Project().id, v1Record())
      const listing = await h.repository.list()
      expect(listing.status === 'listed' && listing.projects[0]).toMatchObject({ id: v1Project().id, name: 'Untitled Project', damaged: null })
    })

    it('is stored as version 2 by the next save (and only then), with the revision moved on', async () => {
      await h.seed(v1Project().id, v1Record())
      const outcome = await h.repository.load(v1Project().id)
      if (outcome.status !== 'loaded') throw new Error('expected loaded')
      const saved = await h.repository.save(outcome.stored.project, outcome.stored.revision)
      expect(saved.status).toBe('saved')
      expect(await h.raw(v1Project().id)).toMatchObject({ revision: 4, project: { schemaVersion: 2, animation: { durationMs: 5000, tracks: [] } } })
    })

    it('a version 1 record with a broken element is still damaged, and is left exactly as it was', async () => {
      const broken = v1Project()
      broken.elements[0]!.width = -5
      await h.seed(v1Project().id, v1Record(broken))
      const before = await h.raw(v1Project().id)
      const outcome = await h.repository.load(v1Project().id)
      expect(outcome.status).toBe('damaged')
      if (outcome.status === 'damaged') expect(outcome.reason).toMatch(/width/)
      expect(await h.raw(v1Project().id)).toEqual(before)
    })

    it('a damaged version 2 animation (a track for a missing element) is damaged too, never repaired', async () => {
      const project = { ...projectWithElements('v2', 1), animation: { durationMs: 5000, tracks: [{ id: 't', elementId: 'ghost', property: 'x', keyframes: [{ id: 'k', time: 0, value: 1, easing: 'linear' }] }] } }
      await h.seed('v2', { id: 'v2', name: 'x', updatedAt: 1, revision: 1, project })
      const before = await h.raw('v2')
      const outcome = await h.repository.load('v2')
      expect(outcome.status).toBe('damaged')
      if (outcome.status === 'damaged') expect(outcome.reason).toMatch(/element that does not exist/)
      expect(await h.raw('v2')).toEqual(before)
    })

    it('an animated project round-trips through storage unchanged', async () => {
      const project = animatedProject()
      expect((await h.repository.save(project, null)).status).toBe('saved')
      const outcome = await h.repository.load(project.id)
      expect(outcome.status === 'loaded' && outcome.stored.project).toEqual(project)
    })

    describe('legacy ids (version 1 accepted any id)', () => {
      const ODD_IDS = ['my element / 1', 'a-very-long-descriptive-element-name-that-goes-on-and-on-and-on-forever', '图层 1 😀']
      const oddProject = () => {
        const project = v1Project()
        const template = project.elements[0]!
        project.elements = ODD_IDS.map((id, index) => ({ ...template, id, name: `名前 ${index} 😀 / "quoted"` }))
        return project
      }
      const key = () => v1Project().id

      it('element ids that version 2 refuses are replaced when the record is read: valid, unique, and everything else exactly as stored', async () => {
        await h.seed(key(), v1Record(oddProject()))
        const outcome = await h.repository.load(key())
        expect(outcome.status).toBe('loaded')
        if (outcome.status !== 'loaded') return
        const elements = outcome.stored.project.elements
        expect(elements).toHaveLength(3)
        for (const element of elements) expect(isValidId(element.id), element.id).toBe(true)
        expect(new Set(elements.map((element) => element.id)).size).toBe(3)
        expect(elements.map((element) => element.name)).toEqual(ODD_IDS.map((_, index) => `名前 ${index} 😀 / "quoted"`)) // order and Unicode names untouched
        expect(outcome.stored.project.id).toBe(key()) // the project id, which is the storage key, is never changed
      })

      it('reading twice gives the same ids (deterministic), and the stored record is not rewritten by reading or listing', async () => {
        await h.seed(key(), v1Record(oddProject()))
        const before = await h.raw(key())
        const first = await h.repository.load(key())
        const second = await h.repository.load(key())
        await h.repository.list()
        expect(first.status === 'loaded' && second.status === 'loaded' && first.stored.project.elements.map((e) => e.id)).toEqual(second.status === 'loaded' ? second.stored.project.elements.map((e) => e.id) : [])
        expect(await h.raw(key())).toEqual(before)
        expect((before as { project: { elements: { id: string }[] } }).project.elements.map((e) => e.id)).toEqual(ODD_IDS)
      })

      it('the next save stores the replaced ids as version 2, and from then on they are read back unchanged', async () => {
        await h.seed(key(), v1Record(oddProject()))
        const outcome = await h.repository.load(key())
        if (outcome.status !== 'loaded') throw new Error('expected loaded')
        const migratedIds = outcome.stored.project.elements.map((e) => e.id)
        expect((await h.repository.save(outcome.stored.project, outcome.stored.revision)).status).toBe('saved')
        const stored = (await h.raw(key())) as { project: { schemaVersion: number; elements: { id: string }[] } }
        expect(stored.project.schemaVersion).toBe(2)
        expect(stored.project.elements.map((e) => e.id)).toEqual(migratedIds)
        const again = await h.repository.load(key())
        expect(again.status === 'loaded' && again.stored.project.elements.map((e) => e.id)).toEqual(migratedIds)
      })

      it('a project id of the full 128 characters, made of any characters, is a normal record key', async () => {
        const id = '项目 / "x" '.repeat(20).slice(0, 128)
        expect(id).toHaveLength(128)
        const project = { ...projectWithElements('p', 1), id } // (a short name: the default name would include the id and be too long)
        expect((await h.repository.save(project, null)).status).toBe('saved')
        const outcome = await h.repository.load(id)
        expect(outcome.status === 'loaded' && outcome.stored.project.id).toBe(id)
        const listing = await h.repository.list()
        expect(listing.status === 'listed' && listing.projects.map((p) => p.id)).toContain(id)
      })

      it('KNOWN LIMITATION: a legacy record whose project id is longer than 128 characters cannot be opened, but it is listed, kept exactly as stored, and never overwritten', async () => {
        const id = 'legacy-'.repeat(30) // 210 characters: version 1 accepted it, version 2 does not
        const legacy = { ...v1Project(), id }
        await h.seed(id, { id, name: 'Legacy long id', updatedAt: 777, revision: 4, project: legacy })
        const before = await h.raw(id)
        const outcome = await h.repository.load(id)
        expect(outcome.status).toBe('damaged')
        if (outcome.status === 'damaged') expect(outcome.reason).toMatch(/A project id must be at most 128 characters/)
        const listing = await h.repository.list()
        expect(listing.status === 'listed' && listing.projects.find((p) => p.id === id)).toMatchObject({ name: 'Legacy long id', damaged: expect.any(String) })
        // Creating over it, or saving with a revision that is not the stored one, is a conflict and writes nothing.
        // (A save that carries the EXACT stored revision would be accepted by the repository, which compares revisions
        // and does not re-read the stored project: ROADMAP TD-36. The app cannot make that call, because it only ever
        // holds the revision of a record it opened, and this one cannot be opened.)
        const attempt = { ...projectWithElements('x', 1), id }
        expect((await h.repository.save(attempt, null)).status).toBe('conflict')
        expect((await h.repository.save(attempt, 99)).status).toBe('conflict')
        expect(await h.raw(id)).toEqual(before)
        // The raw record can still be read (so it can be downloaded as a backup), and only a deliberate delete removes it.
        expect(await h.repository.readRaw(id)).toMatchObject({ status: 'found' })
      })
    })
  })

  describe('listing, removing and the last opened project', () => {
    it('lists newest first', async () => {
      await h.seed('old', validRecord(projectWithElements('old', 0), 1, 1000))
      await h.seed('new', validRecord(projectWithElements('new', 0), 1, 3000))
      await h.seed('mid', validRecord(projectWithElements('mid', 0), 1, 2000))
      const listing = await h.repository.list()
      expect(listing.status === 'listed' && listing.projects.map((p) => p.id)).toEqual(['new', 'mid', 'old'])
    })

    it('lists nothing for empty storage', async () => {
      expect(await h.repository.list()).toEqual({ status: 'listed', projects: [] })
    })

    it('removes a record, a missing one, and a damaged one', async () => {
      await h.repository.save(projectWithElements('p1', 1), null)
      await h.seed('bad', { id: 'bad' })
      expect(await h.repository.remove('p1')).toEqual({ ok: true })
      expect(await h.repository.remove('p1')).toEqual({ ok: true })
      expect(await h.repository.remove('bad')).toEqual({ ok: true })
      expect(await h.repository.load('p1')).toEqual({ status: 'missing' })
      expect(await h.raw('bad')).toBeUndefined()
    })

    it('reads a record back exactly as stored, even a damaged one, and reports a missing one', async () => {
      const damaged = { id: 'bad', name: 'Pitch', updatedAt: 7, revision: 2, project: { half: true } }
      await h.seed('bad', damaged)
      await h.repository.save(projectWithElements('good', 1), null)
      expect(await h.repository.readRaw('bad')).toEqual({ status: 'found', raw: damaged })
      const good = await h.repository.readRaw('good')
      expect(good.status === 'found' && (good.raw as { revision: number }).revision).toBe(1)
      expect(await h.repository.readRaw('ghost')).toEqual({ status: 'missing' })
    })

    it('remembers the last opened project id', async () => {
      expect(await h.repository.getLastOpenedId()).toBeNull()
      await h.repository.setLastOpenedId('p1')
      expect(await h.repository.getLastOpenedId()).toBe('p1')
      await h.repository.setLastOpenedId('p2')
      expect(await h.repository.getLastOpenedId()).toBe('p2')
    })
  })
})
