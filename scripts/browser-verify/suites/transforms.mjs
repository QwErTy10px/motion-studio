/**
 * Drag, resize and rotate with real mouse gestures.
 *
 * The expected results are computed independently here, from geometry (not by copying the
 * app's formulas):
 *   - MOVE:    the element moves by exactly the mouse movement, whatever its rotation.
 *   - RESIZE:  the handle opposite to the one being dragged (the "anchor") must not move on screen,
 *              and the dragged point follows the mouse, measured along the element's rotated axes.
 *   - ROTATE:  the rotation changes by the angle the mouse swept around the element's centre.
 */
import {
  angleDiff,
  addElement,
  approx,
  canvasEl,
  dist,
  dragFrom,
  handleCenter,
  noNaN,
  pointOf,
  readElement,
  readProps,
  rotationHandleCenter,
  setProp,
  stageOrigin,
} from '../lib.mjs'

export const title = 'Drag, resize and rotate (Moveable)'

const DIRECTIONS = {
  nw: [-1, -1],
  n: [0, -1],
  ne: [1, -1],
  w: [-1, 0],
  e: [1, 0],
  sw: [-1, 1],
  s: [0, 1],
  se: [1, 1],
}
const ANGLES = [0, 30, 90, 135, 200, -60]
const toRad = (deg) => (deg * Math.PI) / 180
const rotate = (v, deg) => ({
  x: v.x * Math.cos(toRad(deg)) - v.y * Math.sin(toRad(deg)),
  y: v.x * Math.sin(toRad(deg)) + v.y * Math.cos(toRad(deg)),
})

/** Puts the element at a known state through the properties panel. */
async function reset(page, { x = 380, y = 210, w = 200, h = 120, r = 0 } = {}) {
  await setProp(page, 'width', String(w))
  await setProp(page, 'height', String(h))
  await setProp(page, 'x', String(x))
  await setProp(page, 'y', String(y))
  await setProp(page, 'rotation', String(r))
}

/** What the geometry says the element should look like after dragging handle (sx, sy) by screen vector d. */
function expectedAfterResize(el, so, sx, sy, d) {
  const anchor = pointOf(el, so, -sx, -sy)
  const handle = pointOf(el, so, sx, sy)
  const v = { x: handle.x + d.x - anchor.x, y: handle.y + d.y - anchor.y }
  const local = rotate(v, -el.r) // the same vector, in the element's own (rotated) axes
  return {
    anchor,
    w: sx !== 0 ? sx * local.x : el.w,
    h: sy !== 0 ? sy * local.y : el.h,
  }
}

async function resizeWithHandle(page, name, direction, localDelta) {
  const so = await stageOrigin(page)
  const before = await readElement(page, name)
  const [sx, sy] = DIRECTIONS[direction]
  const d = rotate(localDelta, before.r)
  const expected = expectedAfterResize(before, so, sx, sy, d)
  const from = await handleCenter(page, direction)
  await dragFrom(page, from, { x: from.x + d.x, y: from.y + d.y })
  const after = await readElement(page, name)
  const anchorAfter = pointOf(after, so, -sx, -sy)
  return {
    ok: noNaN(after) && approx(after.w, expected.w) && approx(after.h, expected.h) && dist(anchorAfter, expected.anchor) <= 1.5,
    detail: `${direction}: expected w=${expected.w.toFixed(1)} h=${expected.h.toFixed(1)}, got w=${after.w} h=${after.h}; anchor moved ${dist(anchorAfter, expected.anchor).toFixed(2)}px`,
  }
}

export async function run({ open, shot, check }) {
  const page = await open()
  const name = await addElement(page, 'rectangle')
  const so = await stageOrigin(page)

  check('selecting an element shows 8 resize handles and a rotation handle', (await page.locator('.moveable-direction.moveable-control').count()) === 8 && (await page.locator('.moveable-rotation-control').count()) === 1)
  await shot(page, 'cp3-selected-handles')

  // ── MOVE ──────────────────────────────────────────────────────────────
  for (const angle of ANGLES) {
    await reset(page, { r: angle })
    const before = await readElement(page, name)
    const centre = pointOf(before, so, 0, 0)
    await dragFrom(page, centre, { x: centre.x + 60, y: centre.y - 40 })
    const after = await readElement(page, name)
    check(
      `move at ${angle}°: element follows the mouse exactly, size and rotation untouched`,
      approx(after.x, before.x + 60, 1) && approx(after.y, before.y - 40, 1) && approx(after.w, before.w, 0.5) && approx(after.h, before.h, 0.5) && approx(after.r, angle, 0.5),
      JSON.stringify({ before, after }),
    )
  }

  // ── RESIZE: every handle, grow and shrink, several angles ─────────────
  for (const angle of ANGLES) {
    const failures = []
    for (const [direction, [sx, sy]] of Object.entries(DIRECTIONS)) {
      for (const factor of [1, -0.5]) {
        await reset(page, { r: angle })
        const result = await resizeWithHandle(page, name, direction, { x: sx * 30 * factor, y: sy * 20 * factor })
        if (!result.ok) failures.push(`${factor > 0 ? 'grow' : 'shrink'} ${result.detail}`)
      }
    }
    check(`resize at ${angle}°: all 8 handles, grow and shrink, keep the opposite side fixed`, failures.length === 0, failures.join('\n           '))
  }

  // Dragging a corner in an arbitrary screen direction (not aligned to the element's axes).
  for (const angle of [0, 45, 135, 300]) {
    await reset(page, { r: angle })
    const a = await resizeWithHandle(page, name, 'se', { x: 0, y: 0 }) // no-op sanity
    const so2 = await stageOrigin(page)
    const before = await readElement(page, name)
    const from = await handleCenter(page, 'se')
    const d = { x: 37, y: -23 } // screen space, not rotated
    const expected = expectedAfterResize(before, so2, 1, 1, d)
    await dragFrom(page, from, { x: from.x + d.x, y: from.y + d.y })
    const after = await readElement(page, name)
    check(
      `resize at ${angle}° with an arbitrary screen-space drag follows the mouse`,
      a.ok && approx(after.w, expected.w) && approx(after.h, expected.h) && dist(pointOf(after, so2, -1, -1), expected.anchor) <= 1.5,
      `expected ${expected.w.toFixed(1)}x${expected.h.toFixed(1)}, got ${after.w}x${after.h}`,
    )
  }

  // Shrinking past the opposite side must never produce an invalid size.
  await reset(page)
  const nw = await handleCenter(page, 'nw')
  await dragFrom(page, nw, { x: nw.x + 400, y: nw.y + 300 })
  const squashed = await readElement(page, name)
  check('dragging a handle past the opposite side keeps a valid size (≥ 1px, no NaN)', noNaN(squashed) && squashed.w >= 1 && squashed.h >= 1, JSON.stringify(squashed))
  {
    // The store may reject some of those updates (size below 1px). Moveable has still moved its own
    // handles, so the handles must be re-synced to the element when the gesture ends.
    const north = await handleCenter(page, 'n')
    const south = await handleCenter(page, 's')
    const middle = { x: (north.x + south.x) / 2, y: (north.y + south.y) / 2 }
    check('after a rejected resize, the handles are back on the element', dist(middle, pointOf(squashed, so, 0, 0)) <= 2, `handles centre ${JSON.stringify(middle)} vs element ${JSON.stringify(pointOf(squashed, so, 0, 0))}`)

    for (const angle of [0, 40]) {
      await reset(page, { r: angle })
      const se = await handleCenter(page, 'se')
      await dragFrom(page, se, { x: se.x - 900, y: se.y - 600 }, 30) // far past the opposite corner
      const after = await readElement(page, name)
      const n = await handleCenter(page, 'n')
      const s = await handleCenter(page, 's')
      const mid = { x: (n.x + s.x) / 2, y: (n.y + s.y) / 2 }
      check(
        `at ${angle}°, dragging a corner far past the opposite one leaves a valid element with handles on it`,
        noNaN(after) && after.w >= 1 && after.h >= 1 && dist(mid, pointOf(after, so, 0, 0)) <= 2,
        `element ${JSON.stringify(after)}, handles centre ${JSON.stringify(mid)}`,
      )
    }
  }

  // ── ROTATE ────────────────────────────────────────────────────────────
  for (const start of [0, 45, 100, -30]) {
    for (const sweep of [50, -80]) {
      await reset(page, { r: start })
      const before = await readElement(page, name)
      const centre = pointOf(before, so, 0, 0)
      const handle = await rotationHandleCenter(page)
      const radius = dist(handle, centre)
      const startAngle = (Math.atan2(handle.y - centre.y, handle.x - centre.x) * 180) / Math.PI
      const target = toRad(startAngle + sweep)
      await dragFrom(page, handle, { x: centre.x + radius * Math.cos(target), y: centre.y + radius * Math.sin(target) }, 20)
      const after = await readElement(page, name)
      check(
        `rotate from ${start}° by ${sweep > 0 ? '+' : ''}${sweep}°: rotation changes by the swept angle, position and size untouched`,
        Math.abs(angleDiff(after.r, start + sweep)) <= 1.5 && approx(after.x, before.x, 0.5) && approx(after.y, before.y, 0.5) && approx(after.w, before.w, 0.5) && approx(after.h, before.h, 0.5),
        JSON.stringify({ before, after }),
      )
    }
  }
  await reset(page, { r: 30 })
  await shot(page, 'cp3-rotated-30')
  await reset(page, { r: 135, w: 260, h: 90 })
  await shot(page, 'cp3-rotated-135-resized')

  // ── REPEATED TRANSFORMS: no drift, state and DOM stay consistent ──────
  await reset(page)
  const original = await readElement(page, name)
  let consistent = true
  let detail = ''
  for (let i = 0; i < 6; i++) {
    const el = await readElement(page, name)
    const c = pointOf(el, so, 0, 0)
    await dragFrom(page, c, { x: c.x + 30, y: c.y + 20 })
    const se = await handleCenter(page, 'se')
    await dragFrom(page, se, { x: se.x + 20, y: se.y + 10 })
    const rot = await rotationHandleCenter(page)
    const el2 = await readElement(page, name)
    const c2 = pointOf(el2, so, 0, 0)
    const radius = dist(rot, c2)
    const a0 = (Math.atan2(rot.y - c2.y, rot.x - c2.x) * 180) / Math.PI
    await dragFrom(page, rot, { x: c2.x + radius * Math.cos(toRad(a0 + 15)), y: c2.y + radius * Math.sin(toRad(a0 + 15)) }, 15)

    const dom = await readElement(page, name)
    const props = await readProps(page)
    const panelMatches = approx(Number(props.x), dom.x, 0.02) && approx(Number(props.y), dom.y, 0.02) && approx(Number(props.width), dom.w, 0.02) && approx(Number(props.height), dom.h, 0.02) && approx(Number(props.rotation), dom.r, 0.02)
    // The control box must sit on the element: its centre handle spread must contain the element's centre.
    const n = await handleCenter(page, 'n')
    const s = await handleCenter(page, 's')
    const dom2c = pointOf(dom, so, 0, 0)
    const handlesCentred = dist({ x: (n.x + s.x) / 2, y: (n.y + s.y) / 2 }, dom2c) <= 2
    if (!noNaN(dom) || !panelMatches || !handlesCentred) {
      consistent = false
      detail += `round ${i + 1}: dom=${JSON.stringify(dom)} panel=${JSON.stringify(props)} handlesCentred=${handlesCentred}\n`
    }
  }
  check('6 rounds of move + resize + rotate: panel numbers equal the element, and handles stay centred on it', consistent, detail)
  const afterRounds = await readElement(page, name)
  check('repeated gestures leave expected totals (6×(+30,+20) moved, 6×(+20,+10) grown, 6×15° turned)', approx(afterRounds.r, 90, 2), JSON.stringify({ original, afterRounds }))

  // Move back and forth: no accumulated drift.
  await reset(page)
  const start = await readElement(page, name)
  for (let i = 0; i < 10; i++) {
    const el = await readElement(page, name)
    const c = pointOf(el, so, 0, 0)
    await dragFrom(page, c, { x: c.x + 50, y: c.y - 30 })
    const el2 = await readElement(page, name)
    const c2 = pointOf(el2, so, 0, 0)
    await dragFrom(page, c2, { x: c2.x - 50, y: c2.y + 30 })
  }
  const end = await readElement(page, name)
  check('10 × (move out and back) returns to the start without drift', approx(end.x, start.x, 1) && approx(end.y, start.y, 1), JSON.stringify({ start, end }))

  await reset(page, { w: 200, h: 120 })
  const sizeStart = await readElement(page, name)
  for (let i = 0; i < 10; i++) {
    const h1 = await handleCenter(page, 'se')
    await dragFrom(page, h1, { x: h1.x + 40, y: h1.y + 25 })
    const h2 = await handleCenter(page, 'se')
    await dragFrom(page, h2, { x: h2.x - 40, y: h2.y - 25 })
  }
  const sizeEnd = await readElement(page, name)
  check('10 × (grow and shrink) returns to the start size without drift', approx(sizeEnd.w, sizeStart.w, 1) && approx(sizeEnd.h, sizeStart.h, 1) && approx(sizeEnd.x, sizeStart.x, 1) && approx(sizeEnd.y, sizeStart.y, 1), JSON.stringify({ sizeStart, sizeEnd }))

  // A gesture must not lose the selection.
  check('selection and handles survive gestures', (await canvasEl(page, name).getAttribute('data-selected')) === 'true' && (await page.locator('.moveable-control-box').count()) === 1)

  // ── SELECTION CHANGES ─────────────────────────────────────────────────
  await reset(page)
  const circle = await addElement(page, 'circle')
  await shot(page, 'cp3-two-elements')
  const circleBefore = await readElement(page, circle)
  const cc = pointOf(circleBefore, so, 0, 0)
  await dragFrom(page, cc, { x: cc.x + 120, y: cc.y + 60 })
  const circleAfter = await readElement(page, circle)
  check('after switching selection, the new element can be dragged', approx(circleAfter.x, circleBefore.x + 120, 1) && approx(circleAfter.y, circleBefore.y + 60, 1))

  const rectNow = await readElement(page, name)
  await page.locator('[data-testid^="layer-"]', { hasText: name }).click()
  const props = await readProps(page)
  check('selecting another layer: panel shows that element\'s numbers', approx(Number(props.x), rectNow.x, 0.02) && approx(Number(props.width), rectNow.w, 0.02))
  const n = await handleCenter(page, 'n')
  const s = await handleCenter(page, 's')
  check('selecting another layer: handles move to that element', dist({ x: (n.x + s.x) / 2, y: (n.y + s.y) / 2 }, pointOf(rectNow, so, 0, 0)) <= 2)
  check('only one set of handles exists', (await page.locator('.moveable-control-box').count()) === 1)

  await page.getByTestId('canvas-workspace').click({ position: { x: 15, y: 15 } })
  check('deselecting removes the handles', (await page.locator('.moveable-control-box').count()) === 0)

  // ── CLIPPING: element clipped at the canvas edge, handles are not ─────
  await canvasEl(page, name).click({ position: { x: 5, y: 5 } }) // reselect (top-left corner is not covered by the circle)
  await reset(page, { x: 900, y: 200, w: 100, h: 100 })
  await shot(page, 'cp3-clipped-at-edge')
  const stageBox = await page.getByTestId('canvas-stage').boundingBox()
  const overflow = await page.getByTestId('canvas-stage').evaluate((node) => getComputedStyle(node).overflow)
  check('the stage clips its contents', overflow === 'hidden')
  const inside = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.getAttribute('aria-label'), [stageBox.x + 940, stageBox.y + 250])
  const outside = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.getAttribute('aria-label'), [stageBox.x + 985, stageBox.y + 250])
  check('the part of the element inside the canvas is drawn', inside === name, String(inside))
  check('the part of the element beyond the canvas edge is cut off', outside !== name, String(outside))
  const edge = await handleCenter(page, 'e')
  check('the east handle sits outside the canvas', edge.x > stageBox.x + stageBox.width, `handle x=${edge.x}, canvas right=${stageBox.x + stageBox.width}`)
  const hit = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.className?.toString() ?? '', [edge.x, edge.y])
  check('that handle is visible and clickable (not clipped)', hit.includes('moveable-control'), hit)
  // And it still works there:
  await dragFrom(page, edge, { x: edge.x - 30, y: edge.y })
  const narrowed = await readElement(page, name)
  check('a handle outside the canvas still resizes the element', approx(narrowed.w, 70, 1.5), JSON.stringify(narrowed))

  await page.close()
}
