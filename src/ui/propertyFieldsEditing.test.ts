/**
 * The Checkpoint 3 property fields: names, text, colours and style values.
 * They use the REAL command, store and domain, because the panel must be gated by the domain.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { findElement } from '../domain/projectOperations'
import { createEditorSession, type EditorSession } from '../state/session'
import { unwrap } from '../testing/unwrap'
import {
  BACKGROUND_FIELD,
  BORDER_RADIUS_FIELD,
  commitColorField,
  commitFieldText,
  commitStyleValue,
  commitTextField,
  contentField,
  FONT_SIZE_FIELD,
  FONT_WEIGHT_OPTIONS,
  NAME_FIELD,
  PROPERTY_FIELDS,
  readNumberField,
  TEXT_COLOR_FIELD,
  visibleGroups,
} from './propertyFields'

describe('which controls each element type shows', () => {
  it.each([
    ['text', { content: true, typography: true, cornerRadius: true }],
    ['button', { content: true, typography: true, cornerRadius: true }],
    ['rectangle', { content: false, typography: false, cornerRadius: true }],
    ['circle', { content: false, typography: false, cornerRadius: false }],
  ] as const)('%s', (type, expected) => {
    expect(visibleGroups(type)).toEqual(expected)
  })

  it('calls the content of a text element "Text" and of a button "Label"', () => {
    expect(contentField('text')).toEqual({ key: 'text', label: 'Text' })
    expect(contentField('button')).toEqual({ key: 'text', label: 'Label' })
  })
})

describe('number fields stored in the style', () => {
  let session: EditorSession
  const update = (id: string, patch: unknown) => session.commands.updateElement(id, patch)
  const element = (id: string) => {
    const found = findElement(session.stores.project.getState().project, id)
    if (!found) throw new Error('element missing')
    return found
  }

  beforeEach(() => {
    session = createEditorSession()
  })

  it('are marked as style values and read from the style', () => {
    expect(BORDER_RADIUS_FIELD.scope).toBe('style')
    expect(FONT_SIZE_FIELD.scope).toBe('style')
    const id = unwrap(session.commands.addElement('button'))
    expect(readNumberField(element(id), FONT_SIZE_FIELD)).toBe(element(id).style.fontSize)
    const x = PROPERTY_FIELDS[0]
    expect(x && readNumberField(element(id), x)).toBe(element(id).x)
  })

  it('apply a number to the style and keep the other style values', () => {
    const id = unwrap(session.commands.addElement('button'))
    const before = element(id).style
    unwrap(commitFieldText(id, FONT_SIZE_FIELD, '28', update))
    expect(element(id).style).toEqual({ ...before, fontSize: 28 })
  })

  it.each([
    ['0', 'Font size must be at least 1'],
    ['5000', 'Font size must be at most 1000'],
    ['abc', 'Font size must be a number'],
    ['', 'Font size must be a number'],
  ])('refuse font size %j with the domain message and change nothing', (text, message) => {
    const id = unwrap(session.commands.addElement('text'))
    const before = element(id)
    expect(commitFieldText(id, FONT_SIZE_FIELD, text, update)).toEqual({ ok: false, error: message })
    expect(element(id)).toBe(before)
  })

  it('apply and refuse the corner radius', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    unwrap(commitFieldText(id, BORDER_RADIUS_FIELD, '30', update))
    expect(element(id).style.borderRadius).toBe(30)
    expect(commitFieldText(id, BORDER_RADIUS_FIELD, '-2', update)).toEqual({ ok: false, error: 'Border radius must be at least 0' })
  })
})

describe('names, text, colours and choices against the real store', () => {
  let session: EditorSession
  const update = (id: string, patch: unknown) => session.commands.updateElement(id, patch)
  const element = (id: string) => {
    const found = findElement(session.stores.project.getState().project, id)
    if (!found) throw new Error('element missing')
    return found
  }

  beforeEach(() => {
    session = createEditorSession()
  })

  it('renames, and the domain trims the name', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    unwrap(commitTextField(id, NAME_FIELD, '  Hero  ', update))
    expect(element(id).name).toBe('Hero')
    expect(commitTextField(id, NAME_FIELD, '   ', update)).toEqual({ ok: false, error: 'Name must not be empty' })
    expect(element(id).name).toBe('Hero')
  })

  it('edits the text of a text element and a button, and refuses it on a rectangle', () => {
    const text = unwrap(session.commands.addElement('text'))
    const button = unwrap(session.commands.addElement('button'))
    const rectangle = unwrap(session.commands.addElement('rectangle'))
    unwrap(commitTextField(text, contentField('text'), 'Hello', update))
    unwrap(commitTextField(button, contentField('button'), 'Buy now', update))
    expect([element(text).text, element(button).text]).toEqual(['Hello', 'Buy now'])
    expect(commitTextField(rectangle, contentField('text'), 'x', update).ok).toBe(false)
  })

  it('refuses text over the limit', () => {
    const id = unwrap(session.commands.addElement('text'))
    expect(commitTextField(id, contentField('text'), 'x'.repeat(501), update)).toEqual({
      ok: false,
      error: 'Text must be at most 500 characters',
    })
  })

  it('applies colours (trimming spaces around a pasted value) and refuses bad ones', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    unwrap(commitColorField(id, BACKGROUND_FIELD, '  #123456 ', update))
    expect(element(id).style.backgroundColor).toBe('#123456')
    unwrap(commitColorField(id, BACKGROUND_FIELD, 'transparent', update))
    expect(element(id).style.backgroundColor).toBe('transparent')
    for (const bad of ['', '#12', '#12345g', 'red', '#1234567', 'rgb(0,0,0)']) {
      expect(commitColorField(id, BACKGROUND_FIELD, bad, update), bad).toEqual({
        ok: false,
        error: 'Color must look like #rrggbb or "transparent"',
      })
    }
    expect(element(id).style.backgroundColor).toBe('transparent')
  })

  it('changes the text colour without touching the background', () => {
    const id = unwrap(session.commands.addElement('button'))
    const background = element(id).style.backgroundColor
    unwrap(commitColorField(id, TEXT_COLOR_FIELD, '#abcdef', update))
    expect(element(id).style).toMatchObject({ color: '#abcdef', backgroundColor: background })
  })

  it('offers only font weights the domain accepts: steps of 100 from 100 to 900', () => {
    const id = unwrap(session.commands.addElement('text'))
    expect(FONT_WEIGHT_OPTIONS.map((option) => option.value)).toEqual([100, 200, 300, 400, 500, 600, 700, 800, 900])
    for (const { value } of FONT_WEIGHT_OPTIONS) {
      unwrap(commitStyleValue(id, 'fontWeight', value, update))
      expect(element(id).style.fontWeight).toBe(value)
    }
  })

  it('reports an unknown element instead of throwing', () => {
    expect(commitTextField('missing', NAME_FIELD, 'x', update).ok).toBe(false)
    expect(commitColorField('missing', BACKGROUND_FIELD, '#000000', update).ok).toBe(false)
  })
})
