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

/**
 * The largest project file that is read, in characters (about 10 MB of plain text). Checked before parsing.
 * It was 5 MB before animation; animation data can roughly double the size of the largest legal project, so it
 * was raised. A test builds that largest legal project and proves it still fits (projectTransfer.test.ts).
 */
export const MAX_IMPORT_CHARACTERS = 10_000_000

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

/**
 * A project file chosen by the user, turned into a project that is safe to add as a NEW project.
 *
 * It goes through exactly the same gate as everything from outside (`parseProjectJson`: size, JSON,
 * migration, strict validation), so a file that is too large, not JSON, from a newer version, or invalid
 * is refused with one sentence and nothing else happens.
 *
 * The project always gets a NEW id. A file exported from this editor still carries the id of the project
 * it came from, so importing it a second time (or into the same browser it came from) would otherwise
 * point at a project that already exists, and saving it would replace that project. A new id makes an
 * import unable to overwrite anything. Element ids stay as they are: they only need to be unique
 * inside one project.
 */
export function importProjectJson(text: string): Result<MotionProject> {
  if (text.length > MAX_IMPORT_CHARACTERS) {
    return fail(`The file is too large (the limit is ${Math.round(MAX_IMPORT_CHARACTERS / 1_000_000)} MB)`)
  }
  const parsed = parseProjectJson(text)
  if (!parsed.ok) return parsed
  return ok({ ...parsed.value, id: crypto.randomUUID() })
}

/**
 * A safe file name for exporting a project: `<name>.motion.json`. Characters that Windows, macOS or Linux
 * do not allow in file names become "-", reserved Windows names get a prefix, and an empty result
 * falls back to "project".
 */
export function exportFileName(projectName: string): string {
  // Control characters (code below 32) are replaced one by one; the others are matched by a pattern.
  const printable = Array.from(projectName, (character) => (character.charCodeAt(0) < 32 ? '-' : character)).join('')
  let base = printable
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
    .slice(0, 80)
    .trim()
  if (base === '') base = 'project'
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base)) base = `_${base}`
  return `${base}.motion.json`
}
