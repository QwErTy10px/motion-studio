/**
 * Decides whether a key press should delete the selected element.
 *
 * Kept as pure functions over plain objects (no DOM events) so the rules are unit-tested.
 * The one rule that matters most: never delete while the user is typing, otherwise
 * Backspace in a number field would destroy the element.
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
