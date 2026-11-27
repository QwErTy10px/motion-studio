import { describe, expect, it } from 'vitest'
import { shouldClearSelection, type WorkspacePress } from './pointer'

const press = (overrides: Partial<WorkspacePress> = {}): WorkspacePress => ({
  button: 0,
  x: 100,
  y: 100,
  contentWidth: 800,
  contentHeight: 600,
  ...overrides,
})

describe('shouldClearSelection', () => {
  it('clears on a left press on empty workspace', () => {
    expect(shouldClearSelection(press())).toBe(true)
  })

  it('clears at the very edge of the content area', () => {
    expect(shouldClearSelection(press({ x: 0, y: 0 }))).toBe(true)
    expect(shouldClearSelection(press({ x: 799, y: 599 }))).toBe(true)
  })

  it('does not clear on the vertical scrollbar', () => {
    expect(shouldClearSelection(press({ x: 805 }))).toBe(false)
    expect(shouldClearSelection(press({ x: 800 }))).toBe(false)
  })

  it('does not clear on the horizontal scrollbar', () => {
    expect(shouldClearSelection(press({ y: 605 }))).toBe(false)
    expect(shouldClearSelection(press({ y: 600 }))).toBe(false)
  })

  it('does not clear on right or middle button presses', () => {
    expect(shouldClearSelection(press({ button: 2 }))).toBe(false)
    expect(shouldClearSelection(press({ button: 1 }))).toBe(false)
  })
})
