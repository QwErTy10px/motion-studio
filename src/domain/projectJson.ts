/**
 * Reading and writing projects as plain data: the single gate for everything that did not come
 * from our own code.
 *
 * Saved files, imported files and (later) AI-generated projects are all UNTRUSTED. They may be
 * hand-edited, truncated, written by an older or newer version, or simply wrong. Everything that
 * enters the editor from outside goes through `parseProject`, in this order:
 *
 *   1. migrate  : upgrade an old `schemaVersion` to the current one (migrations.ts)
 *   2. validate : the strict Zod schema, including the cross-field rules (schema.ts)
 *
 * On success the caller gets a fresh, fully valid `MotionProject` that shares no objects with the
 * input. On failure it gets one readable sentence and nothing else changes.
 */
import type { ZodError } from 'zod'
import { migrateProject } from './migrations'
import { fail, ok, type Result } from './result'
import { motionProjectSchema } from './schema'
import type { MotionProject } from './types'

/** `elements`, `2`, `width` → `elements[2].width`, so an error points at the exact value. */
function formatPath(path: readonly PropertyKey[]): string {
  let text = ''
  for (const segment of path) {
    if (typeof segment === 'number') text += `[${segment}]`
    else text += text === '' ? String(segment) : `.${String(segment)}`
  }
  return text
}

/**
 * The first problem, with its location. Schema messages already say WHAT is wrong ("Width must be
 * at least 1"); the path adds WHERE, which is what someone fixing a file needs.
 */
function describeFirstIssue(error: ZodError): string {
  const issue = error.issues[0]
  if (!issue) return 'Project is not valid'
  const where = formatPath(issue.path)
  return where === '' ? issue.message : `${where}: ${issue.message}`
}

/** Upgrades and validates project data of unknown origin. */
export function parseProject(input: unknown): Result<MotionProject> {
  const migrated = migrateProject(input)
  if (!migrated.ok) return migrated

  const parsed = motionProjectSchema.safeParse(migrated.value)
  if (!parsed.success) return fail(describeFirstIssue(parsed.error))
  return ok(parsed.data)
}

/** Same as `parseProject`, starting from the text of a JSON file. */
export function parseProjectJson(text: string): Result<MotionProject> {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown error'
    return fail(`Not valid JSON: ${reason}`)
  }
  return parseProject(data)
}

/**
 * The project as JSON text, indented so a person can read and diff it.
 * `parseProjectJson(serializeProject(p))` gives back an equal project (tested).
 */
export function serializeProject(project: MotionProject): string {
  return JSON.stringify(project, null, 2)
}
