/**
 * What one stored record looks like, and how a record read back is judged.
 *
 * Both repositories use these functions, so the IndexedDB one and the in-memory one accept and
 * refuse exactly the same records. This is the persistence side of the single validation gate:
 * the project inside the record is judged by `parseProject` (migrate, then strict validation) and
 * nothing else decides whether stored data may enter the editor.
 */
import { parseProject } from '../domain/projectJson'
import type { MotionProject } from '../domain/types'
import type { ProjectSummary, StoredProject } from './repository'

/** The shape written to storage. `project` is plain data; the other fields are storage metadata. */
export interface ProjectRecord {
  id: string
  /** A copy of `project.name`, so a list can show a name without opening (or trusting) the project. */
  name: string
  updatedAt: number
  revision: number
  project: MotionProject
}

export function toRecord(project: MotionProject, revision: number, updatedAt: number): ProjectRecord {
  return { id: project.id, name: project.name, updatedAt, revision, project }
}

export type ReadRecord = { ok: true; stored: StoredProject } | { ok: false; reason: string }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The revision of a record, or `null` if it is not a valid revision (a whole number of at least 1). */
export function readRevision(raw: unknown): number | null {
  if (!isObject(raw)) return null
  const { revision } = raw
  return typeof revision === 'number' && Number.isInteger(revision) && revision >= 1 ? revision : null
}

/**
 * Judges what was found under `key`. Valid records come back as a `StoredProject`; anything else
 * as a plain-language reason. It never throws, whatever is stored.
 */
export function readRecord(key: string, raw: unknown): ReadRecord {
  if (!isObject(raw)) return { ok: false, reason: 'The saved record is not an object' }
  const revision = readRevision(raw)
  if (revision === null) return { ok: false, reason: 'The saved record has no valid revision' }
  const { updatedAt } = raw
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) {
    return { ok: false, reason: 'The saved record has no valid save time' }
  }

  const parsed = parseProject(raw.project)
  if (!parsed.ok) return { ok: false, reason: parsed.error }
  // A record stored under one id that holds a project with another id would make the editor
  // save to a different place than it loaded from. Refuse it instead of guessing which is right.
  if (parsed.value.id !== key) return { ok: false, reason: 'The saved project id does not match its record' }

  return { ok: true, stored: { project: parsed.value, revision, updatedAt } }
}

/** A list row for `raw`. Works for damaged records too, using whatever can still be read. */
export function summarize(key: string, raw: unknown): ProjectSummary {
  const read = readRecord(key, raw)
  const fields = isObject(raw) ? raw : {}
  const updatedAt = typeof fields.updatedAt === 'number' && Number.isFinite(fields.updatedAt) ? fields.updatedAt : 0
  if (read.ok) {
    return { id: key, name: read.stored.project.name, updatedAt, revision: read.stored.revision, damaged: null }
  }
  return {
    id: key,
    name: typeof fields.name === 'string' ? fields.name : null,
    updatedAt,
    revision: readRevision(raw) ?? 0,
    damaged: read.reason,
  }
}

/** Newest first; the id breaks ties so the order is the same every time. */
export function sortSummaries(summaries: ProjectSummary[]): ProjectSummary[] {
  return [...summaries].sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
}
