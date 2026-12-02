/**
 * The migration runner, tested with FAKE migrations (that is what proves the upgrade chain works), and
 * then the one REAL migration, version 1 to 2, against a real version 1 project kept as a fixture file.
 */
import { describe, expect, it } from 'vitest'
import projectV1Text from './fixtures/projectV1.motion.json?raw'
import { isValidId, replacementId } from './ids'
import { CURRENT_SCHEMA_VERSION, MIGRATIONS, migrateProject, type MigrationRegistry } from './migrations'
import { parseProject } from './projectJson'
import { createEmptyProject } from './projectOperations'
import { LIMITS } from './schema'

describe('the real registry', () => {
  it('says which version the app writes, and has exactly one step: 1 to 2', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(2)
    expect(Object.keys(MIGRATIONS)).toEqual(['1'])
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

// ── The real migration: version 1 to 2 ──────────────────────────────────────────────────────

/** A real version 1 project (the data model document's example as it was before animation). */
const projectV1 = () => JSON.parse(projectV1Text) as Record<string, unknown> & { elements: Record<string, unknown>[] }

describe('migration 1 to 2 (scale and animation)', () => {
  it('the fixture really is a version 1 project that the current schema refuses on its own', () => {
    const v1 = projectV1()
    expect(v1.schemaVersion).toBe(1)
    expect(v1.elements.every((element) => !('scale' in element))).toBe(true)
    expect('animation' in v1).toBe(false)
  })

  it('gives every element scale 1 and the project an empty animation of the default length', () => {
    const migrated = migrateProject(projectV1())
    expect(migrated.ok).toBe(true)
    if (!migrated.ok) return
    const project = migrated.value as ReturnType<typeof projectV1> & { animation: unknown }
    expect(project.schemaVersion).toBe(2)
    expect(project.elements.map((element) => element.scale)).toEqual([1, 1])
    expect(project.animation).toEqual({ durationMs: 5000, tracks: [] })
  })

  it('the length it gives is the current default (the migration keeps its own copy, so this guards the two staying equal)', () => {
    const migrated = migrateProject(projectV1())
    expect(migrated.ok && (migrated.value as { animation: { durationMs: number } }).animation.durationMs).toBe(LIMITS.duration.defaultMs)
  })

  it('keeps everything else exactly: ids, names, order, geometry, text and style', () => {
    const v1 = projectV1()
    const migrated = migrateProject(v1)
    if (!migrated.ok) throw new Error(migrated.error)
    const project = migrated.value as typeof v1
    expect(project.id).toBe(v1.id)
    expect(project.name).toBe(v1.name)
    expect(project.canvas).toEqual(v1.canvas)
    project.elements.forEach((element, index) => {
      const { scale, ...rest } = element
      expect(scale).toBe(1)
      expect(rest).toEqual(v1.elements[index])
    })
  })

  it('parseProject turns the real version 1 file into a valid version 2 project that looks the same', () => {
    const v1 = projectV1()
    const result = parseProject(v1)
    if (!result.ok) throw new Error(result.error)
    expect(result.value.schemaVersion).toBe(2)
    expect(result.value.elements.map((element) => element.id)).toEqual(v1.elements.map((element) => element.id))
    expect(result.value.elements.map((element) => [element.x, element.y, element.width, element.height, element.rotation, element.opacity])).toEqual(
      v1.elements.map((element) => [element.x, element.y, element.width, element.height, element.rotation, element.opacity]),
    )
    expect(result.value.animation).toEqual({ durationMs: 5000, tracks: [] })
  })

  it('never modifies the data it was given', () => {
    const v1 = projectV1()
    const snapshot = structuredClone(v1)
    migrateProject(v1)
    expect(v1).toEqual(snapshot)
  })

  it('an empty version 1 project (no elements) migrates too', () => {
    const result = parseProject({ schemaVersion: 1, id: 'p', name: 'Empty', canvas: { width: 960, height: 540, backgroundColor: '#1b1e27' }, elements: [] })
    expect(result.ok && result.value.animation).toEqual({ durationMs: 5000, tracks: [] })
  })

  it('migrating the same file twice gives equal results', () => {
    expect(migrateProject(projectV1())).toEqual(migrateProject(projectV1()))
  })

  it('does not repair: a version 1 file with a wrong element is still refused, with the schema message', () => {
    const v1 = projectV1()
    v1.elements[0]!.width = -5
    expect(parseProject(v1)).toMatchObject({ ok: false, error: expect.stringMatching(/^elements\[0\]\.width: Width must be at least 1/) })
  })

  it('does not repair: values already present are left for the schema to judge (a bad scale is refused, not replaced)', () => {
    const v1 = projectV1()
    v1.elements[0]!.scale = 0
    expect(parseProject(v1)).toMatchObject({ ok: false, error: expect.stringMatching(/Scale must be at least 0.01/) })
    const withAnimation = { ...projectV1(), animation: { durationMs: 5, tracks: [] } }
    expect(parseProject(withAnimation)).toMatchObject({ ok: false, error: expect.stringMatching(/^animation\.durationMs/) })
  })

  it('damaged version 1 data stays refused instead of crashing', () => {
    for (const bad of [
      { schemaVersion: 1 },
      { schemaVersion: 1, elements: 'not a list' },
      { schemaVersion: 1, elements: [null, 5, 'x'] },
      { schemaVersion: 1, id: 'p', name: 'n', canvas: {}, elements: [[1]] },
    ]) {
      expect(parseProject(bad).ok, JSON.stringify(bad)).toBe(false)
    }
  })

  it('a version 2 project is not migrated again (it passes through unchanged)', () => {
    const project = createEmptyProject({ id: 'p' })
    expect(parseProject(project)).toEqual({ ok: true, value: project })
  })

  it('a newer version is still refused, and the message names both versions', () => {
    expect(migrateProject({ schemaVersion: 3 })).toMatchObject({ ok: false, error: expect.stringContaining('up to 2') })
  })
})

// ── The real migration: element ids that version 2 would refuse ───────────────────────────────

describe('migration 1 to 2: element ids that version 2 refuses', () => {
  type V1 = Record<string, unknown> & { elements: Record<string, unknown>[] }
  /** The real version 1 project with its element ids replaced by `ids`, copying the first element's other fields. */
  function withIds(...ids: unknown[]): V1 {
    const base = projectV1()
    const template = base.elements[0]!
    base.elements = ids.map((id, index) => ({ ...template, id, name: `Layer ${index}`, ...(template.text === undefined ? {} : { text: `Text ${index}` }) }))
    return base
  }
  const idsOf = (migrated: unknown) => ((migrated as V1).elements).map((element) => element.id)
  const migrate = (input: unknown) => {
    const result = migrateProject(input)
    if (!result.ok) throw new Error(result.error)
    return result.value as V1
  }

  const LONG = 'a-very-long-descriptive-element-name-that-goes-on-and-on-and-on-forever'
  const ODD = ['my element / 1', 'café', '图层 1', '😀 party', 'with "quotes"', 'tab\there', LONG, 'x'.repeat(49)]

  it('every nonconforming id becomes a valid, unique id, and the project then passes the real gate', () => {
    const migrated = migrate(withIds(...ODD))
    const ids = idsOf(migrated) as string[]
    expect(ids).toHaveLength(ODD.length)
    for (const id of ids) expect(isValidId(id), id).toBe(true)
    expect(new Set(ids).size).toBe(ODD.length)
    expect(parseProject(withIds(...ODD)).ok).toBe(true)
  })

  it('preserves every already valid id EXACTLY, including ones that look odd, and replaces only the others', () => {
    const valid = ['0f8fad5b-d9cb-469f-a165-70867728950e', 'hero.title_v2:final-1', '.', '-', 'A', 'x'.repeat(48)]
    const migrated = migrate(withIds(valid[0], 'needs replacing', valid[1], valid[2], '图层', valid[3], valid[4], valid[5]))
    const ids = idsOf(migrated) as string[]
    expect([ids[0], ids[2], ids[3], ids[5], ids[6], ids[7]]).toEqual(valid)
    expect(isValidId(ids[1])).toBe(true)
    expect(ids[1]).not.toBe('needs replacing')
    expect(isValidId(ids[4])).toBe(true)
  })

  it('RESERVES the valid ids first: a replacement can never take the id of an element that comes later', () => {
    const invalid = 'clash me'
    const wouldBe = replacementId(invalid, new Set()) // the id the replacement would get if nothing were reserved
    const migrated = migrate(withIds(invalid, wouldBe)) // the invalid element comes BEFORE the valid element that owns that id
    const [first, second] = idsOf(migrated) as string[]
    expect(second).toBe(wouldBe) // the valid id is kept exactly
    expect(first).not.toBe(wouldBe) // and the replacement stepped aside
    expect(first).toBe(`${wouldBe}-1`)
    expect(isValidId(first)).toBe(true)
  })

  it('detects collisions between replacements too: several clashes in a row each get their own id', () => {
    const invalid = 'clash me'
    const base = replacementId(invalid, new Set())
    // The valid elements own the first three candidates; two different invalid ids that clean the same way follow.
    const migrated = migrate(withIds(base, `${base}-1`, `${base}-2`, invalid, invalid + '!'))
    const ids = idsOf(migrated) as string[]
    expect(ids.slice(0, 3)).toEqual([base, `${base}-1`, `${base}-2`])
    expect(ids[3]).toBe(`${base}-3`)
    expect(new Set(ids).size).toBe(5)
    for (const id of ids) expect(isValidId(id)).toBe(true)
  })

  it('two different invalid ids that clean to the same text still get different ids', () => {
    const migrated = migrate(withIds('a b', 'a/b', 'a\\b', 'a"b'))
    const ids = idsOf(migrated) as string[]
    expect(new Set(ids).size).toBe(4)
    for (const id of ids) expect(id).toMatch(/^a-b-/)
  })

  it('long ids that differ only at the end stay different', () => {
    const migrated = migrate(withIds(`${LONG}-1`, `${LONG}-2`, `${LONG}-3`))
    expect(new Set(idsOf(migrated)).size).toBe(3)
  })

  it('an id repeated by a damaged file stays repeated, so the schema still refuses it (the migration does not repair duplicates)', () => {
    const file = withIds('dup id', 'dup id')
    const ids = idsOf(migrate(file)) as string[]
    expect(ids[0]).toBe(ids[1])
    expect(parseProject(file)).toMatchObject({ ok: false, error: expect.stringMatching(/Duplicate element id/) })
  })

  it('is deterministic: migrating the same file twice, or in a fresh copy, gives the same ids', () => {
    const file = withIds(...ODD)
    expect(idsOf(migrate(file))).toEqual(idsOf(migrate(file)))
    expect(idsOf(migrate(structuredClone(file)))).toEqual(idsOf(migrate(file)))
  })

  it('does not change a thing but the ids: names, text, order, geometry, style and everything else', () => {
    const file = withIds(...ODD)
    const migrated = migrate(file)
    migrated.elements.forEach((element, index) => {
      const { id, scale, ...rest } = element
      const { id: oldId, ...oldRest } = file.elements[index]!
      expect(rest).toEqual(oldRest)
      expect(scale).toBe(1)
      expect(id).not.toBe(oldId)
    })
    expect(migrated.name).toBe(file.name)
    expect(migrated.id).toBe(file.id)
    expect(migrated.canvas).toEqual(file.canvas)
    expect(migrated.elements.map((element) => element.name)).toEqual(file.elements.map((element) => element.name))
  })

  it('never modifies the data it was given', () => {
    const file = withIds(...ODD, 'ok-id')
    const snapshot = structuredClone(file)
    migrate(file)
    migrateProject(file)
    expect(file).toEqual(snapshot)
  })

  it('leaves the PROJECT id alone (it is the key of the stored record)', () => {
    const file = { ...withIds('a b'), id: 'a project id with spaces / and 图层' }
    expect(migrate(file).id).toBe('a project id with spaces / and 图层')
  })

  it('Unicode names and text are not touched, even when the id beside them is replaced', () => {
    const file = withIds('图层 1')
    file.elements[0]!.name = '图层 😀 “quoted” / slash'
    const migrated = migrate(file)
    expect(migrated.elements[0]!.name).toBe('图层 😀 “quoted” / slash')
    expect(isValidId(migrated.elements[0]!.id)).toBe(true)
  })

  it('leaves ids that are not text alone, so the schema can refuse them with its own message', () => {
    const migrated = migrate(withIds(5, null, undefined, { a: 1 }, 'fine'))
    expect(idsOf(migrated)).toEqual([5, null, undefined, { a: 1 }, 'fine'])
    expect(parseProject(withIds(5))).toMatchObject({ ok: false, error: expect.stringMatching(/^elements\[0\]\.id/) })
  })

  it('an element with no id at all is left for the schema to refuse', () => {
    const file = withIds('x')
    delete file.elements[0]!.id
    expect('id' in migrate(file).elements[0]!).toBe(false)
    expect(parseProject(file).ok).toBe(false)
  })

  it('handles a project made only of invalid ids, at the element limit (1000), all unique', () => {
    const migrated = migrate(withIds(...Array.from({ length: 1000 }, (_, index) => `element ${index} / ${'z'.repeat(60)}`)))
    const ids = idsOf(migrated) as string[]
    expect(new Set(ids).size).toBe(1000)
    for (const id of ids) expect(isValidId(id)).toBe(true)
  })

  it('a file that is already valid is not changed at all (apart from the new scale and animation)', () => {
    const file = projectV1()
    const migrated = migrate(file)
    expect(idsOf(migrated)).toEqual(file.elements.map((element) => element.id))
  })

  it('no element refers to another in version 1, so replacing an id breaks no reference (the migration relies on this)', () => {
    // The only places an element id can appear in a version 1 project: the element's own `id`. Prove it on the real fixture.
    const text = projectV1Text
    for (const element of projectV1().elements) {
      const occurrences = text.split(`"${element.id as string}"`).length - 1
      expect(occurrences, `id ${element.id as string}`).toBe(1)
    }
  })
})
