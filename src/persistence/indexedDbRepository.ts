/**
 * The real storage: projects in the browser's IndexedDB, through the small `idb` wrapper.
 *
 * Why IndexedDB: it is asynchronous (a save never freezes the editor while it writes), holds
 * structured data and far more than localStorage's few megabytes, and will hold animation data later.
 *
 * TWO VERSION NUMBERS, DO NOT MIX THEM UP.
 *   - `DATABASE_VERSION` (here) is the version of the DATABASE LAYOUT: which object stores exist.
 *     It changes only when we add or reshape a store, in the `upgrade` function below.
 *   - `schemaVersion` (inside every project) is the version of the PROJECT FORMAT. It changes when
 *     the shape of a project changes, and is handled by the domain's migrations when a record is read.
 * A new project format needs no database upgrade, and a new object store needs no project migration.
 *
 * LAYOUT (database `motion-studio`, version 1)
 *   - `projects`: key `id`; value `{ id, name, updatedAt, revision, project }` (see `records.ts`).
 *   - `settings`: key = a setting name; today only `lastOpenedProjectId`.
 *
 * CONCURRENCY. `save` reads the stored revision and writes in ONE readwrite transaction. IndexedDB
 * runs such transactions one at a time per database, across tabs, so a revision check cannot be
 * stale by the time it writes. That is the whole multi-tab protection.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { MotionProject } from '../domain/types'
import { readRecord, readRevision, sortSummaries, summarize, toRecord } from './records'
import type { ListOutcome, LoadOutcome, ProjectRepository, RawOutcome, SaveFailureKind, SaveOutcome } from './repository'

export const DEFAULT_DATABASE_NAME = 'motion-studio'
/** The version of the database layout (not of the project format). See the file header. */
export const DATABASE_VERSION = 1

const LAST_OPENED_KEY = 'lastOpenedProjectId'

interface MotionStudioDb extends DBSchema {
  projects: { key: string; value: unknown }
  settings: { key: string; value: unknown }
}

type Database = IDBPDatabase<MotionStudioDb>

export interface IndexedDbOptions {
  /** Tests use a different name per test so they never share data. */
  databaseName?: string
}

function describeError(error: unknown): { kind: SaveFailureKind; message: string } {
  const name = error instanceof Error ? error.name : ''
  const detail = error instanceof Error && error.message ? error.message : 'unknown error'
  if (name === 'QuotaExceededError') {
    return { kind: 'quota', message: 'The browser has no storage space left for this project' }
  }
  if (name === 'InvalidStateError' || name === 'SecurityError' || name === 'NotSupportedError' || name === 'UnavailableError') {
    return { kind: 'unavailable', message: `Browser storage is not available (${detail})` }
  }
  return { kind: 'error', message: detail }
}

export function createIndexedDbRepository(options: IndexedDbOptions = {}): ProjectRepository {
  const databaseName = options.databaseName ?? DEFAULT_DATABASE_NAME
  /** One shared connection. Cleared when it closes, so the next call opens a fresh one (a retry). */
  let connection: Promise<Database> | null = null

  const forgetConnection = () => {
    connection = null
  }

  const database = (): Promise<Database> => {
    if (connection) return connection
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new DOMException('IndexedDB is not available in this browser', 'NotSupportedError'))
    }
    const opening = openDB<MotionStudioDb>(databaseName, DATABASE_VERSION, {
      upgrade(db, oldVersion) {
        // Each step runs once, in order, for a database that is older than the step.
        if (oldVersion < 1) {
          db.createObjectStore('projects', { keyPath: 'id' })
          db.createObjectStore('settings')
        }
      },
      // Another tab (running a newer version of the app) wants to upgrade: let go of our connection
      // so its upgrade is not blocked forever. The next call here reopens it.
      blocking() {
        void opening.then((db) => db.close())
        forgetConnection()
      },
      // The browser closed the connection on its own (for example the user cleared site data).
      terminated: forgetConnection,
    })
    // A failed open must not be remembered, or every later save would fail the same way without trying again.
    connection = opening.catch((error: unknown) => {
      forgetConnection()
      throw error
    })
    return connection
  }

  return {
    async list(): Promise<ListOutcome> {
      try {
        const db = await database()
        const tx = db.transaction('projects', 'readonly')
        const [keys, values] = await Promise.all([tx.store.getAllKeys(), tx.store.getAll()])
        await tx.done
        return { status: 'listed', projects: sortSummaries(keys.map((key, index) => summarize(String(key), values[index]))) }
      } catch (error) {
        return { status: 'failed', message: describeError(error).message }
      }
    },

    async load(id): Promise<LoadOutcome> {
      try {
        const db = await database()
        const raw = await db.get('projects', id)
        if (raw === undefined) return { status: 'missing' }
        const read = readRecord(id, raw)
        return read.ok ? { status: 'loaded', stored: read.stored } : { status: 'damaged', reason: read.reason }
      } catch (error) {
        return { status: 'failed', message: describeError(error).message }
      }
    },

    async readRaw(id): Promise<RawOutcome> {
      try {
        const db = await database()
        const raw = await db.get('projects', id)
        return raw === undefined ? { status: 'missing' } : { status: 'found', raw }
      } catch (error) {
        return { status: 'failed', message: describeError(error).message }
      }
    },

    async save(project: MotionProject, expectedRevision): Promise<SaveOutcome> {
      try {
        const db = await database()
        const tx = db.transaction('projects', 'readwrite')
        const existing = await tx.store.get(project.id)

        // A record that exists but has no readable revision counts as a mismatch for every expectation,
        // so a save can never overwrite something that could not be read.
        const storedRevision = existing === undefined ? null : (readRevision(existing) ?? -1)
        if (storedRevision !== expectedRevision) {
          await tx.done
          return { status: 'conflict', storedRevision: storedRevision === -1 ? null : storedRevision }
        }

        const revision = (expectedRevision ?? 0) + 1
        const updatedAt = Date.now()
        await tx.store.put(toRecord(project, revision, updatedAt))
        // Only now is it stored: a full disk, for example, surfaces here, when the transaction commits.
        await tx.done
        return { status: 'saved', revision, updatedAt }
      } catch (error) {
        return { status: 'failed', ...describeError(error) }
      }
    },

    async remove(id) {
      try {
        const db = await database()
        await db.delete('projects', id)
        return { ok: true }
      } catch (error) {
        return { ok: false, message: describeError(error).message }
      }
    },

    async getLastOpenedId() {
      try {
        const db = await database()
        const value = await db.get('settings', LAST_OPENED_KEY)
        return typeof value === 'string' ? value : null
      } catch {
        return null // only a hint; startup falls back to the newest project
      }
    },

    async setLastOpenedId(id) {
      try {
        const db = await database()
        await db.put('settings', id, LAST_OPENED_KEY)
      } catch {
        // Best effort: if this is lost, startup opens the most recently saved project instead.
      }
    },
  }
}
