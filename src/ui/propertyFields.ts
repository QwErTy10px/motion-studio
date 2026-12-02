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
import { elementHasText } from '../domain/projectValidation'
import { fail, type Result } from '../domain/result'
import type { CanvasElement, ElementStyle, ElementType } from '../domain/types'

type ElementNumberKey = 'x' | 'y' | 'width' | 'height' | 'rotation' | 'opacity' | 'scale'
type StyleNumberKey = 'borderRadius' | 'fontSize'

export interface PropertyField {
  key: ElementNumberKey | StyleNumberKey
  /** `'style'` for values stored in `element.style` (sent as `{ style: { key: value } }`). Default: the element itself. */
  scope?: 'style'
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
  // A multiplier, shown as it is stored: 1 is the original size. Three decimals, so 1.005 does not show as 1.01.
  { key: 'scale', label: 'Scale', unit: '×', toDisplay: (v) => formatNumber(v, 3), toStored: (v) => v },
]

/** Number fields stored in the element's style. They sit in the Appearance and Typography sections. */
export const BORDER_RADIUS_FIELD: PropertyField = {
  key: 'borderRadius',
  scope: 'style',
  label: 'Border radius',
  unit: 'px',
  toDisplay: (v) => formatNumber(v),
  toStored: (v) => v,
}
export const FONT_SIZE_FIELD: PropertyField = {
  key: 'fontSize',
  scope: 'style',
  label: 'Font size',
  unit: 'px',
  toDisplay: (v) => formatNumber(v),
  toStored: (v) => v,
}

/** The number a field shows for this element. */
export function readNumberField(element: CanvasElement, field: PropertyField): number {
  return field.scope === 'style' ? element.style[field.key as StyleNumberKey] : element[field.key as ElementNumberKey]
}

// ───────────────────────── text, colour and choice fields ─────────────────────────

export interface TextField {
  key: 'name' | 'text'
  label: string
}

export const NAME_FIELD: TextField = { key: 'name', label: 'Name' }

/** A text element shows "Text"; a button calls the same value its "Label". */
export function contentField(type: ElementType): TextField {
  return { key: 'text', label: type === 'button' ? 'Label' : 'Text' }
}

export interface ColorField {
  key: 'backgroundColor' | 'color'
  label: string
  /** Offer a "No fill" switch (the colour `transparent`). */
  allowNone: boolean
}

export const BACKGROUND_FIELD: ColorField = { key: 'backgroundColor', label: 'Background', allowNone: true }
export const TEXT_COLOR_FIELD: ColorField = { key: 'color', label: 'Text colour', allowNone: false }

/**
 * The weights offered in the font-weight list. The domain accepts every multiple of 100 from 100
 * to 900 (`LIMITS.fontWeight`); a list can only offer fixed choices, so this one names them. A unit
 * test checks the domain accepts every entry, so the two cannot drift apart unnoticed.
 */
export const FONT_WEIGHT_OPTIONS: readonly { value: number; label: string }[] = [
  { value: 100, label: 'Thin (100)' },
  { value: 200, label: 'Extra light (200)' },
  { value: 300, label: 'Light (300)' },
  { value: 400, label: 'Regular (400)' },
  { value: 500, label: 'Medium (500)' },
  { value: 600, label: 'Semibold (600)' },
  { value: 700, label: 'Bold (700)' },
  { value: 800, label: 'Extra bold (800)' },
  { value: 900, label: 'Black (900)' },
]

type Update = (id: string, patch: unknown) => Result<void>

/** Sends a name or text value to the domain. The domain trims names and checks every limit. */
export function commitTextField(elementId: string, field: TextField, text: string, update: Update): Result<void> {
  return update(elementId, { [field.key]: text })
}

/**
 * Sends a colour to the domain. Surrounding spaces are removed here (a paste often brings them);
 * whether what is left is a valid colour is the domain's decision.
 */
export function commitColorField(elementId: string, field: ColorField, text: string, update: Update): Result<void> {
  return update(elementId, { style: { [field.key]: text.trim() } })
}

/** Sends one style value (for example the font weight) to the domain. */
export function commitStyleValue<K extends keyof ElementStyle>(
  elementId: string,
  key: K,
  value: ElementStyle[K],
  update: Update,
): Result<void> {
  return update(elementId, { style: { [key]: value } })
}

/**
 * Which groups of controls an element type has. Only relevant properties are shown:
 *   - every element has a name, a position and size, opacity and a background;
 *   - text and button elements also have content and typography;
 *   - a circle has no corner radius, because it is always drawn fully round.
 */
export function visibleGroups(type: ElementType) {
  const hasText = elementHasText(type)
  return { content: hasText, typography: hasText, cornerRadius: type !== 'circle' }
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

  const value = field.toStored(parsed.value)
  const result = update(elementId, field.scope === 'style' ? { style: { [field.key]: value } } : { [field.key]: value })
  if (!result.ok && field.rejectionMessage) return fail(field.rejectionMessage)
  return result
}
