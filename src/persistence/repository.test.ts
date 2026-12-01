/**
 * The repository contract, run against BOTH implementations (in-memory and IndexedDB on
 * fake-indexeddb). If the two ever disagree, the in-memory one used by the state tests would stop
 * being a faithful stand-in for the real database, so they are held to the same tests.
 */
import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { beforeEach, describe, expect, it } from 'vitest'
import { createElement } from '../domain/elementFactory'
import { addElementToProject, createEmptyProject } from '../domain/projectOperations'
import type { MotionProject } from '../domain/types'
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
