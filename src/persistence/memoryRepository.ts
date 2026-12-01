/**
 * A `ProjectRepository` that keeps records in a Map. Used by the state-layer tests, so autosave can
 * be tested without a database, and available as a stand-in for any storage that is not IndexedDB.
 *
 * It behaves like the real one where it matters: records are copied in and out (so the caller
 * cannot change a stored record by mutating its project), reads go through the same validation,
 * and `save` is compare-and-set on the revision.
 *
 * `seed` lets a test plant a record exactly as given, including a damaged one.
 */
import type { MotionProject } from '../domain/types'
import { readRecord, readRevision, sortSummaries, summarize, toRecord } from './records'
import type { ListOutcome, LoadOutcome, ProjectRepository, SaveOutcome } from './repository'

export interface MemoryRepository extends ProjectRepository {
  /** Puts a raw value under `id`, bypassing every check. For tests: damaged or foreign records. */
  seed(id: string, raw: unknown): void
  /** The raw value under `id`, as stored. For tests. */
  peek(id: string): unknown
}

export function createMemoryRepository(now: () => number = Date.now): MemoryRepository {
  const records = new Map<string, unknown>()
  let lastOpened: string | null = null

  return {
    seed: (id, raw) => void records.set(id, structuredClone(raw)),
    peek: (id) => records.get(id),

    async list(): Promise<ListOutcome> {
      return { status: 'listed', projects: sortSummaries([...records].map(([id, raw]) => summarize(id, raw))) }
    },

    async load(id): Promise<LoadOutcome> {
      if (!records.has(id)) return { status: 'missing' }
      const read = readRecord(id, structuredClone(records.get(id)))
      return read.ok ? { status: 'loaded', stored: read.stored } : { status: 'damaged', reason: read.reason }
    },

    async readRaw(id) {
      return records.has(id) ? { status: 'found', raw: structuredClone(records.get(id)) } : { status: 'missing' }
    },

    async save(project: MotionProject, expectedRevision): Promise<SaveOutcome> {
      const existing = records.get(project.id)
      // `null` means "must not exist yet". A damaged record has no readable revision: it counts as a conflict
      // for any expectation, so a save can never overwrite something that could not be read.
      const storedRevision = existing === undefined ? null : (readRevision(existing) ?? -1)
      if (storedRevision !== expectedRevision) {
        return { status: 'conflict', storedRevision: storedRevision === -1 ? null : storedRevision }
      }
      const revision = (expectedRevision ?? 0) + 1
      const updatedAt = now()
      records.set(project.id, structuredClone(toRecord(project, revision, updatedAt)))
      return { status: 'saved', revision, updatedAt }
    },

    async remove(id) {
      records.delete(id)
      return { ok: true }
    },

    async getLastOpenedId() {
      return lastOpened
    },

    async setLastOpenedId(id) {
      lastOpened = id
    },
  }
}
