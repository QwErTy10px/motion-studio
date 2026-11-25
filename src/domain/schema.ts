/**
 * Zod schemas: the runtime rules for what a valid project looks like.
 *
 * TypeScript types disappear when the app runs, so they cannot stop a user
 * typing "abc" into a number field, or an AI sending width: -50. These
 * schemas check real values at runtime.
 */
import { z } from 'zod'
import type { CanvasElement, ElementStyle, MotionProject } from './types'

/** Allowed ranges. One place to change them. */
export const LIMITS = {
  position: { min: -10_000, max: 10_000 },
  size: { min: 1, max: 10_000 },
  rotation: { min: -3_600, max: 3_600 },
  opacity: { min: 0, max: 1 },
  fontSize: { min: 1, max: 1_000 },
  fontWeight: { min: 100, max: 900 },
  borderRadius: { min: 0, max: 10_000 },
} as const

/**
 * A number with a readable error message. Zod already rejects NaN and
 * Infinity for `z.number()`, so those never get through.
 */
function numberInRange(label: string, range: { min: number; max: number }) {
  return z
    .number(`${label} must be a number`)
    .min(range.min, `${label} must be at least ${range.min}`)
    .max(range.max, `${label} must be at most ${range.max}`)
}

const xSchema = numberInRange('X', LIMITS.position)
const ySchema = numberInRange('Y', LIMITS.position)
const widthSchema = numberInRange('Width', LIMITS.size)
const heightSchema = numberInRange('Height', LIMITS.size)
const rotationSchema = numberInRange('Rotation', LIMITS.rotation)
const opacitySchema = numberInRange('Opacity', LIMITS.opacity)

const colorSchema = z
  .string()
  .regex(/^(#[0-9a-fA-F]{6}|transparent)$/, 'Color must look like #rrggbb or "transparent"')

const elementTypeSchema = z.enum(['text', 'rectangle', 'circle', 'button'])

export const elementStyleSchema = z.strictObject({
  backgroundColor: colorSchema,
  color: colorSchema,
  borderRadius: numberInRange('Border radius', LIMITS.borderRadius),
  fontSize: numberInRange('Font size', LIMITS.fontSize),
  fontWeight: numberInRange('Font weight', LIMITS.fontWeight),
}) satisfies z.ZodType<ElementStyle>

export const canvasElementSchema = z.strictObject({
  id: z.string().min(1),
  type: elementTypeSchema,
  name: z.string().min(1),
  x: xSchema,
  y: ySchema,
  width: widthSchema,
  height: heightSchema,
  rotation: rotationSchema,
  opacity: opacitySchema,
  text: z.string().optional(),
  style: elementStyleSchema,
}) satisfies z.ZodType<CanvasElement>

export const motionProjectSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  name: z.string().min(1),
  canvas: z.strictObject({
    width: widthSchema,
    height: heightSchema,
    backgroundColor: colorSchema,
  }),
  elements: z.array(canvasElementSchema),
}) satisfies z.ZodType<MotionProject>

/**
 * The properties the editor is allowed to change on an existing element.
 *
 * - Every key is optional, so a patch can change just one value.
 * - `strictObject` REJECTS unknown keys, so `id` and `type` can never be
 *   changed through a patch (they are simply not listed here).
 * - To make more properties editable later (name, text, style…), add them here.
 */
export const elementPatchSchema = z
  .strictObject({
    x: xSchema,
    y: ySchema,
    width: widthSchema,
    height: heightSchema,
    rotation: rotationSchema,
    opacity: opacitySchema,
  })
  .partial()

export type ElementPatch = z.infer<typeof elementPatchSchema>

/** Turns a Zod error into one short sentence for the UI. */
export function firstErrorMessage(error: z.ZodError): string {
  const issue = error.issues[0]
  return issue ? issue.message : 'Invalid value'
}
