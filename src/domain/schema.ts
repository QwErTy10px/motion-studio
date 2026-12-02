/**
 * Zod schemas: the runtime rules for what a valid project looks like.
 *
 * TypeScript types disappear when the app runs, so they cannot stop a user
 * typing "abc" into a number field, or an AI sending width: -50. These
 * schemas check real values at runtime.
 */
import { z } from 'zod'
import { ID_MAX_LENGTH, ID_PATTERN, PROJECT_ID_MAX_LENGTH } from './ids'
import { CURRENT_SCHEMA_VERSION } from './migrations'
import { animationProblems, countKeyframes, elementTextProblem, findDuplicateIds, keyframeOrderProblem } from './projectValidation'
import {
  ANIMATABLE_PROPERTIES,
  EASING_NAMES,
  type AnimatableProperty,
  type AnimationTrack,
  type CanvasElement,
  type ElementStyle,
  type Keyframe,
  type MotionProject,
  type ProjectAnimation,
} from './types'

/** Allowed ranges. One place to change them. */
export const LIMITS = {
  position: { min: -10_000, max: 10_000 },
  size: { min: 1, max: 10_000 },
  rotation: { min: -3_600, max: 3_600 },
  opacity: { min: 0, max: 1 },
  /** A multiplier: 1 is the original size. Never 0 or negative, so an element cannot vanish or flip by accident. */
  scale: { min: 0.01, max: 100 },
  fontSize: { min: 1, max: 1_000 },
  fontWeight: { min: 100, max: 900 },
  borderRadius: { min: 0, max: 10_000 },
  /** Longest allowed layer or project name, in characters (after trimming). */
  name: { maxLength: 100 },
  /** Longest allowed element label, in characters. */
  text: { maxLength: 500 },
  /** Most elements one project may hold. Rendering cost grows with the count (ROADMAP TD-12), and an imported file must not be able to ask for millions. */
  elements: { maxCount: 1_000 },
  /**
   * Ids (see ids.ts for why). An element, track or keyframe id, and a track's reference to an element, is 1 to
   * `maxLength` characters from a small ASCII alphabet (`A-Z a-z 0-9 . _ : -`; a UUID fits). A project id is
   * written once, so it may use any characters up to `projectMaxLength`. Layer names, project names and text are
   * not ids and stay free Unicode.
   */
  id: { maxLength: ID_MAX_LENGTH, projectMaxLength: PROJECT_ID_MAX_LENGTH },
  /** Length of the animation, in whole milliseconds. A new project gets `defaultMs`. */
  duration: { min: 100, max: 600_000, defaultMs: 5_000 },
  /**
   * Keyframe counts. The per-track cap bounds one track; the per-project cap bounds the whole file
   * and the work the engine does each frame. They also bound the largest legal project (see
   * projectTransfer.test.ts, and MAX_IMPORT_CHARACTERS in projectJson.ts).
   */
  keyframes: { maxPerTrack: 1_000, maxPerProject: 20_000 },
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
const scaleSchema = numberInRange('Scale', LIMITS.scale)

/**
 * An element, track or keyframe id (and a track's element reference): 1 to `LIMITS.id.maxLength` characters of
 * `A-Z a-z 0-9 . _ : -`. The two rules have their own messages so a person fixing a file knows which one broke.
 */
const idSchema = z
  .string('An id must be text')
  .min(1, 'An id must not be empty')
  .max(LIMITS.id.maxLength, `An id must be at most ${LIMITS.id.maxLength} characters`)
  .regex(ID_PATTERN, 'An id may contain only letters, digits and the characters . _ : -')

/** A project id: any characters, 1 to `LIMITS.id.projectMaxLength` of them. It is the storage key, so it is not restricted further. */
export const projectIdSchema = z
  .string('A project id must be text')
  .min(1, 'A project id must not be empty')
  .max(LIMITS.id.projectMaxLength, `A project id must be at most ${LIMITS.id.projectMaxLength} characters`)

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
    id: idSchema,
    type: elementTypeSchema,
    name: nameSchema('Name'),
    x: xSchema,
    y: ySchema,
    width: widthSchema,
    height: heightSchema,
    rotation: rotationSchema,
    opacity: opacitySchema,
    scale: scaleSchema,
    text: textSchema.optional(),
    style: elementStyleSchema,
  })
  // Rules that compare two fields (see projectValidation.ts): text exists only on text and button.
  .superRefine((element, context) => {
    const problem = elementTextProblem(element)
    if (problem) context.addIssue({ code: 'custom', message: problem, path: ['text'] })
  }) satisfies z.ZodType<CanvasElement>

// ── Animation ────────────────────────────────────────────────────────────────────────────

/** The range a keyframe value must stay in: the same range as the element field it animates. */
export const ANIMATABLE_PROPERTY_LIMITS: Record<AnimatableProperty, { min: number; max: number; label: string }> = {
  x: { ...LIMITS.position, label: 'X' },
  y: { ...LIMITS.position, label: 'Y' },
  rotation: { ...LIMITS.rotation, label: 'Rotation' },
  scale: { ...LIMITS.scale, label: 'Scale' },
  opacity: { ...LIMITS.opacity, label: 'Opacity' },
}

/** `time` is a whole number of milliseconds, 0 or more. (That it is within the duration is a project-level rule.) */
export const keyframeTimeSchema = z
  .number('Keyframe time must be a number')
  .int('Keyframe time must be a whole number of milliseconds')
  .min(0, 'Keyframe time cannot be negative')

export const animatablePropertySchema = z.enum(ANIMATABLE_PROPERTIES, `A track can animate only: ${ANIMATABLE_PROPERTIES.join(', ')}`)
export const easingSchema = z.enum(EASING_NAMES, `Easing must be one of: ${EASING_NAMES.join(', ')}`)

/** The rule for a keyframe VALUE of one property: a number inside that property's range. */
export function keyframeValueSchema(property: AnimatableProperty) {
  const limits = ANIMATABLE_PROPERTY_LIMITS[property]
  return numberInRange(limits.label, limits)
}

export const durationSchema = z
  .number('Duration must be a number')
  .int('Duration must be a whole number of milliseconds')
  .min(LIMITS.duration.min, `Duration must be at least ${LIMITS.duration.min} ms`)
  .max(LIMITS.duration.max, `Duration must be at most ${LIMITS.duration.max} ms`)

export const keyframeSchema = z.strictObject({
  id: idSchema,
  time: keyframeTimeSchema,
  // The range depends on the track's property, so it is checked with the track (below). Here: a finite number.
  value: z.number('Keyframe value must be a number'),
  easing: easingSchema,
}) satisfies z.ZodType<Keyframe>

export const animationTrackSchema = z
  .strictObject({
    id: idSchema,
    elementId: idSchema,
    property: animatablePropertySchema,
    keyframes: z
      .array(keyframeSchema)
      .min(1, 'A track needs at least one keyframe')
      .max(LIMITS.keyframes.maxPerTrack, `A track can have at most ${LIMITS.keyframes.maxPerTrack} keyframes`),
  })
  // Rules that need the whole track: the value range of this property, and strict time order.
  .superRefine((track, context) => {
    const limits = ANIMATABLE_PROPERTY_LIMITS[track.property]
    track.keyframes.forEach((keyframe, index) => {
      if (keyframe.value < limits.min || keyframe.value > limits.max) {
        context.addIssue({
          code: 'custom',
          message: `${limits.label} keyframe values must be between ${limits.min} and ${limits.max}`,
          path: ['keyframes', index, 'value'],
        })
      }
    })
    const order = keyframeOrderProblem(track.keyframes)
    if (order) context.addIssue({ code: 'custom', message: order.message, path: order.path })
  }) satisfies z.ZodType<AnimationTrack>

export const projectAnimationSchema = z
  .strictObject({
    durationMs: durationSchema,
    tracks: z.array(animationTrackSchema),
  })
  .superRefine((animation, context) => {
    if (countKeyframes(animation.tracks) > LIMITS.keyframes.maxPerProject) {
      context.addIssue({ code: 'custom', message: `A project can have at most ${LIMITS.keyframes.maxPerProject} keyframes`, path: ['tracks'] })
    }
  }) satisfies z.ZodType<ProjectAnimation>

export const motionProjectSchema = z
  .strictObject({
    schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
    id: projectIdSchema,
    name: projectNameSchema,
    canvas: z.strictObject({
      width: widthSchema,
      height: heightSchema,
      backgroundColor: colorSchema,
    }),
    elements: z.array(canvasElementSchema).max(LIMITS.elements.maxCount, `A project can have at most ${LIMITS.elements.maxCount} elements`),
    animation: projectAnimationSchema,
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
    // Rules that compare animation with elements (a track must point at a real element) or tracks with each other.
    const elementIds = new Set(project.elements.map((element) => element.id))
    for (const problem of animationProblems(project.animation, elementIds)) {
      context.addIssue({ code: 'custom', message: problem.message, path: ['animation', ...problem.path] })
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
    scale: scaleSchema,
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
