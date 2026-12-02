/**
 * Schema migrations: how an OLD saved project becomes a project the current code understands.
 *
 * Why this exists. A saved file records the `schemaVersion` it was written with. When a later
 * version of Motion Studio changes the project shape (for example animation adds `tracks`),
 * files written by the old version must still open. Each change to the shape therefore ships with
 * one small function that upgrades version N to N + 1. Opening an old file runs the functions in
 * order, N → N+1 → … → current, and only then validates the result with the normal schema.
 *
 * The shape has changed once: version 2 added `scale` to every element and an `animation` section
 * to the project (Phase 2). `MIGRATIONS[1]` upgrades version 1 to 2. The machinery itself is tested
 * with fake steps in migrations.test.ts, and the real step with a real v1 project (a fixture file).
 *
 * Rules for writing a migration (they keep old files safe):
 *   - Pure: take the old data, return the new data. Never touch anything else.
 *   - Do not set `schemaVersion`; `migrateProject` does it, so no step can forget.
 *   - Never delete or reuse a migration once released. Old files may still need it.
 */
import { isValidId, replacementId } from './ids'
import { fail, ok, type Result } from './result'

/** The `schemaVersion` this build of the app reads and writes. Bump it with every shape change. */
export const CURRENT_SCHEMA_VERSION = 2

/** Upgrades project data from one version to the next. `input` is a private copy it may change freely. */
export type Migration = (input: Record<string, unknown>) => Record<string, unknown>

/** `registry[n]` upgrades version n to version n + 1. */
export type MigrationRegistry = Readonly<Record<number, Migration>>

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The length a migrated project's animation gets. It equals `LIMITS.duration.defaultMs` (schema.ts) and a
 * test keeps the two in step; a migration keeps its own copy because it must not change meaning if the
 * limits are edited later.
 */
const V2_DEFAULT_DURATION_MS = 5_000

/**
 * Version 1 to 2.
 *   - Every element gets `scale: 1` (the original size), so it looks exactly as before.
 *   - The project gets an empty animation: no tracks, so nothing moves, with the default duration.
 *   - An element id that version 2 would refuse (longer than 48 characters, or with characters outside
 *     `A-Z a-z 0-9 . _ : -`) is replaced by a valid one. Version 1 accepted any non-empty id.
 * Names, text, order and every other value are untouched, so nothing looks different.
 *
 * WHY REPLACING AN ELEMENT ID IS SAFE. In a version 1 project nothing refers to an element id: there are no
 * tracks, and the selection and the undo history are never saved. So changing an id cannot break a reference.
 * (The PROJECT id is different: it is the key of the stored record, so it is never changed here.)
 *
 * HOW THE REPLACEMENTS ARE CHOSEN (see `replacementId` in ids.ts). First EVERY already valid id is reserved, so a
 * replacement can never take an id that another element already has and that must be kept exactly. Then the
 * elements are visited in order and each invalid id gets a deterministic replacement that is not reserved; it is
 * reserved in turn, so two replacements cannot clash either. The same original id always maps to the same
 * replacement, so a file that wrongly repeats an invalid id still repeats it afterwards and the schema refuses it
 * (this migration does not repair duplicates).
 *
 * It only ADDS and RENAMES what must be renamed. It repairs nothing else: a value that is already there (even a
 * wrong one) is left for the schema to judge, and an `elements` that is not a list is passed on as it is so the
 * schema can refuse it with its own message. It builds new objects and never changes its input.
 */
const migrateV1ToV2: Migration = (old) => {
  const list: unknown[] | null = Array.isArray(old.elements) ? old.elements : null

  // Reserve the ids that are valid and must stay exactly as they are.
  const taken = new Set<string>()
  for (const element of list ?? []) {
    if (isPlainObject(element) && isValidId(element.id)) taken.add(element.id)
  }
  const replacements = new Map<string, string>()

  const elements = list
    ? list.map((element) => {
        if (!isPlainObject(element)) return element
        const migrated: Record<string, unknown> = { scale: 1, ...element }
        const id = element.id
        if (typeof id === 'string' && !isValidId(id)) {
          let replacement = replacements.get(id)
          if (replacement === undefined) {
            replacement = replacementId(id, taken)
            taken.add(replacement)
            replacements.set(id, replacement)
          }
          migrated.id = replacement
        }
        return migrated
      })
    : old.elements
  return { ...old, elements, animation: 'animation' in old ? old.animation : { durationMs: V2_DEFAULT_DURATION_MS, tracks: [] } }
}

export const MIGRATIONS: MigrationRegistry = { 1: migrateV1ToV2 }

/**
 * Upgrades untrusted project data to `targetVersion` (the current version unless a test says otherwise).
 *
 * This only moves the data between versions. It does NOT check that the data is valid: that is the
 * schema's job, and `parseProject` runs it right after. The input is never modified.
 */
export function migrateProject(
  input: unknown,
  registry: MigrationRegistry = MIGRATIONS,
  targetVersion: number = CURRENT_SCHEMA_VERSION,
): Result<unknown> {
  if (!isPlainObject(input)) return fail('Project data must be an object')

  const startVersion = input.schemaVersion
  if (typeof startVersion !== 'number' || !Number.isInteger(startVersion) || startVersion < 0) {
    return fail('Project has no valid schemaVersion')
  }
  if (startVersion > targetVersion) {
    return fail(
      `This project was made with a newer version of Motion Studio (schema version ${startVersion}; this app supports up to ${targetVersion})`,
    )
  }

  // Work on a copy, so a migration that edits its input in place can never damage the caller's data.
  let current: Record<string, unknown>
  try {
    current = structuredClone(input)
  } catch {
    return fail('Project data could not be read')
  }

  for (let version = startVersion; version < targetVersion; version++) {
    const migration = registry[version]
    if (!migration) return fail(`Cannot upgrade a project from schema version ${version}: no migration exists`)
    try {
      current = { ...migration(current), schemaVersion: version + 1 }
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error'
      return fail(`Could not upgrade the project from schema version ${version}: ${reason}`)
    }
  }

  return ok(current)
}
