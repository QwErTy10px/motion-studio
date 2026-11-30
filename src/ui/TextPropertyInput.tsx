/**
 * One editable piece of text in the properties panel: the element's name, or a text/button label.
 *
 * It works like `PropertyInput` (see that file for the draft-versus-stored idea): while you type, the
 * text is held as a draft and is never rewritten under your cursor; every keystroke is validated by
 * the domain through the `updateElement` command, and a valid value is applied at once, so the canvas
 * and the layers list follow as you type. An invalid value (an empty name, or text over the limit) is
 * not applied; the field is marked and the domain's message is shown.
 *
 * The whole focus-to-blur session is ONE undo step (`useEditSession`). Escape restores the value from
 * before the edit. Ctrl+Z inside the field is the browser's own text undo, not the project's.
 */
import { useId, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent } from 'react'
import { updateElement } from '../state/editorCommands'
import { commitTextField, type TextField } from './propertyFields'
import { useEditSession } from './useEditSession'

interface Props {
  elementId: string
  field: TextField
  /** The value currently stored in the project. */
  storedValue: string
}

export function TextPropertyInput({ elementId, field, storedValue }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const inputId = useId()
  const errorId = `${inputId}-error`
  const session = useEditSession(`Edit ${field.label}`)

  const revert = () => {
    setDraft(null)
    setError(null)
  }

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const text = event.target.value
    setDraft(text)
    const result = commitTextField(elementId, field, text, updateElement)
    setError(result.ok ? null : result.error)
  }

  const handleFocus = (event: FocusEvent<HTMLInputElement>) => {
    event.currentTarget.select()
    session.begin()
  }

  const handleBlur = () => {
    session.end()
    revert()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') event.currentTarget.blur()
    if (event.key === 'Escape') {
      session.cancel()
      revert()
      event.currentTarget.blur()
    }
  }

  return (
    <div className="min-w-0">
      <label htmlFor={inputId} className="mb-1 block text-[11px] font-medium text-muted">
        {field.label}
      </label>
      <input
        id={inputId}
        type="text"
        autoComplete="off"
        spellCheck={false}
        data-testid={`prop-${field.key}`}
        value={draft ?? storedValue}
        aria-invalid={error !== null}
        aria-describedby={error ? errorId : undefined}
        onChange={handleChange}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        className={`h-8 w-full truncate rounded-md border bg-raised px-2 text-[12px] text-ink transition-colors focus:bg-app ${
          error
            ? 'border-danger focus:border-danger focus-visible:outline-danger'
            : 'border-line hover:border-faint focus:border-accent'
        }`}
      />
      {error ? (
        <p id={errorId} role="alert" data-testid={`prop-${field.key}-error`} className="mt-1 text-[11px] leading-snug text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}
