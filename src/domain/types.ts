/**
 * Motion Studio data model.
 *
 * This file is plain TypeScript: no React, no Zustand, no browser APIs.
 * Everything in `src/domain/` follows that rule so a future backend or MCP
 * server can import it without pulling in any UI code.
 *
 * ── DATA CONVENTIONS (the single source of truth; docs/DATA_MODEL.md repeats them) ──
 *
 * COORDINATE SYSTEM
 *   Origin (0, 0) is the TOP-LEFT corner of the canvas. +x points right and
 *   +y points DOWN (the same as the browser). All elements share this one space.
 *
 * POSITION & SIZE UNITS
 *   `x`, `y`, `width`, `height` are in CSS pixels, relative to the canvas.
 *   (x, y) is the top-left corner of the element's UNROTATED box.
 *
 * ROTATION
 *   `rotation` is in DEGREES, positive = CLOCKWISE (the CSS convention).
 *   It is applied around the element's centre.
 *
 * TRANSFORM ORDER AND ORIGIN
 *   Every element is drawn at left:0; top:0 and moved purely with transforms:
 *       transform: translate(x, y) rotate(rotation)      [future: ... scale(scale)]
 *       transform-origin: 50% 50%                         (the element's centre)
 *   Transforms apply right-to-left on the element: it is first rotated/scaled
 *   about its own centre, then translated. The planned full order is
 *   translate → rotate → scale, which is also the order GSAP uses.
 *
 * OPACITY
 *   `opacity` is a number from 0 (invisible) to 1 (fully visible). The UI may
 *   show it as 0–100 %, but it is always STORED as 0–1.
 *
 * STACKING ORDER
 *   The order of `MotionProject.elements` IS the stacking order:
 *   index 0 is at the BACK, the last item is at the FRONT.
 *   (The layers panel lists them in reverse so the top layer is first.)
 *
 * FUTURE ANIMATION VALUES (not implemented in Phase 1, fixed now so data stays consistent)
 *   Time is stored in MILLISECONDS internally.
 *   `scale` is a multiplier where 1 means "original size" (0.5 = half, 2 = double).
 */

export type ElementType = 'text' | 'rectangle' | 'circle' | 'button'

/** Visual styling that is not part of the geometry. */
export interface ElementStyle {
  /** CSS colour: `#rrggbb` or `transparent`. */
  backgroundColor: string
  /** Text colour (`#rrggbb`). Only visible on `text` and `button` elements. */
  color: string
  /**
   * Corner radius in pixels. Ignored for `circle`, which is always drawn
   * fully round (the renderer uses 50 %).
   */
  borderRadius: number
  /** Font size in pixels. */
  fontSize: number
  /** CSS font weight, 100–900. */
  fontWeight: number
}

export interface CanvasElement {
  /** Stable unique id (UUID). Never changes and is never reused. */
  id: string
  type: ElementType
  /** Human-readable layer name, e.g. "Rectangle 2". */
  name: string

  /** Left edge of the unrotated box, px, relative to the canvas. */
  x: number
  /** Top edge of the unrotated box, px, relative to the canvas. */
  y: number
  width: number
  height: number
  /** Degrees, clockwise. */
  rotation: number
  /** 0 (invisible) to 1 (opaque). */
  opacity: number

  /** Visible label. Present for `text` and `button`, absent otherwise. */
  text?: string
  style: ElementStyle
}

export interface CanvasSettings {
  /** px */
  width: number
  /** px */
  height: number
  backgroundColor: string
}

export interface MotionProject {
  /** Lets us migrate saved projects when this shape changes. */
  schemaVersion: 1
  id: string
  name: string
  canvas: CanvasSettings
  /** Back → front. See "STACKING ORDER" above. */
  elements: CanvasElement[]
}
