/**
 * The migration runner, tested with FAKE migrations. The real registry is empty (there is only one
 * schema version), so these tests are what prove the upgrade chain works before the first real one.
 */
import { describe, expect, it } from 'vitest'
import { CURRENT_SCHEMA_VERSION, MIGRATIONS, migrateProject, type MigrationRegistry } from './migrations'
import { createEmptyProject } from './projectOperations'

describe('the real registry', () => {
  it('has nothing to migrate yet, and says which version the app writes', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(1)
    expect(Object.keys(MIGRATIONS)).toEqual([])
  })

  it('every migration the real registry will ever hold must cover versions below the current one', () => {
    // Guards the day someone adds a migration: a key at or above the current version can never run.
    for (const key of Object.keys(MIGRATIONS)) {
      expect(Number(key)).toBeLessThan(CURRENT_SCHEMA_VERSION)
    }
  })
})

describe('migrateProject: input checks', () => {
  it.each([
    ['null', null],
    ['a number', 5],
    ['a string', '{"schemaVersion":1}'],
    ['an array', [{ schemaVersion: 1 }]],
    ['undefined', undefined],
  ])('rejects %s', (_label, input) => {
    expect(migrateProject(input)).toEqual({ ok: false, error: 'Project data must be an object' })
  })

  it.each([
    ['missing', {}],
    ['a string', { schemaVersion: '1' }],
    ['a fraction', { schemaVersion: 1.5 }],
    ['negative', { schemaVersion: -1 }],
    ['NaN', { schemaVersion: Number.NaN }],
    ['null', { schemaVersion: null }],
  ])('rejects a schemaVersion that is %s', (_label, input) => {
    expect(migrateProject(input)).toEqual({ ok: false, error: 'Project has no valid schemaVersion' })
  })

  it('rejects a project from a newer app, with a message that says so', () => {
    const result = migrateProject({ schemaVersion: CURRENT_SCHEMA_VERSION + 1 })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error).toContain('newer version of Motion Studio')
      expect(result.error).toContain(`schema version ${CURRENT_SCHEMA_VERSION + 1}`)
      expect(result.error).toContain(`up to ${CURRENT_SCHEMA_VERSION}`)
    }
  })
})

describe('migrateProject: current version', () => {
  it('passes a current project through unchanged, as a copy', () => {
    const project = createEmptyProject({ id: 'p' })
    const result = migrateProject(project)
    expect(result).toEqual({ ok: true, value: project })
    expect(result.ok && result.value).not.toBe(project)
  })
})

describe('migrateProject: upgrade chain (fake registries)', () => {
  /** v0 had `title`; v1 calls it `name`. */
  const v0ToV1: MigrationRegistry = {
    0: (old) => {
      const { title, ...rest } = old
      return { ...rest, name: title }
    },
  }

  it('upgrades one version', () => {
    const result = migrateProject({ schemaVersion: 0, title: 'Old', id: 'p' }, v0ToV1, 1)
    expect(result).toEqual({ ok: true, value: { schemaVersion: 1, name: 'Old', id: 'p' } })
  })

  it('runs several migrations in order, from the file version up to the target', () => {
    const calls: number[] = []
    const registry: MigrationRegistry = {
      0: (data) => (calls.push(0), { ...data, a: true }),
      1: (data) => (calls.push(1), { ...data, b: true }),
      2: (data) => (calls.push(2), { ...data, c: true }),
    }

    expect(migrateProject({ schemaVersion: 0 }, registry, 3)).toEqual({
      ok: true,
      value: { schemaVersion: 3, a: true, b: true, c: true },
    })
    expect(calls).toEqual([0, 1, 2])

    calls.length = 0
    // A file already at version 2 only needs the last step.
    expect(migrateProject({ schemaVersion: 2 }, registry, 3)).toEqual({ ok: true, value: { schemaVersion: 3, c: true } })
    expect(calls).toEqual([2])
  })

  it('sets schemaVersion itself, even if a migration forgets to', () => {
    const forgetful: MigrationRegistry = { 0: (data) => ({ ...data, changed: true }) }
    const result = migrateProject({ schemaVersion: 0 }, forgetful, 1)
    expect(result).toEqual({ ok: true, value: { schemaVersion: 1, changed: true } })
  })

  it('never lets a migration decide the version (a wrong one is overwritten)', () => {
    const wrong: MigrationRegistry = { 0: (data) => ({ ...data, schemaVersion: 99 }) }
    expect(migrateProject({ schemaVersion: 0 }, wrong, 1)).toEqual({ ok: true, value: { schemaVersion: 1 } })
  })

  it('does not modify the data it was given, even if a migration edits its input in place', () => {
    const rude: MigrationRegistry = {
      0: (data) => {
        data.name = 'changed in place'
        delete data.extra
        return data
      },
    }
    const input = { schemaVersion: 0, name: 'original', extra: { nested: 1 } }
    const snapshot = structuredClone(input)
    migrateProject(input, rude, 1)
    expect(input).toEqual(snapshot)
  })

  it('fails clearly when a step is missing from the chain', () => {
    const gap: MigrationRegistry = { 0: (data) => data } // no step for 1 → 2
    const result = migrateProject({ schemaVersion: 0 }, gap, 2)
    expect(result).toEqual({
      ok: false,
      error: 'Cannot upgrade a project from schema version 1: no migration exists',
    })
  })

  it('turns a migration that throws into a failure instead of crashing', () => {
    const broken: MigrationRegistry = {
      0: () => {
        throw new Error('field "title" is missing')
      },
    }
    const result = migrateProject({ schemaVersion: 0 }, broken, 1)
    expect(result).toEqual({
      ok: false,
      error: 'Could not upgrade the project from schema version 0: field "title" is missing',
    })
  })

  it('a version below the current one with no registered migration is refused (real registry)', () => {
    expect(migrateProject({ schemaVersion: 0 })).toEqual({
      ok: false,
      error: 'Cannot upgrade a project from schema version 0: no migration exists',
    })
  })
})
