/**
 * Small pure helpers for turning raw gesture numbers into values worth storing.
 *
 * Moveable reports floating-point values such as 380.4999999 or 29.99999998.
 * Rounding to 2 decimals keeps the stored data (and the properties panel) clean, and
 * it does not make gestures drift: Moveable always computes from the values it captured
 * at the START of the gesture, never from what we stored mid-gesture.
 */

/** Rounds to 2 decimal places. */
export function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/** The six geometry values a gesture can change. */
export interface GeometryPatch {
  x?: number
  y?: number
  width?: number
  height?: number
  rotation?: number
}

/**
 * Rounds every value in a patch. Keys that are not present stay absent, so the patch
 * can never accidentally overwrite a property the gesture did not touch.
 */
export function roundGeometryPatch(patch: GeometryPatch): GeometryPatch {
  const rounded: GeometryPatch = {}
  if (patch.x !== undefined) rounded.x = round2(patch.x)
  if (patch.y !== undefined) rounded.y = round2(patch.y)
  if (patch.width !== undefined) rounded.width = round2(patch.width)
  if (patch.height !== undefined) rounded.height = round2(patch.height)
  if (patch.rotation !== undefined) rounded.rotation = round2(patch.rotation)
  return rounded
}
