/**
 * Turns one `CanvasElement` into the CSS that draws it.
 *
 * This is a pure function (data in, CSS out), so it can be unit-tested without a browser.
 *
 * It applies the data conventions from `src/domain/types.ts`:
 *   - the element is placed at left:0 / top:0 and moved ONLY with a transform,
 *   - transform = translate(x, y) rotate(rotation) scale(scale), around the element's centre.
 * Keeping position in the transform (not `left`/`top`) is what react-moveable
 * expects in Checkpoint 3, so the data model and the overlay agree.
 */
import type { CSSProperties } from 'react'
import type { CanvasElement } from '../domain/types'

export function elementCss(element: CanvasElement): CSSProperties {
  const { style } = element
  const isCircle = element.type === 'circle'

  return {
    position: 'absolute',
    left: 0,
    top: 0,
    width: element.width,
    height: element.height,
    transform: `translate(${element.x}px, ${element.y}px) rotate(${element.rotation}deg) scale(${element.scale})`,
    transformOrigin: '50% 50%',
    opacity: element.opacity,

    backgroundColor: style.backgroundColor,
    color: style.color,
    // A circle is always fully round, whatever its stored borderRadius (see types.ts).
    borderRadius: isCircle ? '50%' : style.borderRadius,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,

    // Label layout: vertically centred; buttons are also horizontally centred.
    display: 'flex',
    alignItems: 'center',
    justifyContent: element.type === 'button' ? 'center' : 'flex-start',
    boxSizing: 'border-box',
    overflow: 'hidden',
    whiteSpace: 'nowrap',
    userSelect: 'none',
  }
}
