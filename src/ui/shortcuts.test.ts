import { describe, expect, it } from 'vitest'
import { isDeleteShortcut, isTypingTarget, matchEditorShortcut, type KeyEventLike } from './shortcuts'

const press = (overrides: Partial<KeyEventLike> = {}): KeyEventLike => ({
  key: 'Delete',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  isComposing: false,
  repeat: false,
  target: { tagName: 'DIV' },
  ...overrides,
})

describe('isTypingTarget', () => {
  it.each(['INPUT', 'TEXTAREA', 'SELECT', 'input', 'textarea'])('treats <%s> as typing', (tagName) => {
    expect(isTypingTarget({ tagName })).toBe(true)
  })

  it('treats contenteditable as typing', () => {
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true)
  })

  it.each(['DIV', 'BUTTON', 'BODY', 'MAIN'])('does not treat <%s> as typing', (tagName) => {
    expect(isTypingTarget({ tagName })).toBe(false)
  })

  it('handles no target', () => {
    expect(isTypingTarget(null)).toBe(false)
    expect(isTypingTarget({})).toBe(false)
  })
})

describe('isDeleteShortcut', () => {
  it('accepts Delete and Backspace outside inputs', () => {
    expect(isDeleteShortcut(press({ key: 'Delete' }))).toBe(true)
    expect(isDeleteShortcut(press({ key: 'Backspace' }))).toBe(true)
  })

  it('accepts them when a button or the canvas has focus', () => {
    expect(isDeleteShortcut(press({ target: { tagName: 'BUTTON' } }))).toBe(true)
    expect(isDeleteShortcut(press({ target: { tagName: 'BODY' } }))).toBe(true)
  })

  it('ignores them while typing in an input, textarea or select', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
      expect(isDeleteShortcut(press({ key: 'Backspace', target: { tagName } }))).toBe(false)
      expect(isDeleteShortcut(press({ key: 'Delete', target: { tagName } }))).toBe(false)
    }
  })

  it('ignores them in contenteditable regions', () => {
    expect(isDeleteShortcut(press({ target: { tagName: 'DIV', isContentEditable: true } }))).toBe(false)
  })

  it('ignores other keys', () => {
    for (const key of ['a', 'Enter', 'Escape', 'ArrowLeft', ' ']) {
      expect(isDeleteShortcut(press({ key }))).toBe(false)
    }
  })

  it('ignores browser/OS combinations', () => {
    expect(isDeleteShortcut(press({ ctrlKey: true }))).toBe(false)
    expect(isDeleteShortcut(press({ metaKey: true }))).toBe(false)
    expect(isDeleteShortcut(press({ altKey: true }))).toBe(false)
  })

  it('ignores IME composition and key repeat', () => {
    expect(isDeleteShortcut(press({ isComposing: true }))).toBe(false)
    expect(isDeleteShortcut(press({ repeat: true }))).toBe(false)
  })
})

describe('matchEditorShortcut', () => {
  it('still recognises delete', () => {
    expect(matchEditorShortcut(press({ key: 'Delete' }))).toBe('delete')
    expect(matchEditorShortcut(press({ key: 'Backspace' }))).toBe('delete')
  })

  it.each([
    ['Ctrl+Z', { key: 'z', ctrlKey: true }, 'undo'],
    ['Ctrl+Z with caps lock', { key: 'Z', ctrlKey: true }, 'undo'],
    ['Cmd+Z (macOS)', { key: 'z', metaKey: true }, 'undo'],
    ['Ctrl+Shift+Z', { key: 'Z', ctrlKey: true, shiftKey: true }, 'redo'],
    ['Ctrl+Shift+Z, lower case', { key: 'z', ctrlKey: true, shiftKey: true }, 'redo'],
    ['Cmd+Shift+Z (macOS)', { key: 'z', metaKey: true, shiftKey: true }, 'redo'],
    ['Ctrl+Y', { key: 'y', ctrlKey: true }, 'redo'],
    ['Ctrl+Y, upper case', { key: 'Y', ctrlKey: true }, 'redo'],
  ] as const)('%s is %s', (_name, overrides, expected) => {
    expect(matchEditorShortcut(press(overrides))).toBe(expected)
  })

  it.each([
    ['plain z', { key: 'z' }],
    ['plain y', { key: 'y' }],
    ['Shift+Y with Ctrl', { key: 'Y', ctrlKey: true, shiftKey: true }],
    ['Ctrl+Alt+Z (AltGr on some keyboards)', { key: 'z', ctrlKey: true, altKey: true }],
    ['another Ctrl key', { key: 'a', ctrlKey: true }],
    ['key repeat', { key: 'z', ctrlKey: true, repeat: true }],
    ['IME composition', { key: 'z', ctrlKey: true, isComposing: true }],
  ] as const)('ignores %s', (_name, overrides) => {
    expect(matchEditorShortcut(press(overrides))).toBeNull()
  })

  it('never takes undo or redo from a text field, so native text undo keeps working', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
      expect(matchEditorShortcut(press({ key: 'z', ctrlKey: true, target: { tagName } }))).toBeNull()
      expect(matchEditorShortcut(press({ key: 'y', ctrlKey: true, target: { tagName } }))).toBeNull()
      expect(matchEditorShortcut(press({ key: 'Z', ctrlKey: true, shiftKey: true, target: { tagName } }))).toBeNull()
    }
    expect(matchEditorShortcut(press({ key: 'z', ctrlKey: true, target: { tagName: 'DIV', isContentEditable: true } }))).toBeNull()
  })

  it('works from buttons and the canvas', () => {
    expect(matchEditorShortcut(press({ key: 'z', ctrlKey: true, target: { tagName: 'BUTTON' } }))).toBe('undo')
    expect(matchEditorShortcut(press({ key: 'z', ctrlKey: true, target: null }))).toBe('undo')
  })
})
