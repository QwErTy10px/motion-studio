/**
 * Deletes the selected element when Delete or Backspace is pressed.
 *
 * The rules (not while typing, ignore Ctrl/Alt combos, etc.) are in `shortcuts.ts` and are
 * unit-tested. This hook only wires them to the window and calls the `deleteSelectedElement`
 * command, the same command the Delete button uses.
 */
import { useEffect } from 'react'
import { deleteSelectedElement } from '../state/editorCommands'
import { isDeleteShortcut } from './shortcuts'

export function useDeleteShortcut(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null
      if (!isDeleteShortcut({ ...keyFields(event), target })) return

      // With nothing selected the command reports "No element is selected". That is not an
      // error for a key press, so only take over the key when something was actually deleted
      // (Backspace then does nothing else, such as navigating back in old browsers).
      if (deleteSelectedElement().ok) event.preventDefault()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}

function keyFields(event: KeyboardEvent) {
  return {
    key: event.key,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    altKey: event.altKey,
    isComposing: event.isComposing,
    repeat: event.repeat,
  }
}
