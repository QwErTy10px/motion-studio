/**
 * Scale (schema version 2) with the existing interactions: selecting, moving, rotating and resizing.
 *
 * `scale` is drawn about the element's centre as the last part of the transform, so a scaled element's
 * visible box is `scale × width` by `scale × height`, centred where the unscaled box was. These checks
 * compute the expected geometry independently (from that definition, not from the app's code) and use
 * real mouse gestures:
 *   - the selection box and rotation handle sit on the VISIBLE (scaled) box;
 *   - the visible (scaled) area, not the unscaled box, is what can be clicked and dragged;
 *   - a move changes only x and y by the mouse movement; a rotation changes only the angle, about the same centre;
 *   - resize handles are hidden while the scale is not 1 (a documented limitation, ROADMAP L-30), and come
 *     back, working exactly as before, when it is 1 again;
 *   - width and height always show the UNSCALED size in the panel;
 *   - a scale edit and a drag of a scaled element are one undo step each, Escape cancels a drag, and the
 *     scale survives a reload.
 */
import {
  addElement,
  angleDiff,
  approx,
  canvasEl,
  dist,
  dragFrom,
  handleCenter,
  pointOf,
  readElement,
  rotationHandleCenter,
  setProp,
  stageOrigin,
} from '../lib.mjs'

export const title = 'Scale: selection, move, rotate and resize of scaled elements'

const toRad = (deg) => (deg * Math.PI) / 180
const readScale = (page, name) => canvasEl(page, name).evaluate((node) => Number(/scale\((-?[\d.e+-]+)\)/.exec(node.style.transform)?.[1]))
const resizeHandleCount = (page) => page.locator('.moveable-direction.moveable-control').count()
const isSelected = (page, name) => page.locator('[data-testid^="layer-"]', { hasText: name }).first().getAttribute('data-selected').then((value) => value === 'true')
const waitSaved = (page) => page.waitForSelector('[data-testid="save-status"][data-status="saved"]', { timeout: 8000 })

/**
 * The element as the user sees it: width and height multiplied by the scale, about the SAME centre. (x and y are the
 * top-left of the unscaled box, so they move by half of the size that was added or removed.)
 */
const visible = (el, scale) => ({ ...el, x: el.x + (el.w * (1 - scale)) / 2, y: el.y + (el.h * (1 - scale)) / 2, w: el.w * scale, h: el.h * scale })

export async function run({ open, shot, check }) {
  const page = await open()
  const name = await addElement(page, 'rectangle')
  const so = await stageOrigin(page)

  /** Puts the element back to a known state: 200 x 120 at (380, 210), the given rotation and scale. */
  const reset = async ({ r = 0, s = 1 } = {}) => {
    await setProp(page, 'scale', '1')
    await setProp(page, 'x', '380')
    await setProp(page, 'y', '210')
    await setProp(page, 'width', '200')
    await setProp(page, 'height', '120')
    await setProp(page, 'rotation', String(r))
    if (s !== 1) await setProp(page, 'scale', String(s))
  }

  // The rotation handle sits a fixed distance beyond the top edge of the box. Measure that distance on an
  // unscaled, unrotated element, then expect it beyond the top edge of the SCALED box.
  await reset()
  const centre0 = pointOf(await readElement(page, name), so, 0, 0)
  const handle0 = await rotationHandleCenter(page)
  const handleGap = dist(handle0, centre0) - 120 / 2
  check('an unscaled element has its 8 resize handles and one rotation handle', (await resizeHandleCount(page)) === 8 && handle0.y < centre0.y, `gap ${handleGap.toFixed(1)}`)

  for (const scale of [0.5, 2, 3]) {
    for (const angle of [0, 30, 135]) {
      const label = `scale ${scale} at ${angle}°`
      await reset({ r: angle, s: scale })
      const el = await readElement(page, name)
      const shown = visible(el, scale)
      const centre = pointOf(el, so, 0, 0)

      // ── Drawn size ──
      const box = await canvasEl(page, name).boundingBox()
      const sin = Math.abs(Math.sin(toRad(angle)))
      const cos = Math.abs(Math.cos(toRad(angle)))
      const expectedWidth = shown.w * cos + shown.h * sin
      const expectedHeight = shown.w * sin + shown.h * cos
      check(
        `${label}: the element is drawn ${scale} times as large about its centre`,
        approx(box.width, expectedWidth, 2) && approx(box.height, expectedHeight, 2) && approx(box.x + box.width / 2, centre.x, 2) && approx(box.y + box.height / 2, centre.y, 2),
        JSON.stringify({ box, expectedWidth, expectedHeight, centre }),
      )
      check(`${label}: stored size is unchanged (the panel shows the UNSCALED width and height)`, (await page.getByTestId('prop-width').inputValue()) === '200' && (await page.getByTestId('prop-height').inputValue()) === '120' && el.w === 200 && el.h === 120)

      // ── Handles on the visible box ──
      const handle = await rotationHandleCenter(page)
      const up = { x: Math.sin(toRad(angle)), y: -Math.cos(toRad(angle)) }
      const expectedHandle = { x: centre.x + up.x * (shown.h / 2 + handleGap), y: centre.y + up.y * (shown.h / 2 + handleGap) }
      check(`${label}: the rotation handle sits beyond the top of the visible box`, dist(handle, expectedHandle) <= 2.5, `${JSON.stringify(handle)} vs ${JSON.stringify(expectedHandle)}`)
      check(`${label}: no resize handles are shown`, (await resizeHandleCount(page)) === 0)

      // ── Selection: the visible area is what can be clicked ──
      await page.mouse.click(so.x + 8, so.y + 8) // empty canvas: deselect
      check(`${label}: clicking empty canvas deselects`, !(await isSelected(page, name)))
      const inside = pointOf(visible(el, scale), so, 0.8, 0.5) // 80% of the way to the visible right edge, halfway to the bottom
      await page.mouse.click(inside.x, inside.y)
      check(`${label}: a click inside the visible box selects it${scale > 1 ? ' (even outside the unscaled box)' : ''}`, await isSelected(page, name))
      if (scale < 1) {
        await page.mouse.click(so.x + 8, so.y + 8)
        const outsideVisible = pointOf(el, so, 0.9, 0) // inside the UNSCALED box, outside the half-size visible one
        await page.mouse.click(outsideVisible.x, outsideVisible.y)
        check(`${label}: a click in the unscaled box but outside the visible one does not select it`, !(await isSelected(page, name)))
        await page.locator('[data-testid^="layer-"]', { hasText: name }).first().click()
      }
      if (!(await isSelected(page, name))) await page.locator('[data-testid^="layer-"]', { hasText: name }).first().click()

      // ── Move: grab the element at the edge of the VISIBLE box ──
      const before = await readElement(page, name)
      const grab = pointOf(visible(before, scale), so, 0.7, 0.3)
      await dragFrom(page, grab, { x: grab.x + 60, y: grab.y - 40 })
      const moved = await readElement(page, name)
      check(
        `${label}: dragging moves x and y by exactly the mouse movement, and nothing else changes`,
        approx(moved.x, before.x + 60, 1) && approx(moved.y, before.y - 40, 1) && moved.w === 200 && moved.h === 120 && approx(moved.r, angle, 0.5) && (await readScale(page, name)) === scale,
        JSON.stringify({ before, moved }),
      )
      check(`${label}: the rotation handle follows the moved element`, dist(await rotationHandleCenter(page), { x: expectedHandle.x + 60, y: expectedHandle.y - 40 }) <= 3)

      // ── Rotate by the handle: angle changes by the swept angle, about the same centre ──
      await reset({ r: angle, s: scale })
      const start = await readElement(page, name)
      const startCentre = pointOf(start, so, 0, 0)
      const grabbed = await rotationHandleCenter(page)
      const radius = dist(grabbed, startCentre)
      const startAngle = (Math.atan2(grabbed.y - startCentre.y, grabbed.x - startCentre.x) * 180) / Math.PI
      for (const sweep of [50, -80]) {
        await reset({ r: angle, s: scale })
        const h = await rotationHandleCenter(page)
        const target = toRad(startAngle + sweep)
        await dragFrom(page, h, { x: startCentre.x + radius * Math.cos(target), y: startCentre.y + radius * Math.sin(target) }, 20)
        const after = await readElement(page, name)
        check(
          `${label}: rotating by the handle by ${sweep > 0 ? '+' : ''}${sweep}° turns it by the swept angle about the same centre`,
          Math.abs(angleDiff(after.r, angle + sweep)) <= 1.5 && approx(after.x, start.x, 0.5) && approx(after.y, start.y, 0.5) && after.w === 200 && after.h === 120 && (await readScale(page, name)) === scale,
          JSON.stringify({ start, after }),
        )
      }
    }
  }

  // ── Resize handles are not offered while scaled; the element does not change size ──
  await reset({ s: 2 })
  const scaledBefore = await readElement(page, name)
  // Grab well inside the corner: the corners are rounded (8 px, 16 px when scaled), and a press on the rounded-off
  // corner itself hits the empty canvas, which is correct behaviour and not what is being tested here.
  const corner = pointOf(visible(scaledBefore, 2), so, 0.9, 0.85)
  await dragFrom(page, corner, { x: corner.x + 40, y: corner.y + 30 })
  const scaledAfter = await readElement(page, name)
  check('scale 2: dragging at a corner of the visible box moves the element and cannot resize it (width, height and scale are unchanged)', scaledAfter.w === 200 && scaledAfter.h === 120 && approx(scaledAfter.x, scaledBefore.x + 40, 1) && approx(scaledAfter.y, scaledBefore.y + 30, 1) && (await readScale(page, name)) === 2, JSON.stringify(scaledAfter))

  // ── Back to 1: resize works exactly as for any unscaled element ──
  await setProp(page, 'scale', '1')
  await setProp(page, 'x', '380')
  await setProp(page, 'y', '210')
  check('back at scale 1 the 8 resize handles return', (await resizeHandleCount(page)) === 8)
  const east = await handleCenter(page, 'e')
  await dragFrom(page, east, { x: east.x + 30, y: east.y })
  const resized = await readElement(page, name)
  check('and dragging the east handle by 30 px makes it 30 px wider, with the west side fixed', approx(resized.w, 230, 1) && approx(resized.x, 380, 1) && approx(resized.h, 120, 0.5), JSON.stringify(resized))

  // ── Escape cancels a drag of a scaled element ──
  await reset({ s: 2 })
  const beforeEscape = await readElement(page, name)
  const grabEscape = pointOf(visible(beforeEscape, 2), so, 0.6, 0.2)
  await page.mouse.move(grabEscape.x, grabEscape.y)
  await page.mouse.down()
  await page.mouse.move(grabEscape.x + 80, grabEscape.y + 50, { steps: 8 })
  const during = await readElement(page, name)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  const afterEscape = await readElement(page, name)
  check('Escape during a drag of a scaled element puts it back', Math.abs(during.x - beforeEscape.x) > 40 && approx(afterEscape.x, beforeEscape.x, 0.5) && approx(afterEscape.y, beforeEscape.y, 0.5) && (await readScale(page, name)) === 2, JSON.stringify({ beforeEscape, during, afterEscape }))

  // ── Undo and redo ──
  await reset()
  await setProp(page, 'scale', '2.5')
  check('setting a scale draws it', (await readScale(page, name)) === 2.5 && (await resizeHandleCount(page)) === 0)
  await page.getByTestId('undo-button').click()
  check('Undo reverts the scale edit in one step: scale 1, resize handles back', (await readScale(page, name)) === 1 && (await resizeHandleCount(page)) === 8 && (await page.getByTestId('prop-scale').inputValue()) === '1')
  await page.getByTestId('redo-button').click()
  check('Redo brings the scale back and hides the resize handles again', (await readScale(page, name)) === 2.5 && (await resizeHandleCount(page)) === 0)
  const centreScaled = pointOf(await readElement(page, name), so, 0, 0)
  const preDrag = await readElement(page, name)
  await dragFrom(page, centreScaled, { x: centreScaled.x + 70, y: centreScaled.y + 20 })
  await page.getByTestId('undo-button').click()
  const undone = await readElement(page, name)
  check('one drag of a scaled element is one undo step, and it keeps the scale', approx(undone.x, preDrag.x, 0.5) && approx(undone.y, preDrag.y, 0.5) && (await readScale(page, name)) === 2.5)

  // ── Selection switching and the panel ──
  const other = await addElement(page, 'circle')
  check('a different element has its own scale (1) and its own handles', (await page.getByTestId('prop-scale').inputValue()) === '1' && (await resizeHandleCount(page)) === 8)
  await page.locator('[data-testid^="layer-"]', { hasText: name }).first().click()
  check('selecting the scaled element again shows its scale and hides its resize handles', (await page.getByTestId('prop-scale').inputValue()) === '2.5' && (await resizeHandleCount(page)) === 0)
  check('the other element was not scaled', (await readScale(page, other)) === 1)
  await shot(page, 'scale-selected-scaled')

  // ── Saved and restored ──
  await waitSaved(page)
  await page.reload()
  await page.waitForSelector('[data-testid="save-status"]:not([data-status="loading"])')
  check('the scale survives a reload', (await readScale(page, name)) === 2.5 && (await readScale(page, other)) === 1)
  const stored = await page.evaluate(
    async () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('motion-studio')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const all = request.result.transaction('projects').objectStore('projects').getAll()
          all.onsuccess = () => resolve(all.result)
        }
      }),
  )
  check('and is stored as a number in the saved project (schema version 2)', stored.some((record) => record.project.schemaVersion === 2 && record.project.elements.some((e) => e.scale === 2.5)))

  await page.close()
}
