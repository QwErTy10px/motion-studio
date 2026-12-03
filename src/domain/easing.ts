/**
 * Easing functions: how the PROGRESS from one keyframe to the next is shaped over time.
 *
 * Each function takes a straight-line progress `t` (0 at the earlier keyframe, 1 at the later one) and returns the
 * eased progress. 0 still means "all the way back at the earlier value" and 1 "all the way at the later value";
 * what changes is how fast the value travels in between. The value itself is then
 *     value = earlier * (1 - eased) + later * eased
 * (see interpolation.ts), so an easing never needs to know the values it is shaping.
 *
 * THE FORMULAS (t from 0 to 1)
 *   linear     t                                      constant speed
 *   easeIn     t³                                     starts slowly, speeds up
 *   easeOut    1 - (1 - t)³                           starts quickly, slows down
 *   easeInOut  t < 0.5:  4t³                          slow at both ends, fastest in the middle
 *              else:     1 - (2 - 2t)³ / 2
 *   hold       t < 1:  0    t = 1:  1                 keeps the earlier value, then jumps at the later keyframe
 *
 * WHY THESE. They are the standard cubic curves (the same shapes as CSS's ease-in / ease-out / ease-in-out family
 * and GSAP's "power2"... "power3" eases), chosen because they are simple polynomials: exact at both ends, cheap to
 * compute, and easy to check by hand. easeInOut is easeIn squeezed into the first half (4t³ reaches 0.5 at t = 0.5)
 * and its mirror image in the second half, so the two halves join smoothly at the middle.
 *
 * GUARANTEES (all tested)
 *   - f(0) = 0 and f(1) = 1 exactly, for every easing. (hold is 0 for every t below 1.)
 *   - Never decreasing: a later t never gives a smaller result (hold is a non-decreasing step).
 *   - Always inside [0, 1]: no overshoot, so an interpolated value stays between its two keyframe values.
 *   - Never NaN or Infinity, for ANY input number.
 *   - Pure: the same input always gives the same output, and nothing is read or written outside the function.
 *
 * OUT-OF-RANGE INPUT. The evaluator only ever passes t inside [0, 1], but these functions accept any number so a
 * caller's rounding error cannot produce a wild value: t below 0 (or -Infinity) is treated as 0, t above 1 (or
 * Infinity) as 1, and NaN as 0 (the safe "nothing has happened yet" end).
 *
 * The data model stores only the NAME of an easing (`EasingName` in types.ts), so a later version can add more
 * easings, or a custom curve, without changing existing files.
 *
 * Pure and framework-free, like the rest of src/domain: no React, no state, no browser.
 */
import type { EasingName } from './types'

/** A function from straight-line progress to eased progress, both nominally in [0, 1]. */
export type EasingFunction = (t: number) => number

/**
 * `t` limited to [0, 1]. Written so that NaN falls through to 0: every comparison with NaN is false, so
 * `t > 0` is false and the result is 0.
 */
function clamp01(t: number): number {
  return t > 0 ? (t < 1 ? t : 1) : 0
}

function linear(t: number): number {
  return clamp01(t)
}

function easeIn(t: number): number {
  const x = clamp01(t)
  return x * x * x
}

function easeOut(t: number): number {
  const remaining = 1 - clamp01(t)
  return 1 - remaining * remaining * remaining
}

function easeInOut(t: number): number {
  const x = clamp01(t)
  if (x < 0.5) return 4 * x * x * x
  const remaining = 2 - 2 * x
  return 1 - (remaining * remaining * remaining) / 2
}

function hold(t: number): number {
  return clamp01(t) < 1 ? 0 : 1
}

/** Every easing, by the name stored in the project. Typed so adding a name to `EasingName` fails to compile until it is added here. */
export const EASINGS: Readonly<Record<EasingName, EasingFunction>> = {
  linear,
  easeIn,
  easeOut,
  easeInOut,
  hold,
}
