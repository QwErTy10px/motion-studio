/**
 * Zod schemas: the runtime rules for what a valid project looks like.
 *
 * TypeScript types disappear when the app runs, so they cannot stop a user
 * typing "abc" into a number field, or an AI sending width: -50. These
 * schemas check real values at runtime.
 */
import { z } from 'zod'
import { elementTextProblem, findDuplicateIds } from './projectValidation'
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
  /** Longest allowed layer or project name, in characters (after trimming). */
  name: { maxLength: 100 },
  /** Longest allowed element label, in characters. */
  text: { maxLength: 500 },
  /** Most elements one project may hold. Rendering cost grows with the count (ROADMAP TD-12), and an imported file must not be able to ask for millions. */
  elements: { maxCount: 1_000 },
} as const

/** CSS font weights come in steps of 100 (100, 200 … 900). */
const FONT_WEIGHT_STEP = 100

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

/**
 * A layer or project name. Surrounding spaces are removed (`.trim()` rewrites the value, it does not
 * reject it), so "  Hero " becomes "Hero". That matters for the name field in the properties panel,
 * where a space typed at the end of a half-finished name must not count as an error.
 * What is left must still be 1 to `LIMITS.name.maxLength` characters.
 */
function nameSchema(label: string) {
  return z
    .string(`${label} must be text`)
    .trim()
    .min(1, `${label} must not be empty`)
    .max(LIMITS.name.maxLength, `${label} must be at most ${LIMITS.name.maxLength} characters`)
}

/** A project's name: the same rule as a layer name (trimmed, 1 to 100 characters). Also used by `renameProject`. */
export const projectNameSchema = nameSchema('Project name')

const textSchema = z
  .string('Text must be text')
  .max(LIMITS.text.maxLength, `Text must be at most ${LIMITS.text.maxLength} characters`)

const elementTypeSchema = z.enum(['text', 'rectangle', 'circle', 'button'])

export const elementStyleSchema = z.strictObject({
  backgroundColor: colorSchema,
  color: colorSchema,
  borderRadius: numberInRange('Border radius', LIMITS.borderRadius),
  fontSize: numberInRange('Font size', LIMITS.fontSize),
  fontWeight: numberInRange('Font weight', LIMITS.fontWeight).refine(
    (weight) => weight % FONT_WEIGHT_STEP === 0,
    `Font weight must be a multiple of ${FONT_WEIGHT_STEP}`,
  ),
}) satisfies z.ZodType<ElementStyle>

export const canvasElementSchema = z
  .strictObject({
    id: z.string().min(1),
    type: elementTypeSchema,
    name: nameSchema('Name'),
    x: xSchema,
    y: ySchema,
    width: widthSchema,
    height: heightSchema,
    rotation: rotationSchema,
    opacity: opacitySchema,
    text: textSchema.optional(),
    style: elementStyleSchema,
  })
  // Rules that compare two fields (see projectValidation.ts): text exists only on text and button.
  .superRefine((element, context) => {
    const problem = elementTextProblem(element)
    if (problem) context.addIssue({ code: 'custom', message: problem, path: ['text'] })
  }) satisfies z.ZodType<CanvasElement>

export const motionProjectSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    id: z.string().min(1),
    name: projectNameSchema,
    canvas: z.strictObject({
      width: widthSchema,
      height: heightSchema,
      backgroundColor: colorSchema,
    }),
    elements: z.array(canvasElementSchema).max(LIMITS.elements.maxCount, `A project can have at most ${LIMITS.elements.maxCount} elements`),
  })
  // Ids are how everything finds an element (selection, patches, later keyframes and AI tools).
  // A file with two elements sharing an id would make those lookups ambiguous, so it is rejected.
  .superRefine((project, context) => {
    for (const { id, index } of findDuplicateIds(project.elements)) {
      context.addIssue({
        code: 'custom',
        message: `Duplicate element id "${id}"`,
        path: ['elements', index, 'id'],
      })
    }
  }) satisfies z.ZodType<MotionProject>

/**
 * The properties the editor is allowed to change on an existing element.
 *
 * - Every key is optional, so a patch can change just one value.
 * - `strictObject` REJECTS unknown keys, so `id` and `type` can never be
 *   changed through a patch (they are simply not listed here).
 * - `style` is a partial of the style: `{ style: { fontSize: 20 } }` changes only the font size and
 *   leaves the other four style values alone. The merge is done by `updateElementInProject`.
 * - `name` is trimmed like everywhere else, and `text` is checked against the element's TYPE when the
 *   whole element is validated, so a patch can never give a rectangle a label.
 */
export const elementPatchSchema = z
  .strictObject({
    x: xSchema,
    y: ySchema,
    width: widthSchema,
    height: heightSchema,
    rotation: rotationSchema,
    opacity: opacitySchema,
    name: nameSchema('Name'),
    text: textSchema,
    style: elementStyleSchema.partial(),
  })
  .partial()

export type ElementPatch = z.infer<typeof elementPatchSchema>

/** Turns a Zod error into one short sentence for the UI. */
export function firstErrorMessage(error: z.ZodError): string {
  const issue = error.issues[0]
  return issue ? issue.message : 'Invalid value'
}
