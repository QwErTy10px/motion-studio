import { describe, expect, it } from 'vitest'
import { unwrap } from '../testing/unwrap'
import { CURRENT_SCHEMA_VERSION } from './migrations'
import { createElement } from './elementFactory'
import { addElementToProject, createEmptyProject } from './projectOperations'
import { parseProject, parseProjectJson, serializeProject } from './projectJson'
import type { ElementType, MotionProject } from './types'

function sampleProject(): MotionProject {
  let project = createEmptyProject({ id: 'p1', name: 'Sample' })
  for (const [type, id] of [['rectangle', 'a'], ['circle', 'b'], ['text', 'c'], ['button', 'd']] as [ElementType, string][]) {
    project = unwrap(addElementToProject(project, createElement(project, type, id)))
  }
  return project
}

/** A plain-data copy, the way a project looks after being read from JSON or IndexedDB. */
const asData = (project: MotionProject): Record<string, unknown> => JSON.parse(JSON.stringify(project)) as Record<string, unknown>

describe('parseProject: accepting', () => {
  it('accepts an empty project and a project with every element type', () => {
    expect(parseProject(createEmptyProject()).ok).toBe(true)
    expect(parseProject(sampleProject()).ok).toBe(true)
  })

  it('returns an equal but separate copy (nothing is shared with the input)', () => {
    const input = asData(sampleProject())
    const output = unwrap(parseProject(input))
    expect(output).toEqual(input)
    expect(output).not.toBe(input)
    expect(output.elements[0]).not.toBe((input.elements as unknown[])[0])
  })

  it('normalises names by trimming them', () => {
    const data = asData(sampleProject())
    data.name = '  Spaced out  '
    ;(data.elements as { name: string }[])[0]!.name = '  Box '
    const project = unwrap(parseProject(data))
    expect(project.name).toBe('Spaced out')
    expect(project.elements[0]?.name).toBe('Box')
  })
})

describe('parseProject: rejecting untrusted data', () => {
  it('rejects things that are not a project at all', () => {
    for (const input of [null, undefined, 5, 'text', [], true]) {
      expect(parseProject(input).ok, String(input)).toBe(false)
    }
  })

  it('rejects a missing or wrong schemaVersion', () => {
    const data = asData(sampleProject())
    delete data.schemaVersion
    expect(parseProject(data)).toEqual({ ok: false, error: 'Project has no valid schemaVersion' })
  })

  it('rejects a project from a newer version of the app', () => {
    const data = { ...asData(sampleProject()), schemaVersion: CURRENT_SCHEMA_VERSION + 1 }
    const result = parseProject(data)
    expect(!result.ok && result.error).toContain('newer version of Motion Studio')
  })

  it('rejects an old version that has no migration', () => {
    const data = { ...asData(sampleProject()), schemaVersion: 0 }
    expect(parseProject(data).ok).toBe(false)
  })

  it('rejects unknown keys (strict), at any depth', () => {
    expect(parseProject({ ...asData(sampleProject()), extra: 1 }).ok).toBe(false)

    const nested = asData(sampleProject())
    ;(nested.elements as Record<string, unknown>[])[0]!.surprise = true
    expect(parseProject(nested).ok).toBe(false)
  })

  it('rejects duplicate element ids and points at the second one', () => {
    const data = asData(sampleProject())
    ;(data.elements as { id: string }[])[2]!.id = 'a' // 'c' becomes a second 'a'
    expect(parseProject(data)).toEqual({ ok: false, error: 'elements[2].id: Duplicate element id "a"' })
  })

  it('rejects text on a rectangle and a button without text', () => {
    const withText = asData(sampleProject())
    ;(withText.elements as Record<string, unknown>[])[0]!.text = 'nope'
    expect(parseProject(withText)).toEqual({ ok: false, error: 'elements[0].text: A rectangle element cannot have text' })

    const withoutText = asData(sampleProject())
    delete (withoutText.elements as Record<string, unknown>[])[3]!.text
    expect(parseProject(withoutText)).toEqual({ ok: false, error: 'elements[3].text: A button element needs text' })
  })

  it('rejects an out-of-range value and says where it is', () => {
    const data = asData(sampleProject())
    ;(data.elements as { width: number }[])[1]!.width = 0
    expect(parseProject(data)).toEqual({ ok: false, error: 'elements[1].width: Width must be at least 1' })
  })

  it('rejects a font weight that is not a multiple of 100, and a bad colour', () => {
    const weight = asData(sampleProject())
    ;(weight.elements as { style: { fontWeight: number } }[])[0]!.style.fontWeight = 350
    expect(parseProject(weight)).toEqual({
      ok: false,
      error: 'elements[0].style.fontWeight: Font weight must be a multiple of 100',
    })

    const colour = asData(sampleProject())
    ;(colour.elements as { style: { color: string } }[])[0]!.style.color = 'red'
    expect(parseProject(colour).ok).toBe(false)
  })

  it('rejects an empty or too-long project name', () => {
    expect(parseProject({ ...asData(sampleProject()), name: '   ' })).toEqual({
      ok: false,
      error: 'name: Project name must not be empty',
    })
    expect(parseProject({ ...asData(sampleProject()), name: 'x'.repeat(101) }).ok).toBe(false)
  })

  it('does not modify the data it was given', () => {
    const data = asData(sampleProject())
    data.name = '  padded  '
    const snapshot = structuredClone(data)
    parseProject(data)
    expect(data).toEqual(snapshot)
  })
})

describe('parseProject: malformed shapes never throw', () => {
  // The gate must answer every input with a Result. A throw here would crash the loader on a corrupt
  // file, and the cross-field rules (which read `elements`, `type`, `text`) are where that could happen.
  const base = () => asData(sampleProject())
  const withElements = (elements: unknown) => ({ ...base(), elements })
  const withElement = (patch: Record<string, unknown>) => {
    const data = base()
    ;(data.elements as Record<string, unknown>[])[0] = { ...(data.elements as Record<string, unknown>[])[0], ...patch }
    return data
  }

  const malformed: [string, unknown][] = [
    ['elements is a number', withElements(5)],
    ['elements is a string', withElements('abc')],
    ['elements is an object', withElements({ length: 1, 0: { id: 'a' } })],
    ['elements is null', withElements(null)],
    ['elements holds null', withElements([null])],
    ['elements holds an array', withElements([[]])],
    ['elements holds a number', withElements([5])],
    ['elements holds an empty object', withElements([{}])],
    ['an element with only an id', withElements([{ id: 'a' }])],
    ['two elements with only the same id', withElements([{ id: 'a' }, { id: 'a' }])],
    ['an element whose id is a number', withElement({ id: 7 })],
    ['an element with an unknown type', withElement({ type: 'banana' })],
    ['an element with an unknown type and text', withElement({ type: 'banana', text: 'x' })],
    ['an element whose type is missing', withElement({ type: undefined })],
    ['an element whose text is a number', withElement({ text: 5 })],
    ['an element whose text is null', withElement({ text: null })],
    ['an element whose name is an object', withElement({ name: {} })],
    ['an element whose style is null', withElement({ style: null })],
    ['an element whose style is an array', withElement({ style: [] })],
    ['canvas is null', { ...base(), canvas: null }],
    ['canvas is an array', { ...base(), canvas: [] }],
    ['canvas is empty', { ...base(), canvas: {} }],
    ['project name is an array', { ...base(), name: [] }],
    ['project id is null', { ...base(), id: null }],
    ['only a schemaVersion', { schemaVersion: 1 }],
    ['deep garbage', { schemaVersion: 1, id: 'p', name: 'n', canvas: { width: [[[]]] }, elements: [[[[{}]]]] }],
  ]

  it.each(malformed)('%s is refused, not thrown', (_label, input) => {
    let result: ReturnType<typeof parseProject> | undefined
    expect(() => {
      result = parseProject(input)
    }).not.toThrow()
    expect(result?.ok).toBe(false)
    expect(!result?.ok && typeof result?.error === 'string' && result.error.length > 0).toBe(true)
  })

  it('handles a project that refers to itself (a cycle), which JSON can never produce but a caller might pass', () => {
    const cyclic: Record<string, unknown> = { ...base() }
    cyclic.self = cyclic
    expect(parseProject(cyclic).ok).toBe(false) // refused as an unknown key, without recursing forever
  })

  it('accepts a large valid project in a reasonable time', () => {
    let project = createEmptyProject({ id: 'big' })
    for (let i = 0; i < 1000; i++) project = unwrap(addElementToProject(project, createElement(project, 'rectangle', `id-${i}`)))
    const started = performance.now()
    const result = parseProject(asData(project))
    expect(result.ok).toBe(true)
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('parseProjectJson', () => {
  it('parses valid JSON text', () => {
    const project = sampleProject()
    expect(unwrap(parseProjectJson(JSON.stringify(project)))).toEqual(project)
  })

  it.each([
    ['empty text', ''],
    ['truncated JSON', '{"schemaVersion": 1, "elements": ['],
    ['not JSON at all', 'hello'],
  ])('reports %s as invalid JSON', (_label, text) => {
    const result = parseProjectJson(text)
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toMatch(/^Not valid JSON: /)
  })

  it.each([['null'], ['42'], ['"text"'], ['[]'], ['{}']])('rejects the JSON value %s as a project', (text) => {
    expect(parseProjectJson(text).ok).toBe(false)
  })
})

describe('serializeProject', () => {
  it('writes indented JSON a person can read', () => {
    const text = serializeProject(createEmptyProject({ id: 'p', name: 'N' }))
    expect(text).toContain(`\n  "schemaVersion": ${CURRENT_SCHEMA_VERSION}`)
    expect(text.startsWith('{\n')).toBe(true)
  })

  it('round-trips: serialize then parse gives an equal project', () => {
    const project = sampleProject()
    expect(unwrap(parseProjectJson(serializeProject(project)))).toEqual(project)
  })

  it('round-trips an empty project', () => {
    const project = createEmptyProject({ id: 'empty' })
    expect(unwrap(parseProjectJson(serializeProject(project)))).toEqual(project)
  })
})
