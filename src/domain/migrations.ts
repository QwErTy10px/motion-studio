/**
 * Schema migrations: how an OLD saved project becomes a project the current code understands.
 *
 * Why this exists. A saved file records the `schemaVersion` it was written with. When a later
 * version of Motion Studio changes the project shape (for example animation adds `tracks`),
 * files written by the old version must still open. Each change to the shape therefore ships with
 * one small function that upgrades version N to N + 1. Opening an old file runs the functions in
 * order, N → N+1 → … → current, and only then validates the result with the normal schema.
 *
 * Nothing has changed shape yet, so `MIGRATIONS` is empty and version 1 is the only version.
 * The machinery is built and tested NOW (with fake steps) so that the first real migration is
 * "write one function and register it", not "invent a process under pressure".
 *
 * Rules for writing a migration (they keep old files safe):
 *   - Pure: take the old data, return the new data. Never touch anything else.
 *   - Do not set `schemaVersion`; `migrateProject` does it, so no step can forget.
 *   - Never delete or reuse a migration once released. Old files may still need it.
 */
import { fail, ok, type Result } from './result'

/** The `schemaVersion` this build of the app reads and writes. Bump it with every shape change. */
export const CURRENT_SCHEMA_VERSION = 1

/** Upgrades project data from one version to the next. `input` is a private copy it may change freely. */
export type Migration = (input: Record<string, unknown>) => Record<string, unknown>

/** `registry[n]` upgrades version n to version n + 1. */
export type MigrationRegistry = Readonly<Record<number, Migration>>

export const MIGRATIONS: MigrationRegistry = {}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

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
