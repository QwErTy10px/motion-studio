/**
 * A colour in the properties panel: a colour swatch (the browser's picker), a hex text field, and,
 * for the background, a "No fill" switch (the colour `transparent`).
 *
 * The two ways to enter a colour share one value, the one in the project. The hex field behaves like
 * the other text fields: you type, a valid colour (#rrggbb) is applied at once, an invalid one is not
 * applied and the domain's message is shown. The swatch opens the browser's picker.
 *
 * UNDO. Dragging around the picker produces many colour changes. They are grouped: the first change
 * starts a transaction, and it ends when the picker is closed (the native `change` event) or the
 * control loses focus, so one picking session is ONE undo step. The hex field uses the usual
 * focus-to-blur session. Escape restores the colour from before the edit.
 */
import { useEffect, useId, useRef, useState, type ChangeEvent, type FocusEvent, type FormEvent, type KeyboardEvent } from 'react'
import { updateElement } from '../state/editorCommands'
import { commitColorField, type ColorField } from './propertyFields'
import { useEditSession } from './useEditSession'

interface Props {
  elementId: string
  field: ColorField
  /** The colour currently stored in the project: `#rrggbb` or `transparent`. */
  storedValue: string
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i
/** What "No fill" switches back to when the element has not had a colour in this session. */
const FALLBACK_COLOR = '#7c83ff'

export function ColorPropertyInput({ elementId, field, storedValue }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const id = useId()
  const errorId = `${id}-error`
  const hexSession = useEditSession(`Edit ${field.label}`)
  const pickerSession = useEditSession(`Edit ${field.label}`)
  const picker = useRef<HTMLInputElement>(null)

  // When "No fill" is switched on, remember the colour it replaced, so switching it off brings it back.
  const [restoreColor, setRestoreColor] = useState<string | null>(null)

  const isNone = storedValue === 'transparent'
  // <input type="color"> only understands lowercase #rrggbb, so while there is no fill it shows the remembered colour.
  const pickerValue = HEX_COLOR.test(storedValue) ? storedValue.toLowerCase() : (restoreColor ?? FALLBACK_COLOR)

  const revert = () => {
    setDraft(null)
    setError(null)
  }

  const apply = (text: string) => {
    const result = commitColorField(elementId, field, text, updateElement)
    setError(result.ok ? null : result.error)
  }

  // The browser sends a native `change` when the picker is closed with a choice. That ends the step.
  useEffect(() => {
    const node = picker.current
    if (!node) return
    const onNativeChange = () => pickerSession.end()
    node.addEventListener('change', onNativeChange)
    return () => node.removeEventListener('change', onNativeChange)
  })

  const handlePickerInput = (event: FormEvent<HTMLInputElement>) => {
    pickerSession.begin()
    setDraft(null)
    apply(event.currentTarget.value)
  }

  const handleHexChange = (event: ChangeEvent<HTMLInputElement>) => {
    setDraft(event.target.value)
    apply(event.target.value)
  }

  const handleHexKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') event.currentTarget.blur()
    if (event.key === 'Escape') {
      hexSession.cancel()
      revert()
      event.currentTarget.blur()
    }
  }

  const handlePickerKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      pickerSession.cancel()
      revert()
      event.currentTarget.blur()
    }
  }

  // "No fill" is a single click, so it is one step by itself.
  const toggleNone = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.checked) {
      if (HEX_COLOR.test(storedValue)) setRestoreColor(storedValue.toLowerCase())
      apply('transparent')
    } else {
      apply(restoreColor ?? FALLBACK_COLOR)
    }
  }

  const invalid = error !== null

  return (
    <div className="min-w-0">
      <label htmlFor={`${id}-hex`} className="mb-1 block text-[11px] font-medium text-muted">
        {field.label}
      </label>
      <div className="flex items-center gap-2">
        <input
          ref={picker}
          type="color"
          data-testid={`prop-${field.key}-swatch`}
          aria-label={`${field.label} picker`}
          value={pickerValue}
          disabled={isNone}
          onInput={handlePickerInput}
          // React wants a change handler on a controlled input; the real work is in onInput above.
          onChange={() => undefined}
          onBlur={() => pickerSession.end()}
          onKeyDown={handlePickerKeyDown}
          className="h-8 w-9 shrink-0 cursor-pointer rounded-md border border-line bg-raised p-0.5 disabled:cursor-not-allowed disabled:opacity-40"
        />
        <input
          id={`${id}-hex`}
          type="text"
          autoComplete="off"
          spellCheck={false}
          data-testid={`prop-${field.key}`}
          value={draft ?? storedValue}
          aria-invalid={invalid}
          aria-describedby={invalid ? errorId : undefined}
          onChange={handleHexChange}
          onFocus={(event: FocusEvent<HTMLInputElement>) => {
            event.currentTarget.select()
            hexSession.begin()
          }}
          onBlur={() => {
            hexSession.end()
            revert()
          }}
          onKeyDown={handleHexKeyDown}
          className={`h-8 min-w-0 flex-1 rounded-md border bg-raised px-2 text-[12px] tabular-nums text-ink transition-colors focus:bg-app ${
            invalid
              ? 'border-danger focus:border-danger focus-visible:outline-danger'
              : 'border-line hover:border-faint focus:border-accent'
          }`}
        />
      </div>
      {field.allowNone ? (
        <label className="mt-1.5 flex items-center gap-2 text-[11px] text-muted">
          <input
            type="checkbox"
            data-testid={`prop-${field.key}-none`}
            checked={isNone}
            onChange={toggleNone}
            className="size-3.5 accent-accent"
          />
          No fill
        </label>
      ) : null}
      {invalid ? (
        <p id={errorId} role="alert" data-testid={`prop-${field.key}-error`} className="mt-1 text-[11px] leading-snug text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}
