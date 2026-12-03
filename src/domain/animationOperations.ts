/**
 * Pure functions that change a project's animation (Phase 2, Checkpoint 1: the DATA only).
 *
 * They follow the same rules as `projectOperations.ts`:
 *   - they take a project and return a NEW project inside a `Result`; the input is never modified,
 *   - anything that can come from outside (a field, a drag, later an AI tool) is typed `unknown` and
 *     checked with the schemas in `schema.ts`, so these operations cannot create invalid data,
 *   - parts that do not change keep their object identity (Immer), which lets the UI skip them.
 *
 * What is NOT here: working out a value BETWEEN keyframes. That is the engine (easing.ts, interpolation.ts, frame.ts).
 * So an operation that needs "the value at the playhead" does not compute it; the caller passes it in.
 *
 * Rules these operations keep (the schema refuses a file that breaks them, see schema.ts):
 *   - a keyframe time is a whole number of ms from 0 to the duration;
 *   - a track's keyframes are in strict time order, so no two share a time;
 *   - a track is never empty: removing its last keyframe removes the track;
 *   - there is at most one track per element and property.
 *
 * "Baking": when the last animation of a property goes away, the element would jump back to its
 * stored value, which may be very different. So the operations that can remove a whole track write the
 * value the property had into the element first (documented on each), and nothing visibly jumps.
 */
import { produce } from 'immer'
import { fail, ok, type Result } from './result'
import { countKeyframes, animationProblems } from './projectValidation'
import { findElement, updateElementInProject } from './projectOperations'
import {
  animatablePropertySchema,
  animationTrackSchema,
  durationSchema,
  easingSchema,
  elementPatchSchema,
  firstErrorMessage,
  keyframeTimeSchema,
  keyframeValueSchema,
  LIMITS,
} from './schema'
import { ANIMATABLE_PROPERTIES, type AnimatableProperty, type AnimationTrack, type EasingName, type Keyframe, type MotionProject } from './types'

/** The easing of a new keyframe when none is given. A steady, predictable default. */
export const DEFAULT_EASING: EasingName = 'linear'

// ── Looking things up (read-only helpers; the UI and the engine use them too) ────────────────

export function isAnimatableProperty(key: string): key is AnimatableProperty {
  return (ANIMATABLE_PROPERTIES as readonly string[]).includes(key)
}

/** The track that animates `property` of the element, if there is one. */
export function findTrack(project: MotionProject, elementId: string, property: AnimatableProperty): AnimationTrack | undefined {
  return project.animation.tracks.find((track) => track.elementId === elementId && track.property === property)
}

export function findTrackById(project: MotionProject, trackId: string): AnimationTrack | undefined {
  return project.animation.tracks.find((track) => track.id === trackId)
}

/** The keyframe of `track` at exactly `time`, if there is one. */
export function findKeyframeAt(track: AnimationTrack, time: number): Keyframe | undefined {
  return track.keyframes.find((keyframe) => keyframe.time === time)
}

// ── Checking input ───────────────────────────────────────────────────────────────────────────

function parseProperty(value: unknown): Result<AnimatableProperty> {
  const parsed = animatablePropertySchema.safeParse(value)
  return parsed.success ? ok(parsed.data) : fail(firstErrorMessage(parsed.error))
}

/** A keyframe time: a whole number of ms, inside the animation. */
function parseTime(project: MotionProject, value: unknown): Result<number> {
  const parsed = keyframeTimeSchema.safeParse(value)
  if (!parsed.success) return fail(firstErrorMessage(parsed.error))
  if (parsed.data > project.animation.durationMs) {
    return fail(`Time must be between 0 and ${project.animation.durationMs} ms (the end of the animation)`)
  }
  return ok(parsed.data)
}

function parseValue(property: AnimatableProperty, value: unknown): Result<number> {
  const parsed = keyframeValueSchema(property).safeParse(value)
  return parsed.success ? ok(parsed.data) : fail(firstErrorMessage(parsed.error))
}

function parseEasing(value: unknown): Result<EasingName> {
  const parsed = easingSchema.safeParse(value)
  return parsed.success ? ok(parsed.data) : fail(firstErrorMessage(parsed.error))
}

/**
 * The last line of defence, run on every result before it is returned: the touched tracks must be
 * valid on their own, and the whole animation must satisfy the project-wide rules (unique ids, real
 * elements, one track per property, nothing past the end) and the keyframe limits. An operation that
 * is written correctly never trips this; it exists so a mistake can never produce a project the
 * schema would refuse to load. It costs one pass over the keyframes (at most 20 000).
 */
function verified(project: MotionProject, touchedTrackIds: readonly string[]): Result<MotionProject> {
  for (const trackId of touchedTrackIds) {
    const track = findTrackById(project, trackId)
    if (!track) continue
    const parsed = animationTrackSchema.safeParse(track)
    if (!parsed.success) return fail(firstErrorMessage(parsed.error))
  }
  if (countKeyframes(project.animation.tracks) > LIMITS.keyframes.maxPerProject) {
    return fail(`A project can have at most ${LIMITS.keyframes.maxPerProject} keyframes`)
  }
  const elementIds = new Set(project.elements.map((element) => element.id))
  const [problem] = animationProblems(project.animation, elementIds)
  return problem ? fail(problem.message) : ok(project)
}

/** Writes `value` into the element's own stored property (the "base value"). Used for baking. */
function withBaseValue(project: MotionProject, elementId: string, property: AnimatableProperty, value: number): MotionProject {
  return produce(project, (draft) => {
    const element = draft.elements.find((candidate) => candidate.id === elementId)
    if (element) element[property] = value
  })
}

/** Finds a keyframe inside a track, with a clear message when either is missing. */
function locate(project: MotionProject, trackId: string, keyframeId: string): Result<{ track: AnimationTrack; keyframe: Keyframe }> {
  const track = findTrackById(project, trackId)
  if (!track) return fail(`Track "${trackId}" not found`)
  const keyframe = track.keyframes.find((candidate) => candidate.id === keyframeId)
  if (!keyframe) return fail(`Keyframe "${keyframeId}" not found`)
  return ok({ track, keyframe })
}

// ── Keyframes ────────────────────────────────────────────────────────────────────────────────

export interface AddKeyframeInput {
  elementId: string
  /** Typed `unknown` because it may come from outside; checked against the allowed properties. */
  property: unknown
  time: unknown
  value: unknown
  /** Optional. A NEW keyframe gets `DEFAULT_EASING`; an existing keyframe keeps its easing. */
  easing?: unknown
  /** Optional ids, so tests (and later tools) can be exact. By default `crypto.randomUUID()`. */
  trackId?: string
  keyframeId?: string
}

/**
 * Sets the value of `property` of an element at `time`.
 *   - No track yet for that property: a track is created with this one keyframe.
 *   - A keyframe already at exactly this time: it is UPDATED (value, and easing if one is given),
 *     never duplicated, because two keyframes cannot share a time.
 *   - Otherwise the keyframe is inserted in its place in time order.
 * Setting a keyframe to what it already is returns the same project (not a change).
 */
export function addKeyframe(project: MotionProject, input: AddKeyframeInput): Result<MotionProject> {
  if (!findElement(project, input.elementId)) return fail(`Element "${input.elementId}" not found`)
  const property = parseProperty(input.property)
  if (!property.ok) return property
  const time = parseTime(project, input.time)
  if (!time.ok) return time
  const value = parseValue(property.value, input.value)
  if (!value.ok) return value
  const requestedEasing = input.easing === undefined ? undefined : parseEasing(input.easing)
  if (requestedEasing && !requestedEasing.ok) return requestedEasing

  const track = findTrack(project, input.elementId, property.value)

  if (!track) {
    if (countKeyframes(project.animation.tracks) >= LIMITS.keyframes.maxPerProject) {
      return fail(`A project can have at most ${LIMITS.keyframes.maxPerProject} keyframes`)
    }
    const created: AnimationTrack = {
      id: input.trackId ?? crypto.randomUUID(),
      elementId: input.elementId,
      property: property.value,
      keyframes: [{ id: input.keyframeId ?? crypto.randomUUID(), time: time.value, value: value.value, easing: requestedEasing?.value ?? DEFAULT_EASING }],
    }
    const next = produce(project, (draft) => {
      draft.animation.tracks.push(created)
    })
    return verified(next, [created.id])
  }

  const existing = findKeyframeAt(track, time.value)
  if (existing) {
    const easing = requestedEasing?.value ?? existing.easing
    if (existing.value === value.value && existing.easing === easing) return ok(project)
    return updateKeyframe(project, track.id, existing.id, { value: value.value, easing })
  }

  if (track.keyframes.length >= LIMITS.keyframes.maxPerTrack) {
    return fail(`A track can have at most ${LIMITS.keyframes.maxPerTrack} keyframes`)
  }
  if (countKeyframes(project.animation.tracks) >= LIMITS.keyframes.maxPerProject) {
    return fail(`A project can have at most ${LIMITS.keyframes.maxPerProject} keyframes`)
  }
  const inserted: Keyframe = { id: input.keyframeId ?? crypto.randomUUID(), time: time.value, value: value.value, easing: requestedEasing?.value ?? DEFAULT_EASING }
  const next = produce(project, (draft) => {
    const target = draft.animation.tracks.find((candidate) => candidate.id === track.id)
    if (!target) return
    // Keep the list in time order: the new keyframe goes before the first later one.
    const index = target.keyframes.findIndex((keyframe) => keyframe.time > time.value)
    target.keyframes.splice(index === -1 ? target.keyframes.length : index, 0, inserted)
  })
  return verified(next, [track.id])
}

function updateKeyframe(project: MotionProject, trackId: string, keyframeId: string, changes: Partial<Pick<Keyframe, 'value' | 'easing'>>): Result<MotionProject> {
  const next = produce(project, (draft) => {
    const keyframe = draft.animation.tracks.find((track) => track.id === trackId)?.keyframes.find((candidate) => candidate.id === keyframeId)
    if (keyframe) Object.assign(keyframe, changes)
  })
  return verified(next, [trackId])
}

/**
 * Moves a keyframe to another time. The keyframe keeps its id, value and easing; the track's order is
 * kept right (the keyframe may pass others). Moving onto a time where ANOTHER keyframe already is
 * is refused: silently merging two keyframes would lose one of them.
 */
export function moveKeyframe(project: MotionProject, trackId: string, keyframeId: string, time: unknown): Result<MotionProject> {
  const found = locate(project, trackId, keyframeId)
  if (!found.ok) return found
  const newTime = parseTime(project, time)
  if (!newTime.ok) return newTime
  if (found.value.keyframe.time === newTime.value) return ok(project)
  if (findKeyframeAt(found.value.track, newTime.value)) {
    return fail(`There is already a keyframe at ${newTime.value} ms`)
  }
  const next = produce(project, (draft) => {
    const track = draft.animation.tracks.find((candidate) => candidate.id === trackId)
    const keyframe = track?.keyframes.find((candidate) => candidate.id === keyframeId)
    if (!track || !keyframe) return
    keyframe.time = newTime.value
    track.keyframes.sort((a, b) => a.time - b.time)
  })
  return verified(next, [trackId])
}

export function setKeyframeValue(project: MotionProject, trackId: string, keyframeId: string, value: unknown): Result<MotionProject> {
  const found = locate(project, trackId, keyframeId)
  if (!found.ok) return found
  const parsed = parseValue(found.value.track.property, value)
  if (!parsed.ok) return parsed
  if (found.value.keyframe.value === parsed.value) return ok(project)
  return updateKeyframe(project, trackId, keyframeId, { value: parsed.value })
}

/** Changes how the value travels from this keyframe to the next one. (The last keyframe stores it but does not use it.) */
export function setKeyframeEasing(project: MotionProject, trackId: string, keyframeId: string, easing: unknown): Result<MotionProject> {
  const found = locate(project, trackId, keyframeId)
  if (!found.ok) return found
  const parsed = parseEasing(easing)
  if (!parsed.ok) return parsed
  if (found.value.keyframe.easing === parsed.value) return ok(project)
  return updateKeyframe(project, trackId, keyframeId, { easing: parsed.value })
}

/**
 * Deletes one keyframe.
 *
 * A track is never empty, so deleting the LAST keyframe deletes the track. A one-keyframe track holds
 * that keyframe's value at every time, so that value is written into the element's own property:
 * the element keeps looking exactly the same and does not jump to an old stored value.
 */
export function deleteKeyframe(project: MotionProject, trackId: string, keyframeId: string): Result<MotionProject> {
  const found = locate(project, trackId, keyframeId)
  if (!found.ok) return found
  const { track, keyframe } = found.value

  if (track.keyframes.length === 1) {
    const baked = withBaseValue(project, track.elementId, track.property, keyframe.value)
    return verified(
      produce(baked, (draft) => {
        draft.animation.tracks = draft.animation.tracks.filter((candidate) => candidate.id !== trackId)
      }),
      [],
    )
  }
  return verified(
    produce(project, (draft) => {
      const target = draft.animation.tracks.find((candidate) => candidate.id === trackId)
      if (target) target.keyframes = target.keyframes.filter((candidate) => candidate.id !== keyframeId)
    }),
    [trackId],
  )
}

/**
 * Deletes a whole track.
 *
 * By default the element's own value for that property is left as it is, so the element goes back to
 * it. A caller that wants no visible jump (the timeline will) passes `bakeValue`: the value to keep,
 * typically the one at the playhead. It is checked like any value for that property.
 */
export function deleteTrack(project: MotionProject, trackId: string, options: { bakeValue?: unknown } = {}): Result<MotionProject> {
  const track = findTrackById(project, trackId)
  if (!track) return fail(`Track "${trackId}" not found`)

  let base = project
  if (options.bakeValue !== undefined) {
    const value = parseValue(track.property, options.bakeValue)
    if (!value.ok) return value
    base = withBaseValue(project, track.elementId, track.property, value.value)
  }
  return verified(
    produce(base, (draft) => {
      draft.animation.tracks = draft.animation.tracks.filter((candidate) => candidate.id !== trackId)
    }),
    [],
  )
}

/**
 * The keyframe diamond button: if the property has a keyframe at `time`, remove it; otherwise add one.
 * `value` is what a NEW keyframe holds. The caller supplies it (normally the property's value at that
 * time) because working it out between keyframes is the engine's job, not the data model's.
 */
export function toggleKeyframeAt(project: MotionProject, elementId: string, property: unknown, time: unknown, value: unknown): Result<MotionProject> {
  const parsedProperty = parseProperty(property)
  if (!parsedProperty.ok) return parsedProperty
  const parsedTime = parseTime(project, time)
  if (!parsedTime.ok) return parsedTime
  const track = findTrack(project, elementId, parsedProperty.value)
  const existing = track ? findKeyframeAt(track, parsedTime.value) : undefined
  if (track && existing) return deleteKeyframe(project, track.id, existing.id)
  return addKeyframe(project, { elementId, property: parsedProperty.value, time: parsedTime.value, value })
}

// ── Duration ─────────────────────────────────────────────────────────────────────────────────

/**
 * Changes the length of the animation.
 *
 * Making it longer changes nothing else. Making it SHORTER would leave any keyframe after the new end
 * outside the animation, which is not allowed, so:
 *   - without `deleteKeyframesAfter: true` the call fails and says how many keyframes are affected
 *     (the UI shows that and asks the user first);
 *   - with it, those keyframes are deleted. A track left with no keyframes is removed, and the value it held
 *     (its first keyframe's value, which applied for the whole visible animation) is written into the
 *     element, so nothing changes in what the user sees. All of it is ONE change, so it is one undo step.
 */
export function setDuration(project: MotionProject, durationMs: unknown, options: { deleteKeyframesAfter?: boolean } = {}): Result<MotionProject> {
  const parsed = durationSchema.safeParse(durationMs)
  if (!parsed.success) return fail(firstErrorMessage(parsed.error))
  const duration = parsed.data
  if (duration === project.animation.durationMs) return ok(project)

  let affected = 0
  for (const track of project.animation.tracks) {
    for (const keyframe of track.keyframes) if (keyframe.time > duration) affected++
  }

  if (affected > 0 && !options.deleteKeyframesAfter) {
    return fail(`Shortening the animation to ${duration} ms would delete ${affected} ${affected === 1 ? 'keyframe' : 'keyframes'}`)
  }

  // Build the new track list from the ORIGINAL tracks, so tracks that lose nothing keep their identity.
  const tracks: AnimationTrack[] = []
  const baked: { elementId: string; property: AnimatableProperty; value: number }[] = []
  for (const track of project.animation.tracks) {
    const remaining = track.keyframes.filter((keyframe) => keyframe.time <= duration)
    if (remaining.length === track.keyframes.length) tracks.push(track)
    else if (remaining.length > 0) tracks.push({ ...track, keyframes: remaining })
    else baked.push({ elementId: track.elementId, property: track.property, value: track.keyframes[0]!.value })
  }

  let next = produce(project, (draft) => {
    draft.animation.durationMs = duration
    // Replace the list only when something was deleted: otherwise the tracks (and the list) keep their identity.
    if (affected > 0) draft.animation.tracks = tracks
  })
  for (const { elementId, property, value } of baked) next = withBaseValue(next, elementId, property, value)
  return verified(next, [])
}

// ── Editing an element at a point in time ────────────────────────────────────────────────────

/**
 * An edit made while the playhead is at `time` ("auto-key", the editing model chosen for Phase 2).
 *
 * `patch` is an ordinary element patch. Each property in it is routed:
 *   - a property that has a track (x, y, rotation, scale or opacity) becomes a KEYFRAME at `time`:
 *     created, or updated if one is already there;
 *   - every other property (width, height, name, text, style, and properties without a track) is a
 *     normal edit of the element's own value, exactly as `updateElementInProject` does it.
 *
 * It is all or nothing: if any part is refused the project is returned unchanged with the reason.
 * `updateElementInProject` itself stays "base value only" and is unchanged.
 */
export function applyElementEditAtTime(project: MotionProject, elementId: string, patch: unknown, time: unknown): Result<MotionProject> {
  if (!findElement(project, elementId)) return fail(`Element "${elementId}" not found`)
  const parsed = elementPatchSchema.safeParse(patch)
  if (!parsed.success) return fail(firstErrorMessage(parsed.error))

  const base: Record<string, unknown> = {}
  const keyed: { property: AnimatableProperty; value: number }[] = []
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value === undefined) continue
    if (isAnimatableProperty(key) && findTrack(project, elementId, key) && typeof value === 'number') keyed.push({ property: key, value })
    else base[key] = value
  }

  let result: Result<MotionProject> = ok(project)
  if (Object.keys(base).length > 0) result = updateElementInProject(project, elementId, base)
  for (const { property, value } of keyed) {
    if (!result.ok) break
    result = addKeyframe(result.value, { elementId, property, time, value })
  }
  return result
}
