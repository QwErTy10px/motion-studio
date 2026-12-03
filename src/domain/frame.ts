/**
 * Evaluating elements and whole frames: "what does every element look like at this time?"
 *
 * Three levels, each built on the one before (the track level is interpolation.ts):
 *   - `evaluateElement`: one element and its tracks at a time, giving the element with its ANIMATED properties
 *     replaced by their values at that time.
 *   - `evaluateFrame`: every element of a project at a time (a map from element id to evaluated element).
 *   - `tracksByElement`: the index that makes the two above cheap: the tracks grouped by the element they animate.
 *
 * WHAT STAYS THE SAME. An element's `x`, `y`, `rotation`, `scale` and `opacity` are its BASE values. A property
 * with a track takes its value from the track alone (the base value is ignored for it); a property without a
 * track keeps its base value. Width, height, name, text, style and id are not animatable and are always the
 * element's own. The evaluated element has the same shape as the stored one, so the renderer needs no special case
 * (`elementCss(evaluated element)` draws any moment of the animation).
 *
 * OBJECT IDENTITY (the point of the design). Evaluating must be cheap and must let a UI skip work for elements
 * that did not change, so:
 *   - an element with NO tracks is returned as the very same object, not a copy;
 *   - an element whose tracks give exactly its stored values (for example a track that holds one value, drawn at a
 *     moment where it equals the base) is also returned as the same object;
 *   - otherwise a NEW element is made with only the changed numbers replaced; its `style` (and every other
 *     untouched part) is shared with the original, not copied.
 *   Nothing is ever changed in place: the project and its animation are only read.
 *
 * INDEXING. Finding an element's tracks by scanning every track each time would cost (elements x tracks) per
 * frame. `tracksByElement` groups the tracks once into a map and remembers it, keyed by the project's `tracks` array:
 * the project is immutable, so the same array always means the same tracks, and the index is rebuilt only when a
 * track is added, removed or edited (editing an element's base value, or the duration alone, keeps the same array
 * and so the same index). The cache is a WeakMap, so it never keeps a discarded project alive.
 *
 * DETERMINISM. The result depends only on the arguments: no clock, no randomness, no hidden state (the cache only
 * remembers what would be recomputed identically). Evaluating the times in any order gives the same values.
 *
 * Pure and framework-free, like the rest of src/domain. It knows nothing about playback, React, stores or the
 * browser: the CALLER decides what time to ask for.
 */
import { evaluateTrack } from './interpolation'
import type { AnimationTrack, CanvasElement, MotionProject } from './types'

/** The tracks of one element, in the project's track order. */
export type ElementTracks = readonly AnimationTrack[]

/** Every element of a project evaluated at one time, in stacking order (back to front: a Map keeps insertion order), by element id. */
export type EvaluatedFrame = ReadonlyMap<string, CanvasElement>

const indexCache = new WeakMap<readonly AnimationTrack[], ReadonlyMap<string, ElementTracks>>()

/**
 * The project's tracks grouped by element id. An element with no tracks has no entry. The same map object is returned
 * for the same `tracks` array (so for an unchanged animation), so callers can call this every frame.
 */
export function tracksByElement(project: Pick<MotionProject, 'animation'>): ReadonlyMap<string, ElementTracks> {
  const tracks = project.animation.tracks
  const cached = indexCache.get(tracks)
  if (cached) return cached

  const grouped = new Map<string, AnimationTrack[]>()
  for (const track of tracks) {
    const list = grouped.get(track.elementId)
    if (list) list.push(track)
    else grouped.set(track.elementId, [track])
  }
  indexCache.set(tracks, grouped)
  return grouped
}

/**
 * `element` at `timeMs`, given the tracks that animate it (`tracks` may be undefined or empty for an unanimated
 * element). Returns the SAME object when nothing changes: see the header.
 */
export function evaluateElement(element: CanvasElement, tracks: ElementTracks | undefined, timeMs: number): CanvasElement {
  if (tracks === undefined || tracks.length === 0) return element

  let evaluated: CanvasElement | null = null
  for (const track of tracks) {
    const value = evaluateTrack(track, timeMs)
    if (value !== element[track.property]) {
      evaluated ??= { ...element }
      evaluated[track.property] = value
    }
  }
  return evaluated ?? element
}

/** Every element of `project` at `timeMs`, by element id, in the project's element order. */
export function evaluateFrame(project: MotionProject, timeMs: number): EvaluatedFrame {
  const byElement = tracksByElement(project)
  const frame = new Map<string, CanvasElement>()
  for (const element of project.elements) {
    frame.set(element.id, evaluateElement(element, byElement.get(element.id), timeMs))
  }
  return frame
}

/** One element of `project` at `timeMs`, or undefined if there is no such element. For a single element, `evaluateFrame` would do needless work. */
export function evaluateElementAtTime(project: MotionProject, elementId: string, timeMs: number): CanvasElement | undefined {
  const element = project.elements.find((candidate) => candidate.id === elementId)
  if (!element) return undefined
  return evaluateElement(element, tracksByElement(project).get(elementId), timeMs)
}
