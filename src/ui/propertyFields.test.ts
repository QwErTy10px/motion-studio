import { beforeEach, describe, expect, it } from 'vitest'
import { findElement } from '../domain/projectOperations'
import { createEditorSession, type EditorSession } from '../state/session'
import { unwrap } from '../testing/unwrap'
import { commitFieldText, parseNumberText, PROPERTY_FIELDS, type PropertyField } from './propertyFields'

/** Test helper: looks a field up by key. */
function getField(key: PropertyField['key']): PropertyField {
  const field = PROPERTY_FIELDS.find((candidate) => candidate.key === key)
  if (!field) throw new Error(`Unknown property field "${key}"`)
  return field
}

describe('parseNumberText', () => {
  it.each(['0', '12', '-3.5', '.5', '7.', '+4', '  42  ', '-0', '10000'])('accepts %j', (text) => {
    expect(parseNumberText(text, 'X').ok).toBe(true)
  })

  it.each(['', '   ', 'abc', '-', '.', '1e3', '0x10', '1,5', 'Infinity', 'NaN', '1 2', '--1', '12px'])(
    'rejects %j with a clear message',
    (text) => {
      const result = parseNumberText(text, 'Width')
      expect(result).toEqual({ ok: false, error: 'Width must be a number' })
    },
  )

  it('returns the numeric value', () => {
    expect(parseNumberText('-3.5', 'X')).toEqual({ ok: true, value: -3.5 })
  })

  it('rejects digit strings so long they overflow to Infinity', () => {
    expect(parseNumberText('9'.repeat(400), 'X').ok).toBe(false)
  })
})

describe('field conversions', () => {
  it('shows plain numbers without trailing zeros', () => {
    const x = getField('x')
    expect(x.toDisplay(380)).toBe('380')
    expect(x.toDisplay(12.5)).toBe('12.5')
    expect(x.toDisplay(12.3456)).toBe('12.35')
  })

  it('shows opacity as a percentage and stores it as 0–1', () => {
    const opacity = getField('opacity')
    expect(opacity.toDisplay(1)).toBe('100')
    expect(opacity.toDisplay(0.5)).toBe('50')
    expect(opacity.toStored(100)).toBe(1)
    expect(opacity.toStored(25)).toBe(0.25)
  })

  it('removes floating point noise when converting opacity', () => {
    expect(getField('opacity').toStored(33.3)).toBe(0.333)
    expect(getField('opacity').toStored(70)).toBe(0.7)
  })

  it('round-trips opacity through its display form', () => {
    const opacity = getField('opacity')
    expect(opacity.toStored(Number(opacity.toDisplay(0.37)))).toBe(0.37)
  })

  it('has exactly the six fields the panel needs, with unique keys', () => {
    expect(PROPERTY_FIELDS.map((f) => f.key)).toEqual(['x', 'y', 'width', 'height', 'rotation', 'opacity', 'scale'])
  })
})

// These use the REAL command, store and domain schema: the panel must be gated by the domain.
describe('commitFieldText against the real store', () => {
  // A fresh session per test: its own project store and commands, so no manual reset is needed.
  let session: EditorSession
  let id: string
  const updateElement = (elementId: string, patch: unknown) => session.commands.updateElement(elementId, patch)
  const element = () => {
    const found = findElement(session.stores.project.getState().project, id)
    if (!found) throw new Error('element missing')
    return found
  }

  beforeEach(() => {
    session = createEditorSession()
    id = unwrap(session.commands.addElement('rectangle'))
  })

  it('applies a valid value', () => {
    unwrap(commitFieldText(id, getField('x'), '123.5', updateElement))
    expect(element().x).toBe(123.5)
  })

  it('applies a negative position (elements may sit partly off-canvas)', () => {
    unwrap(commitFieldText(id, getField('y'), '-40', updateElement))
    expect(element().y).toBe(-40)
  })

  it('converts the opacity percentage before storing', () => {
    unwrap(commitFieldText(id, getField('opacity'), '40', updateElement))
    expect(element().opacity).toBe(0.4)
  })

  it('accepts rotation including negative and multi-turn values', () => {
    unwrap(commitFieldText(id, getField('rotation'), '-450', updateElement))
    expect(element().rotation).toBe(-450)
  })

  it.each([
    ['x', 'abc', 'X must be a number'],
    ['x', '', 'X must be a number'],
    ['y', '1e3', 'Y must be a number'],
    ['width', '0', 'Width must be at least 1'],
    ['width', '-5', 'Width must be at least 1'],
    ['height', '10001', 'Height must be at most 10000'],
    ['x', '10001', 'X must be at most 10000'],
    ['rotation', '99999', 'Rotation must be at most 3600'],
    ['opacity', '101', 'Opacity must be between 0 and 100%'],
    ['opacity', '-1', 'Opacity must be between 0 and 100%'],
  ] as const)('rejects %s = %j and leaves the element untouched', (key, text, message) => {
    const before = element()
    const result = commitFieldText(id, getField(key), text, updateElement)
    expect(result).toEqual({ ok: false, error: message })
    expect(element()).toBe(before) // same object: nothing was written
  })

  it('never sends an invalid number to the command when the text is not a number', () => {
    let calls = 0
    const spy = () => {
      calls++
      return { ok: true, value: undefined } as const
    }
    commitFieldText(id, getField('x'), 'abc', spy)
    expect(calls).toBe(0)
  })

  it('reports an unknown element instead of throwing', () => {
    const result = commitFieldText('missing', getField('x'), '5', updateElement)
    expect(result.ok).toBe(false)
  })
})
