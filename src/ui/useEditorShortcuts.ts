/**
 * Wires the editor keyboard shortcuts to the window: Delete/Backspace, Undo and Redo.
 *
 * The rules (not while typing, ignore Alt combos, IME, key repeat) are in `shortcuts.ts` and are
 * unit-tested. This hook only connects them to the same commands the buttons use, so a button and
 * its shortcut can never behave differently.
 */
import { useEffect } from 'react'
import { deleteSelectedElement, redo, undo } from '../state/editorCommands'
import { matchEditorShortcut } from './shortcuts'

export function useEditorShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null
      const shortcut = matchEditorShortcut({ ...keyFields(event), target })
      if (!shortcut) return

      // Only take over the key when the command did something. With nothing selected, or nothing to
      // undo, the key is left alone (Backspace then does nothing else, such as navigating back in
      // old browsers, and a refused undo during a drag does not get swallowed).
      const command = shortcut === 'delete' ? deleteSelectedElement : shortcut === 'undo' ? undo : redo
      if (command().ok) event.preventDefault()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}

function keyFields(event: KeyboardEvent) {
  return {
    key: event.key,
    ctrlKey: event.ctrlKey,
    shiftKey: event.shiftKey,
    metaKey: event.metaKey,
    altKey: event.altKey,
    isComposing: event.isComposing,
    repeat: event.repeat,
  }
}
