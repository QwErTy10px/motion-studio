/**
 * The storage contract: what the editor needs from "somewhere projects are kept".
 *
 * Two things implement it: `indexedDbRepository.ts` (the browser) and `memoryRepository.ts` (tests,
 * and a stand-in for any other storage later). The state layer only ever sees this interface, and
 * only as a TYPE, so it never depends on IndexedDB.
 *
 * Four rules shape the design:
 *
 *  1. Nothing here throws for expected trouble. A closed database, a full disk or a damaged record
 *     comes back as a value (`status: 'failed'` and so on), so the caller must handle it.
 *  2. A record is more than a project. Next to the project it holds `revision` and `updatedAt`.
 *     They are STORAGE metadata, deliberately kept outside the project so `MotionProject` (and its
 *     `schemaVersion`) stays a plain data model. The database version is a third, unrelated number:
 *     it describes the shape of the database, not of any project (see `indexedDbRepository.ts`).
 *  3. Reading validates. A record is only ever returned as a `MotionProject` after it has passed
 *     `parseProject` (migrate, then strict validation). Anything else comes back `damaged`, with the
 *     reason, and is left untouched in storage so nothing recoverable is destroyed.
 *  4. Writing is compare-and-set on `revision`. `save(project, expectedRevision)` stores the project
 *     only if the stored revision is still the one the caller last saw, and checks that atomically
 *     with the write. That is how two tabs avoid silently overwriting each other.
 *
 * The operations are keyed by project id from the start (`list`, `load(id)`, `remove(id)`), so
 * Checkpoint 5 (several projects) adds a UI, not a new storage design.
 */
import type { MotionProject } from '../domain/types'

/** A project as read back from storage, with the metadata that guards writes. */
export interface StoredProject {
  project: MotionProject
  /** Starts at 1 on the first save and grows by one with every save. Used to detect stale writes. */
  revision: number
  /** Milliseconds since 1970 (`Date.now()`) of the last save. */
  updatedAt: number
}

/** A short description of a record, for lists. A damaged record is listed too, so it is never invisible. */
export interface ProjectSummary {
  id: string
  /** The project's name, or `null` when the record is too damaged to know it. */
  name: string | null
  updatedAt: number
  revision: number
  /** Why the record cannot be opened, or `null` when it can. */
  damaged: string | null
}

export type LoadOutcome =
  | { status: 'loaded'; stored: StoredProject }
  | { status: 'missing' }
  /** A record exists but fails validation or is too new. It is left in storage as it was. */
  | { status: 'damaged'; reason: string }
  /** Storage itself could not be read (blocked, unavailable, an unexpected error). Nothing is known about the record. */
  | { status: 'failed'; message: string }

/** A stored value exactly as it is, validated or not. Used to back up a record that cannot be opened. */
export type RawOutcome =
  | { status: 'found'; raw: unknown }
  | { status: 'missing' }
  | { status: 'failed'; message: string }

export type SaveFailureKind = 'quota' | 'unavailable' | 'error'

export type SaveOutcome =
  | { status: 'saved'; revision: number; updatedAt: number }
  /**
   * Somebody else changed or created this record since the caller last saw it. Nothing was written.
   * `storedRevision` is what is stored now (`null` when the record has been deleted).
   */
  | { status: 'conflict'; storedRevision: number | null }
  | { status: 'failed'; kind: SaveFailureKind; message: string }

/** What a list or a setting read returns. `Result` from the domain would work too; this keeps failures visible by name. */
export type ListOutcome =
  | { status: 'listed'; projects: ProjectSummary[] }
  | { status: 'failed'; message: string }

export interface ProjectRepository {
  /** All records, newest first. Damaged ones are included, flagged by `damaged`. */
  list(): Promise<ListOutcome>
  load(id: string): Promise<LoadOutcome>
  /**
   * The stored value for `id` exactly as it is, WITHOUT validation. This is how a damaged record can be
   * downloaded as a backup. The result must never be loaded into the editor: only `load` is allowed to
   * hand out a project.
   */
  readRaw(id: string): Promise<RawOutcome>
  /**
   * Stores `project` under `project.id`.
   * `expectedRevision` is the revision the caller last saw, or `null` for "this record must not
   * exist yet" (creating). If storage holds anything else, the result is `conflict` and nothing
   * is written. The check and the write are one atomic step.
   */
  save(project: MotionProject, expectedRevision: number | null): Promise<SaveOutcome>
  /** Deletes a record, damaged or not. Succeeds if it was already gone. Not used by the editor yet (Checkpoint 5). */
  remove(id: string): Promise<{ ok: true } | { ok: false; message: string }>
  /** The id of the project that was open last, or `null` (also when storage cannot be read: this is only a hint). */
  getLastOpenedId(): Promise<string | null>
  /** Remembers which project was open last. Best effort: a failure is ignored, because it only affects the next startup. */
  setLastOpenedId(id: string): Promise<void>
}
