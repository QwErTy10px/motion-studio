/**
 * Editing an element's name, text and style through `updateElementInProject` (Checkpoint 3).
 *
 * What matters here: a good value is applied and changes ONLY what it names, every bad value is
 * refused with a clear sentence and leaves the project exactly as it was (the same object), and
 * nothing can change an id or a type.
 */
import { describe, expect, it } from 'vitest'
import { unwrap } from '../testing/unwrap'
import { createElement } from './elementFactory'
import { addElementToProject, createEmptyProject, findElement, updateElementInProject } from './projectOperations'
import { LIMITS } from './schema'
import type { ElementType, MotionProject } from './types'

function projectWith(types: ElementType[]): MotionProject {
  let project = createEmptyProject({ id: 'p1' })
  types.forEach((type, index) => {
    project = unwrap(addElementToProject(project, createElement(project, type, `e${index}`)))
  })
  return project
}

const [RECT, TEXT, BUTTON, CIRCLE] = ['e0', 'e1', 'e2', 'e3']
const project = () => projectWith(['rectangle', 'text', 'button', 'circle'])
const get = (p: MotionProject, id: string) => {
  const element = findElement(p, id)
  if (!element) throw new Error(`no element ${id}`)
  return element
}

describe('name', () => {
  it('renames an element and keeps its id', () => {
    const next = unwrap(updateElementInProject(project(), RECT, { name: 'Hero card' }))
    expect(get(next, RECT).name).toBe('Hero card')
    expect(get(next, RECT).id).toBe(RECT)
  })

  it('trims surrounding spaces', () => {
    const next = unwrap(updateElementInProject(project(), RECT, { name: '   Hero   ' }))
    expect(get(next, RECT).name).toBe('Hero')
  })

  it.each([
    ['empty', '', 'Name must not be empty'],
    ['only spaces', '    ', 'Name must not be empty'],
    ['too long', 'x'.repeat(LIMITS.name.maxLength + 1), `Name must be at most ${LIMITS.name.maxLength} characters`],
    ['not text', 42, 'Name must be text'],
  ])('refuses a name that is %s', (_label, value, message) => {
    const before = project()
    expect(updateElementInProject(before, RECT, { name: value })).toEqual({ ok: false, error: message })
  })

  it('accepts a name exactly at the limit, and unusual characters', () => {
    expect(updateElementInProject(project(), RECT, { name: 'x'.repeat(LIMITS.name.maxLength) }).ok).toBe(true)
    expect(updateElementInProject(project(), RECT, { name: '日本語 <b>tag</b> "quoted" 🎬' }).ok).toBe(true)
  })

  it('allows two elements to share a name (names are labels; ids identify)', () => {
    const next = unwrap(updateElementInProject(project(), RECT, { name: get(project(), CIRCLE).name }))
    expect(get(next, RECT).name).toBe(get(next, CIRCLE).name)
  })
})

describe('text', () => {
  it.each([
    ['text', TEXT],
    ['button', BUTTON],
  ])('changes the text of a %s element', (_type, id) => {
    const next = unwrap(updateElementInProject(project(), id, { text: 'Hello world' }))
    expect(get(next, id).text).toBe('Hello world')
  })

  it('allows empty text and text at the limit, and keeps inner spaces as typed', () => {
    expect(get(unwrap(updateElementInProject(project(), TEXT, { text: '' })), TEXT).text).toBe('')
    expect(updateElementInProject(project(), TEXT, { text: 'y'.repeat(LIMITS.text.maxLength) }).ok).toBe(true)
    expect(get(unwrap(updateElementInProject(project(), TEXT, { text: '  a  b  ' })), TEXT).text).toBe('  a  b  ')
  })

  it('refuses text that is too long, or not text', () => {
    const before = project()
    expect(updateElementInProject(before, TEXT, { text: 'y'.repeat(LIMITS.text.maxLength + 1) })).toEqual({
      ok: false,
      error: `Text must be at most ${LIMITS.text.maxLength} characters`,
    })
    expect(updateElementInProject(before, TEXT, { text: 5 })).toEqual({ ok: false, error: 'Text must be text' })
  })

  it.each([
    ['rectangle', RECT],
    ['circle', CIRCLE],
  ])('refuses text on a %s, whose label does not exist', (type, id) => {
    expect(updateElementInProject(project(), id, { text: 'nope' })).toEqual({
      ok: false,
      error: `A ${type} element cannot have text`,
    })
  })
})

describe('style', () => {
  it.each([
    ['backgroundColor', '#112233'],
    ['backgroundColor', 'transparent'],
    ['color', '#ABCDEF'],
    ['borderRadius', 0],
    ['borderRadius', 24.5],
    ['fontSize', 1],
    ['fontSize', 72],
    ['fontWeight', 100],
    ['fontWeight', 900],
  ] as const)('sets style.%s to %j', (key, value) => {
    const next = unwrap(updateElementInProject(project(), BUTTON, { style: { [key]: value } }))
    expect(get(next, BUTTON).style[key]).toBe(value)
  })

  it('changes only the style key it names and keeps the others', () => {
    const before = project()
    const next = unwrap(updateElementInProject(before, BUTTON, { style: { fontSize: 40 } }))
    expect(get(next, BUTTON).style).toEqual({ ...get(before, BUTTON).style, fontSize: 40 })
  })

  it('changes several style keys at once, leaving the rest', () => {
    const before = project()
    const next = unwrap(updateElementInProject(before, BUTTON, { style: { color: '#000000', fontWeight: 700 } }))
    expect(get(next, BUTTON).style).toEqual({ ...get(before, BUTTON).style, color: '#000000', fontWeight: 700 })
  })

  it('mixes style, name and geometry in one patch', () => {
    const next = unwrap(updateElementInProject(project(), RECT, { name: 'Card', x: 5, style: { borderRadius: 30 } }))
    expect(get(next, RECT)).toMatchObject({ name: 'Card', x: 5, style: { borderRadius: 30 } })
  })

  it('ignores undefined values, in the patch and inside style', () => {
    const before = project()
    const next = unwrap(updateElementInProject(before, BUTTON, { name: undefined, text: undefined, style: { fontSize: undefined, color: '#000000' } }))
    expect(get(next, BUTTON)).toEqual({ ...get(before, BUTTON), style: { ...get(before, BUTTON).style, color: '#000000' } })
  })

  it('leaves the other elements, and their objects, untouched', () => {
    const before = project()
    const next = unwrap(updateElementInProject(before, BUTTON, { style: { fontSize: 40 } }))
    for (const id of [RECT, TEXT, CIRCLE]) expect(get(next, id)).toBe(get(before, id))
  })

  it('does not change the project it was given', () => {
    const before = project()
    const snapshot = structuredClone(before)
    unwrap(updateElementInProject(before, BUTTON, { name: 'Changed', text: 'x', style: { fontSize: 40 } }))
    expect(before).toEqual(snapshot)
  })

  it('accepts a style on a circle even though its radius is ignored when drawn', () => {
    expect(updateElementInProject(project(), CIRCLE, { style: { borderRadius: 12 } }).ok).toBe(true)
  })

  it.each([
    ['a colour name', { backgroundColor: 'red' }, 'Color must look like #rrggbb or "transparent"'],
    ['a short hex colour', { color: '#fff' }, 'Color must look like #rrggbb or "transparent"'],
    ['a colour with no #', { color: '112233' }, 'Color must look like #rrggbb or "transparent"'],
    ['an rgb() colour', { backgroundColor: 'rgb(1,2,3)' }, 'Color must look like #rrggbb or "transparent"'],
    ['an empty colour', { backgroundColor: '' }, 'Color must look like #rrggbb or "transparent"'],
    ['a font size of 0', { fontSize: 0 }, 'Font size must be at least 1'],
    ['a huge font size', { fontSize: LIMITS.fontSize.max + 1 }, `Font size must be at most ${LIMITS.fontSize.max}`],
    ['a negative radius', { borderRadius: -1 }, 'Border radius must be at least 0'],
    ['a font weight not in steps of 100', { fontWeight: 450 }, 'Font weight must be a multiple of 100'],
    ['a font weight of 50', { fontWeight: 50 }, 'Font weight must be at least 100'],
    ['a font weight of 1000', { fontWeight: 1000 }, 'Font weight must be at most 900'],
    ['a string for a number', { fontSize: '20' }, 'Font size must be a number'],
    ['NaN', { borderRadius: Number.NaN }, 'Border radius must be a number'],
    ['Infinity', { fontSize: Infinity }, 'Font size must be a number'],
  ])('refuses %s', (_label, style, message) => {
    expect(updateElementInProject(project(), BUTTON, { style })).toEqual({ ok: false, error: message })
  })

  it('refuses unknown style keys', () => {
    expect(updateElementInProject(project(), BUTTON, { style: { fontFamily: 'serif' } }).ok).toBe(false)
  })

  it('refuses a style that is not an object', () => {
    for (const style of [null, 'bold', 5, [], true]) {
      expect(updateElementInProject(project(), BUTTON, { style }).ok, JSON.stringify(style)).toBe(false)
    }
  })

  it('treats an empty style patch as no change (same project object)', () => {
    const before = project()
    expect(unwrap(updateElementInProject(before, BUTTON, { style: {} }))).toBe(before)
  })

  it('treats setting a value to what it already is as no change', () => {
    const before = project()
    const same = get(before, BUTTON).style.fontSize
    expect(unwrap(updateElementInProject(before, BUTTON, { style: { fontSize: same } }))).toBe(before)
  })
})

describe('refusals leave the project untouched', () => {
  it('returns a failure and never a changed project, for a mix of good and bad keys', () => {
    const before = project()
    const result = updateElementInProject(before, BUTTON, { name: 'Good', style: { fontSize: 0 } })
    expect(result.ok).toBe(false)
    // The caller still holds the original, which did not receive the valid name.
    expect(get(before, BUTTON).name).not.toBe('Good')
  })

  it.each([{ id: 'other' }, { type: 'circle' }, { schemaVersion: 2 }, { elements: [] }, { banana: 1 }])(
    'refuses %j: ids, types and anything unknown cannot be patched',
    (patch) => {
      expect(updateElementInProject(project(), BUTTON, patch).ok).toBe(false)
    },
  )

  it('refuses an unknown element', () => {
    expect(updateElementInProject(project(), 'ghost', { name: 'x' })).toEqual({ ok: false, error: 'Element "ghost" not found' })
  })
})
