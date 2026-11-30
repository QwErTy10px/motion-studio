/**
 * A choice from a fixed list in the properties panel (the font weight).
 *
 * Choosing applies at once. The whole time the list has focus is ONE undo step, so stepping through
 * the options with the arrow keys is one step, not one per option. Escape restores the choice from
 * before. The value goes through the same `updateElement` command, so the domain still has the final say.
 */
import { useId, useState, type ChangeEvent, type KeyboardEvent } from 'react'
import { updateElement } from '../state/editorCommands'
import { commitStyleValue } from './propertyFields'
import { useEditSession } from './useEditSession'

interface Props {
  elementId: string
  label: string
  testId: string
  /** The value currently stored in the project. */
  storedValue: number
  options: readonly { value: number; label: string }[]
}

export function SelectPropertyInput({ elementId, label, testId, storedValue, options }: Props) {
  const [error, setError] = useState<string | null>(null)
  const id = useId()
  const session = useEditSession(`Edit ${label}`)

  const handleChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const result = commitStyleValue(elementId, 'fontWeight', Number(event.target.value), updateElement)
    setError(result.ok ? null : result.error)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLSelectElement>) => {
    if (event.key === 'Escape') {
      session.cancel()
      setError(null)
      event.currentTarget.blur()
    }
  }

  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-[11px] font-medium text-muted">
        {label}
      </label>
      <select
        id={id}
        data-testid={testId}
        value={storedValue}
        aria-invalid={error !== null}
        onFocus={() => session.begin()}
        onBlur={() => {
          session.end()
          setError(null)
        }}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        className="h-8 w-full rounded-md border border-line bg-raised px-1.5 text-[12px] text-ink transition-colors hover:border-faint focus:border-accent"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error ? (
        <p role="alert" data-testid={`${testId}-error`} className="mt-1 text-[11px] leading-snug text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}
