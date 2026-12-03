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
 *       transform: translate(x, y) rotate(rotation) scale(scale)
 *       transform-origin: 50% 50%                         (the element's centre)
 *   Transforms apply right-to-left on the element: it is first scaled and rotated
 *   about its own centre, then translated. The order is translate → rotate → scale,
 *   which is also the order GSAP uses.
 *
 * SCALE
 *   `scale` is a multiplier where 1 means "original size" (0.5 = half, 2 = double). It is a
 *   real element field (added in schema version 2) and can also be animated. It scales the
 *   drawn element about its centre; `width` and `height` stay the unscaled size.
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
 * ANIMATION (schema version 2)
 *   Time is stored in whole MILLISECONDS, measured from the start of the animation (0).
 *   A project has ONE animation: a duration and a list of TRACKS. A track animates one
 *   property of one element (found by the element's id, never by its name) through a list
 *   of KEYFRAMES. A keyframe says "at this time, the property has this value".
 *
 *   Between two keyframes the value is worked out from the two values and the EASING of the
 *   EARLIER keyframe: a keyframe's `easing` describes how the value travels FROM that keyframe
 *   TO the next one. (This is how most animation tools do it.) The last keyframe's easing is
 *   stored but has no next keyframe, so it is not used. Easings never overshoot, so a value
 *   between two valid values is always valid. The calculation is in easing.ts, interpolation.ts and
 *   frame.ts; the data model only stores the names.
 *
 *   While a property has a track, the track decides its value at every time and the element's
 *   own stored value for that property (the "base value") is not used for drawing.
 */

export type ElementType = 'text' | 'rectangle' | 'circle' | 'button'

/** The element properties an animation track can change. Kept as a list so the schema and the UI share it. */
export const ANIMATABLE_PROPERTIES = ['x', 'y', 'rotation', 'scale', 'opacity'] as const
export type AnimatableProperty = (typeof ANIMATABLE_PROPERTIES)[number]

/**
 * How the value travels from a keyframe to the NEXT one. Only names are stored, so a later version
 * can add more (for example a custom curve) without changing existing files.
 *   linear     constant speed
 *   easeIn     starts slowly, speeds up
 *   easeOut    starts quickly, slows down
 *   easeInOut  slow at both ends
 *   hold       keeps this keyframe's value until the next keyframe, then jumps
 */
export const EASING_NAMES = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold'] as const
export type EasingName = (typeof EASING_NAMES)[number]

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
  /** Size multiplier around the centre; 1 is the original size. Added in schema version 2. */
  scale: number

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

/** One point of an animation: at `time`, the property has `value`. */
export interface Keyframe {
  /** Unique within the project. */
  id: string
  /** Whole milliseconds from the start, 0 to the project's duration. */
  time: number
  /** In the property's own unit (px, degrees, a multiplier or 0 to 1). */
  value: number
  /** How the value travels from this keyframe to the next. */
  easing: EasingName
}

/** All the keyframes of ONE property of ONE element. Never empty; strictly ascending by time. */
export interface AnimationTrack {
  /** Unique within the project. */
  id: string
  /** The `id` of the element this track animates. The element must exist. */
  elementId: string
  property: AnimatableProperty
  /** At least one, ascending by `time`, no two at the same time. */
  keyframes: Keyframe[]
}

export interface ProjectAnimation {
  /** Length of the animation in whole milliseconds. */
  durationMs: number
  /** At most one track per element and property. */
  tracks: AnimationTrack[]
}

export interface MotionProject {
  /** Lets us migrate saved projects when this shape changes. */
  schemaVersion: 2
  id: string
  name: string
  canvas: CanvasSettings
  /** Back → front. See "STACKING ORDER" above. */
  elements: CanvasElement[]
  animation: ProjectAnimation
}
