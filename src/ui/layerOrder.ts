/**
 * Layer ordering for the layers panel.
 *
 * Data convention (types.ts): `project.elements` is ordered BACK → FRONT, so the
 * last item is drawn on top. Design tools list layers the other way round, with
 * the top layer first. This function does that reversal in one place, and returns a
 * new array: the project data itself is never reordered by the UI.
 */
import type { CanvasElement } from '../domain/types'

export function layersFrontToBack(elements: readonly CanvasElement[]): CanvasElement[] {
  return [...elements].reverse()
}
