import { describe, expect, it } from 'vitest'
import { isDeleteShortcut, isTypingTarget, type KeyEventLike } from './shortcuts'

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
