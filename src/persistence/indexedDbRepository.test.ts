/**
 * What is specific to the IndexedDB repository: how the database is created and versioned, how
 * storage trouble (full disk, no IndexedDB) is reported and recovered from, and that two connections
 * (two browser tabs) are protected from each other by the database itself.
 * The behaviour both repositories share is in `repository.test.ts`.
 */
import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CURRENT_SCHEMA_VERSION } from '../domain/migrations'
import { addElementToProject, createEmptyProject } from '../domain/projectOperations'
import { createElement } from '../domain/elementFactory'
import { unwrap } from '../testing/unwrap'
import { DATABASE_VERSION, createIndexedDbRepository } from './indexedDbRepository'

let counter = 0
const freshName = () => `idb-${(counter += 1)}`
const project = (id = 'p1') => createEmptyProject({ id })

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('database initialisation', () => {
  it('creates the database at its layout version with a projects and a settings store', async () => {
    const name = freshName()
    await createIndexedDbRepository({ databaseName: name }).list()
    const db = await openDB(name)
    expect(db.version).toBe(DATABASE_VERSION)
    expect([...db.objectStoreNames].sort()).toEqual(['projects', 'settings'])
    db.close()
  })

  it('the database version is independent of the project schema version', async () => {
    // A project's `schemaVersion` is about the project format; the database version is about the stores.
    expect(DATABASE_VERSION).toBe(1)
    const repository = createIndexedDbRepository({ databaseName: freshName() })
    await repository.save(project(), null)
    const loaded = await repository.load('p1')
    expect(loaded.status === 'loaded' && loaded.stored.project.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
  })

  it('data survives closing and reopening (a new repository on the same database)', async () => {
    const name = freshName()
    await createIndexedDbRepository({ databaseName: name }).save(project(), null)
    const reopened = await createIndexedDbRepository({ databaseName: name }).load('p1')
    expect(reopened.status).toBe('loaded')
  })

  it('two repositories with different names do not see each other', async () => {
    await createIndexedDbRepository({ databaseName: freshName() }).save(project(), null)
    expect(await createIndexedDbRepository({ databaseName: freshName() }).load('p1')).toEqual({ status: 'missing' })
  })
})

describe('two tabs (two connections to one database)', () => {
  it('a stale save from the second tab is refused, atomically with the write', async () => {
    const name = freshName()
    const tabA = createIndexedDbRepository({ databaseName: name })
    const tabB = createIndexedDbRepository({ databaseName: name })

    expect(await tabA.save(project(), null)).toMatchObject({ status: 'saved', revision: 1 })
    expect((await tabB.load('p1')).status).toBe('loaded') // both tabs now hold revision 1

    const edited = unwrap(addElementToProject(project(), createElement(project(), 'circle')))
    expect(await tabA.save(edited, 1)).toMatchObject({ status: 'saved', revision: 2 })
    expect(await tabB.save(project(), 1)).toEqual({ status: 'conflict', storedRevision: 2 })

    const stored = await tabB.load('p1')
    expect(stored.status === 'loaded' && stored.stored.project.elements).toHaveLength(1) // A's edit survived
  })

  it('simultaneous saves from two tabs: one is saved, one is a conflict', async () => {
    const name = freshName()
    const tabA = createIndexedDbRepository({ databaseName: name })
    const tabB = createIndexedDbRepository({ databaseName: name })
    await tabA.save(project(), null)
    const results = await Promise.all([tabA.save(project(), 1), tabB.save(project(), 1)])
    expect(results.map((r) => r.status).sort()).toEqual(['conflict', 'saved'])
  })
})

describe('storage trouble is reported, not thrown', () => {
  it('a full disk is reported as a quota failure and leaves the stored record alone', async () => {
    const repository = createIndexedDbRepository({ databaseName: freshName() })
    await repository.save(project(), null)

    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    const outcome = await repository.save(project(), 1)
    expect(outcome).toMatchObject({ status: 'failed', kind: 'quota' })
    vi.restoreAllMocks()

    const loaded = await repository.load('p1')
    expect(loaded.status === 'loaded' && loaded.stored.revision).toBe(1)
    // And a later save works: the failure did not poison the repository.
    expect(await repository.save(project(), 1)).toMatchObject({ status: 'saved', revision: 2 })
  })

  it('an unexpected write error is reported with its message', async () => {
    const repository = createIndexedDbRepository({ databaseName: freshName() })
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new Error('disk on fire')
    })
    expect(await repository.save(project(), null)).toEqual({ status: 'failed', kind: 'error', message: 'disk on fire' })
  })

  it('a browser without IndexedDB gives failures for everything, and recovers when it appears', async () => {
    const repository = createIndexedDbRepository({ databaseName: freshName() })
    vi.stubGlobal('indexedDB', undefined)

    expect(await repository.save(project(), null)).toMatchObject({ status: 'failed', kind: 'unavailable' })
    expect(await repository.load('p1')).toMatchObject({ status: 'failed' })
    expect(await repository.list()).toMatchObject({ status: 'failed' })
    expect(await repository.remove('p1')).toMatchObject({ ok: false })
    expect(await repository.getLastOpenedId()).toBeNull()
    await expect(repository.setLastOpenedId('p1')).resolves.toBeUndefined()

    vi.unstubAllGlobals() // IndexedDB is back: the failed open was not remembered
    expect(await repository.save(project(), null)).toMatchObject({ status: 'saved' })
  })

  it('a failing open is retried on the next call', async () => {
    const repository = createIndexedDbRepository({ databaseName: freshName() })
    const open = vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => {
      throw new DOMException('blocked by browser settings', 'SecurityError')
    })
    expect(await repository.save(project(), null)).toMatchObject({ status: 'failed', kind: 'unavailable' })
    open.mockRestore()
    expect(await repository.save(project(), null)).toMatchObject({ status: 'saved' })
  })
})
