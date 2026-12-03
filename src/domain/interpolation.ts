/**
 * Evaluating one animation track: "what is this property's value at this time?"
 *
 * THE ALGORITHM, with a worked example. Take an `x` track with three keyframes:
 *     0 ms: 100 (easeOut)     1000 ms: 300 (linear)     2000 ms: 200 (linear)
 *   - Before the first keyframe (time <= 0) the value is the first keyframe's value: 100. It is HELD, not
 *     extrapolated backwards.
 *   - After the last keyframe (time >= 2000) it is the last keyframe's value: 200, held.
 *   - Exactly at a keyframe it is that keyframe's value: at 1000 ms, 300. No rounding, no maths.
 *   - Between two keyframes, find the segment [a, b] that contains the time (a binary search: see below), then
 *       progress = (time - a.time) / (b.time - a.time)          how far along the segment, 0 to 1
 *       eased    = easing(progress)                              shaped by the EARLIER keyframe's easing
 *       value    = a.value * (1 - eased) + b.value * eased       blend the two values
 *     At 500 ms: the segment is 0 to 1000, progress = 500 / 1000 = 0.5, and easeOut(0.5) = 1 - (1 - 0.5)³ = 0.875,
 *     so value = 100 * 0.125 + 300 * 0.875 = 12.5 + 262.5 = 275. (A linear segment would have given 200: easeOut
 *     has already covered 87.5 % of the distance by the half-way time.)
 *     At 1500 ms: the segment is 1000 to 2000, progress 0.5, linear, so value = 300 * 0.5 + 200 * 0.5 = 250.
 *
 * EASING DIRECTION. The easing that shapes a segment belongs to its EARLIER keyframe (the one the segment starts
 * at): "how the value travels FROM this keyframe TO the next". The last keyframe's easing is stored but never used.
 *
 * FINDING THE SEGMENT. The keyframes are sorted by time, so the segment is found by binary search: look at the
 * middle keyframe, discard the half that cannot contain the time, repeat. That takes about log2(n) steps (10 for a
 * 1000-keyframe track) instead of scanning all of them, which is what keeps evaluating thousands of tracks per
 * frame cheap.
 *
 * FRACTIONAL TIMES. Stored keyframe times are whole milliseconds, but the time asked for need not be: playback runs
 * at the display's frame rate (16.67 ms), and scrubbing can land anywhere. 1000.5 ms is a perfectly good time.
 *
 * NUMBERS. Rotation is NOT wrapped: a track from 0 to 720 turns the element twice, because the value is a plain
 * number and the blend is plain arithmetic. The blend is written `a * (1 - eased) + b * eased` rather than
 * `a + (b - a) * eased` because it returns EXACTLY `a` at eased = 0 and EXACTLY `b` at eased = 1, with no rounding
 * error from the subtraction. The result is then limited to the range between the two keyframe values, which
 * guarantees an interpolated value can never fall outside them (so never outside the property's legal range, since
 * both keyframe values are legal), even by one rounding error.
 *
 * INPUT CONTRACT (what the caller must guarantee; the evaluator does not check, so it can run every frame)
 *   - `track.keyframes` has at least one keyframe, in strictly ascending order of `time`, every `time` and `value`
 *     finite, and every `easing` a known name. This is exactly what the project schema enforces (see
 *     `animationTrackSchema`), so any track from a parsed or operated-on project qualifies. Results for a track that
 *     breaks this are unspecified (but the evaluator never loops forever and never writes anything).
 *   - `timeMs` is any number. It is not sorted, rounded or clamped by the caller. NaN is treated as "before the
 *     first keyframe", and +/-Infinity as "after the last" / "before the first".
 * The evaluator never sorts, copies or changes the track, and never validates it again.
 *
 * Pure and framework-free, like the rest of src/domain.
 */
import { EASINGS } from './easing'
import type { AnimationTrack, Keyframe } from './types'

/**
 * The index of the LAST keyframe whose time is at or before `timeMs`, or -1 if every keyframe is after it
 * (including when `timeMs` is NaN). Binary search; `keyframes` must be in ascending time order.
 */
export function findSegmentStart(keyframes: readonly Keyframe[], timeMs: number): number {
  if (!(timeMs >= keyframes[0]!.time)) return -1 // before the first keyframe (and NaN, for which the comparison is false)
  let low = 0
  let high = keyframes.length - 1
  while (low < high) {
    // Round the middle UP, so `low = middle` always makes progress.
    const middle = (low + high + 1) >> 1
    if (keyframes[middle]!.time <= timeMs) low = middle
    else high = middle - 1
  }
  return low
}

/**
 * The value between keyframe `a` and the NEXT keyframe `b`, for a time that is at or after `a` and strictly before `b`.
 *
 * `progress` is always strictly below 1, so a `hold` segment (which is 0 for every progress below 1) can never jump to
 * b's value early. Why that holds with floating point: the keyframe times are whole numbers (the schema), so
 * `timeMs - a.time` is computed exactly, and it is a different number from the span `b.time - a.time` (smaller, so at
 * least one step of the number format smaller). The quotient of two such numbers is at most 1 - 2^-53, the largest
 * number below 1, and division rounds correctly, so it can never round up to 1.
 */
function evaluateSegment(a: Keyframe, b: Keyframe, timeMs: number): number {
  const progress = (timeMs - a.time) / (b.time - a.time)
  const eased = EASINGS[a.easing](progress)
  const value = a.value * (1 - eased) + b.value * eased
  const low = a.value < b.value ? a.value : b.value
  const high = a.value < b.value ? b.value : a.value
  return value < low ? low : value > high ? high : value
}

/** The value of `track`'s property at `timeMs`. See the header for the algorithm and the input contract. */
export function evaluateTrack(track: AnimationTrack, timeMs: number): number {
  const keyframes = track.keyframes
  const index = findSegmentStart(keyframes, timeMs)
  if (index === -1) return keyframes[0]!.value // before the first keyframe: held
  const a = keyframes[index]!
  const b = keyframes[index + 1]
  if (b === undefined) return a.value // at or after the last keyframe: held
  if (timeMs === a.time) return a.value // exactly on a keyframe: its stored value, untouched
  return evaluateSegment(a, b, timeMs)
}
