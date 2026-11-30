/**
 * One "editing session" of a control, as ONE undo step.
 *
 * Every editable control in the properties panel works the same way: focusing it starts a history
 * transaction, every valid change is applied to the canvas immediately (so you see it as you type or
 * drag a colour), and leaving the control ends the transaction, which records a single undo step if
 * the value really changed. Escape cancels it instead, putting back the value from before the edit.
 *
 * Keeping this in one hook means the number fields, the text fields, the colour controls and the
 * font-weight list cannot behave differently from each other.
 *
 * Safety: if the control disappears while editing (the selection changed), the cleanup ends the
 * transaction, so none is ever left open.
 */
import { useEffect, useRef } from 'react'
import { beginTransaction, cancelTransaction, endTransaction } from '../state/editorCommands'

export function useEditSession(label: string) {
  const active = useRef(false)

  const begin = () => {
    if (active.current) return
    active.current = true
    beginTransaction(label)
  }
  const end = () => {
    if (!active.current) return
    active.current = false
    endTransaction()
  }
  const cancel = () => {
    if (!active.current) return
    active.current = false
    cancelTransaction()
  }

  // The control went away mid-edit. (Browsers do not always send a blur when an element is removed.)
  useEffect(() => end, [])

  return { begin, end, cancel }
}
