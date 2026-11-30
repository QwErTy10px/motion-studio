/**
 * Decides which editor shortcut (delete, undo, redo) a key press is, if any.
 *
 * Kept as pure functions over plain objects (no DOM events) so the rules are unit-tested.
 * The one rule that matters most: never act while the user is typing, otherwise
 * Backspace in a number field would destroy the element, and Ctrl+Z in a field would
 * undo the project instead of the text.
 */

/** The parts of a DOM element we look at. A real HTMLElement satisfies this. */
export interface TargetLike {
  tagName?: string
  isContentEditable?: boolean
}

const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

/** True when keystrokes on this target are text input (or editing a value), not editor shortcuts. */
export function isTypingTarget(target: TargetLike | null): boolean {
  if (!target) return false
  if (target.isContentEditable) return true
  return target.tagName !== undefined && TYPING_TAGS.has(target.tagName.toUpperCase())
}

/** The parts of a KeyboardEvent we look at. */
export interface KeyEventLike {
  key: string
  ctrlKey: boolean
  /** Optional so the delete tests, which never need it, stay as they are. */
  shiftKey?: boolean
  metaKey: boolean
  altKey: boolean
  isComposing: boolean
  repeat: boolean
  target: TargetLike | null
}

/**
 * True for a plain Delete or Backspace press that is not part of typing.
 * Ctrl/Cmd/Alt combinations are left alone (they belong to the browser or OS), as are
 * IME composition and key auto-repeat.
 */
export function isDeleteShortcut(event: KeyEventLike): boolean {
  if (event.key !== 'Delete' && event.key !== 'Backspace') return false
  if (event.ctrlKey || event.metaKey || event.altKey) return false
  if (event.isComposing || event.repeat) return false
  return !isTypingTarget(event.target)
}

export type EditorShortcut = 'delete' | 'undo' | 'redo'

/**
 * Which editor shortcut, if any, a key press is.
 *
 *   Delete / Backspace                 delete the selected element
 *   Ctrl+Z  or  Cmd+Z                  undo
 *   Ctrl+Shift+Z, Cmd+Shift+Z, Ctrl+Y  redo
 *
 * Every one of them is ignored while the user is typing in a field, so the browser's own text
 * undo (Ctrl+Z inside an input) keeps working, and while IME composition or key auto-repeat is
 * happening. Alt combinations are never ours. Ctrl and Cmd are treated alike, so the same rule
 * serves Windows, Linux and macOS.
 */
export function matchEditorShortcut(event: KeyEventLike): EditorShortcut | null {
  if (isDeleteShortcut(event)) return 'delete'

  const modifier = event.ctrlKey || event.metaKey
  if (!modifier || event.altKey || event.isComposing || event.repeat || isTypingTarget(event.target)) return null

  const key = event.key.toLowerCase()
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo'
  if (key === 'y' && !event.shiftKey) return 'redo'
  return null
}
