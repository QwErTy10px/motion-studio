/**
 * Describes the editable fields of the properties panel and turns typed text into a
 * validated change.
 *
 * Division of work (this is the point of the file):
 *   1. TEXT → NUMBER is a UI concern: "abc" or "" is not a number, so it is rejected here,
 *      before anything else runs.
 *   2. DISPLAY UNIT → STORED UNIT is a UI concern: opacity is shown as 0–100 % but stored as 0–1.
 *   3. IS THIS NUMBER ALLOWED is NOT decided here. The number is handed to the
 *      `updateElement` command, which asks the domain's Zod schema. The limits therefore
 *      live in one place (`LIMITS` in src/domain/schema.ts) and the panel cannot disagree
 *      with the rest of the app. The domain's message is what the user sees.
 */
import { fail, type Result } from '../domain/result'

export type PropertyKey = 'x' | 'y' | 'width' | 'height' | 'rotation' | 'opacity'

export interface PropertyField {
  key: PropertyKey
  /** Label shown above the input and used in error messages. */
  label: string
  /** Unit shown at the end of the input. */
  unit: string
  /** Stored value → text shown in the input. */
  toDisplay: (stored: number) => string
  /** Number typed by the user → stored value. */
  toStored: (displayed: number) => number
  /**
   * Replaces the domain's message when the domain rejects the value. Needed only when the
   * unit shown to the user differs from the stored unit, because the domain's message
   * (e.g. "at most 1") would be about the stored unit, not what they typed.
   */
  rejectionMessage?: string
}

/** Up to 2 decimals, no trailing zeros: 380 → "380", 12.5 → "12.5". */
function formatNumber(value: number, decimals = 2): string {
  const factor = 10 ** decimals
  return String(Math.round(value * factor) / factor)
}

export const PROPERTY_FIELDS: readonly PropertyField[] = [
  { key: 'x', label: 'X', unit: 'px', toDisplay: (v) => formatNumber(v), toStored: (v) => v },
  { key: 'y', label: 'Y', unit: 'px', toDisplay: (v) => formatNumber(v), toStored: (v) => v },
  { key: 'width', label: 'Width', unit: 'px', toDisplay: (v) => formatNumber(v), toStored: (v) => v },
  { key: 'height', label: 'Height', unit: 'px', toDisplay: (v) => formatNumber(v), toStored: (v) => v },
  { key: 'rotation', label: 'Rotation', unit: '°', toDisplay: (v) => formatNumber(v), toStored: (v) => v },
  {
    key: 'opacity',
    label: 'Opacity',
    unit: '%',
    // Stored 0–1, shown 0–100. Rounding to 4 decimals removes float noise (33.3 / 100).
    toDisplay: (v) => formatNumber(v * 100, 1),
    toStored: (v) => Math.round((v / 100) * 10_000) / 10_000,
    rejectionMessage: 'Opacity must be between 0 and 100%',
  },
]

/** Looks a field up by key. */
export function getField(key: PropertyKey): PropertyField {
  const field = PROPERTY_FIELDS.find((candidate) => candidate.key === key)
  if (!field) throw new Error(`Unknown property field "${key}"`)
  return field
}

/** Accepts "12", "-3.5", ".5", "7." and "+4". Rejects "", "abc", "1e3", "0x10", "1,5", "Infinity". */
const NUMBER_TEXT = /^[+-]?(\d+\.?\d*|\.\d+)$/

export function parseNumberText(text: string, label: string): Result<number> {
  const trimmed = text.trim()
  if (!NUMBER_TEXT.test(trimmed)) return fail(`${label} must be a number`)
  const value = Number(trimmed)
  // Very long digit strings can overflow to Infinity. The domain rejects that too, but
  // catching it here keeps the message consistent.
  if (!Number.isFinite(value)) return fail(`${label} must be a number`)
  return { ok: true, value }
}

/**
 * Validates and applies one field's text.
 *
 * `update` is the `updateElement` command, passed in rather than imported so this file stays
 * a pure function that is easy to test with the real command or a fake.
 * The element is left unchanged whenever the result is a failure.
 */
export function commitFieldText(
  elementId: string,
  field: PropertyField,
  text: string,
  update: (id: string, patch: unknown) => Result<void>,
): Result<void> {
  const parsed = parseNumberText(text, field.label)
  if (!parsed.ok) return parsed

  const result = update(elementId, { [field.key]: field.toStored(parsed.value) })
  if (!result.ok && field.rejectionMessage) return fail(field.rejectionMessage)
  return result
}
