/**
 * One editable number in the properties panel.
 *
 * TWO kinds of state, kept apart on purpose:
 *   - AUTHORITATIVE: the element's real value, in the project store (`storedValue` prop).
 *   - TEMPORARY: what the user has typed so far (`draft`) and the current error. This lives in
 *     the component because it is only meaningful while the user is typing. It is never saved.
 *
 * While the field is not being edited (`draft === null`) it shows the store's value, so a drag on
 * the canvas updates the number live. While typing, it shows the draft, so the text the user
 * types is never rewritten under their cursor.
 *
 * Each keystroke is validated by `commitFieldText` (which asks the domain). A valid number is
 * applied immediately, so the canvas follows as you type. An invalid one is NOT applied; the field
 * is marked and the message explains why. Leaving the field (blur) throws the draft away and shows
 * the stored value. Pressing Escape does the same AND undoes what this editing session applied, so
 * the value from before the edit comes back (see UNDO below).
 */
import { useEffect, useId, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent } from 'react'
import { beginTransaction, cancelTransaction, endTransaction, updateElement } from '../state/editorCommands'
import { commitFieldText, type PropertyField } from './propertyFields'

interface Props {
  elementId: string
  field: PropertyField
  /** The value currently stored in the project. */
  storedValue: number
}

export function PropertyInput({ elementId, field, storedValue }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const inputId = useId()
  const errorId = `${inputId}-error`

  // UNDO. One focus-to-blur editing session is ONE undo step, however many keystrokes it holds:
  // focusing opens a transaction, leaving or Enter closes it (recording one step if the value
  // changed), and Escape cancels it, which puts back the value from before editing began.
  const editing = useRef(false)
  const finishEditing = () => {
    if (!editing.current) return
    editing.current = false
    endTransaction()
  }
  // If the field disappears while focused (the selection changed), browsers may not send a blur.
  useEffect(() => finishEditing, [])

  const handleFocus = (event: FocusEvent<HTMLInputElement>) => {
    event.currentTarget.select()
    beginTransaction(`Edit ${field.label}`)
    editing.current = true
  }

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const text = event.target.value
    setDraft(text)
    const result = commitFieldText(elementId, field, text, updateElement)
    setError(result.ok ? null : result.error)
  }

  const revert = () => {
    setDraft(null)
    setError(null)
  }

  const handleBlur = () => {
    finishEditing()
    revert()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') event.currentTarget.blur()
    if (event.key === 'Escape') {
      // Cancel first, so the blur that follows finds nothing left to finish.
      if (editing.current) {
        editing.current = false
        cancelTransaction()
      }
      revert()
      event.currentTarget.blur()
    }
  }

  return (
    <div className="min-w-0">
      <label htmlFor={inputId} className="mb-1 block text-[11px] font-medium text-muted">
        {field.label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          data-testid={`prop-${field.key}`}
          value={draft ?? field.toDisplay(storedValue)}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : undefined}
          onChange={handleChange}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          onFocus={handleFocus}
          className={`h-8 w-full rounded-md border bg-raised pl-2 pr-7 text-[12px] tabular-nums text-ink transition-colors focus:bg-app ${
            error
              ? 'border-danger focus:border-danger focus-visible:outline-danger'
              : 'border-line hover:border-faint focus:border-accent'
          }`}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11px] text-faint"
        >
          {field.unit}
        </span>
      </div>
      {error ? (
        <p id={errorId} role="alert" data-testid={`prop-${field.key}-error`} className="mt-1 text-[11px] leading-snug text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}
