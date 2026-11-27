/**
 * Situations that are easy to get wrong with a scrolling canvas and an absolutely positioned overlay:
 * a scrolled workspace, a resized window, and presses that are not "click on empty canvas".
 */
import { addElement, dist, dragFrom, handleCenter, noNaN, pointOf, readElement, setProp, stageOrigin } from '../lib.mjs'

export const title = 'Robustness: scrolling, resizing and non-canvas presses'

const workspaceBox = (page) => page.getByTestId('canvas-workspace').boundingBox()
const selectedCount = (page) => page.locator('[data-testid^="canvas-element-"][data-selected="true"]').count()

async function handlesCentred(page, name) {
  const el = await readElement(page, name)
  const so = await stageOrigin(page)
  const n = await handleCenter(page, 'n')
  const s = await handleCenter(page, 's')
  return dist({ x: (n.x + s.x) / 2, y: (n.y + s.y) / 2 }, pointOf(el, so, 0, 0)) <= 2
}

export async function run({ open, shot, check }) {
  // ── Scrolled workspace ────────────────────────────────────────────────
  const page = await open({ width: 1100, height: 700 })
  const name = await addElement(page, 'rectangle')
  await page.getByTestId('canvas-workspace').evaluate((node) => {
    node.scrollLeft = 90
    node.scrollTop = 40
  })
  await page.waitForTimeout(100)
  const scrolled = await page.getByTestId('canvas-workspace').evaluate((node) => [node.scrollLeft, node.scrollTop])
  check('the workspace really is scrolled for this test', scrolled[0] > 0, JSON.stringify(scrolled))
  check('scrolled: handles are on the element', await handlesCentred(page, name))

  let so = await stageOrigin(page)
  const before = await readElement(page, name)
  const c = pointOf(before, so, 0, 0)
  await dragFrom(page, c, { x: c.x + 40, y: c.y + 20 })
  const moved = await readElement(page, name)
  check('scrolled: dragging moves the element by exactly the mouse movement', Math.abs(moved.x - before.x - 40) <= 1 && Math.abs(moved.y - before.y - 20) <= 1, JSON.stringify({ before, moved }))

  const se = await handleCenter(page, 'se')
  await dragFrom(page, se, { x: se.x + 30, y: se.y + 20 })
  const grown = await readElement(page, name)
  check('scrolled: resizing follows the mouse', Math.abs(grown.w - moved.w - 30) <= 1.5 && Math.abs(grown.h - moved.h - 20) <= 1.5, JSON.stringify({ moved, grown }))

  await setProp(page, 'rotation', '60')
  check('scrolled and rotated: handles are on the element', await handlesCentred(page, name))
  await shot(page, 'cp4-scrolled-rotated')

  // Scrolling while an element is selected must not detach the handles.
  await page.getByTestId('canvas-workspace').evaluate((node) => {
    node.scrollLeft = 0
    node.scrollTop = 0
  })
  await page.waitForTimeout(100)
  check('after scrolling back, handles are still on the element', await handlesCentred(page, name))

  // ── Window resize while selected ──────────────────────────────────────
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(150)
  check('after enlarging the window, handles are still on the element', await handlesCentred(page, name))
  so = await stageOrigin(page)
  const e1 = await readElement(page, name)
  const c1 = pointOf(e1, so, 0, 0)
  await dragFrom(page, c1, { x: c1.x - 25, y: c1.y + 35 })
  const e2 = await readElement(page, name)
  check('after resizing the window, dragging still works', Math.abs(e2.x - e1.x + 25) <= 1 && Math.abs(e2.y - e1.y - 35) <= 1, JSON.stringify({ e1, e2 }))
  await page.setViewportSize({ width: 1000, height: 640 })
  await page.waitForTimeout(150)
  check('after shrinking the window, handles are still on the element', await handlesCentred(page, name))

  // ── Presses that are not "click on empty canvas" ──────────────────────
  await page.setViewportSize({ width: 1100, height: 700 })
  await page.waitForTimeout(100)
  check('still selected before the press tests', (await selectedCount(page)) === 1)

  const box = await workspaceBox(page)
  const bars = await page.getByTestId('canvas-workspace').evaluate((node) => ({
    horizontal: node.offsetHeight - node.clientHeight,
    vertical: node.offsetWidth - node.clientWidth,
    clientHeight: node.clientHeight,
    clientWidth: node.clientWidth,
  }))
  check('the workspace has scrollbars in this window size', bars.horizontal > 0, JSON.stringify(bars))
  // Aim at the middle of the scrollbar track, and confirm the press really lands on the workspace itself.
  const barPoint = { x: box.x + box.width / 3, y: box.y + bars.clientHeight + bars.horizontal / 2 }
  const hitTarget = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.getAttribute('data-testid'), [barPoint.x, barPoint.y])
  check('the point aimed at is on the scrollbar (it belongs to the workspace)', hitTarget === 'canvas-workspace', String(hitTarget))
  await page.mouse.click(barPoint.x, barPoint.y)
  check('pressing the horizontal scrollbar does not deselect', (await selectedCount(page)) === 1)
  if (bars.vertical > 0) {
    await page.mouse.click(box.x + bars.clientWidth + bars.vertical / 2, box.y + box.height / 3)
    check('pressing the vertical scrollbar does not deselect', (await selectedCount(page)) === 1)
  }

  await page.mouse.click(box.x + 30, box.y + 30, { button: 'right' })
  check('right-click on empty workspace does not deselect', (await selectedCount(page)) === 1)
  // (The middle button is covered by a unit test: in a real browser it starts "autoscroll" and
  // swallows the next click, which makes it unsuitable for an end-to-end check.)
  check('handles are still shown after those presses', (await page.locator('.moveable-control-box').count()) === 1)

  await page.mouse.click(box.x + 30, box.y + 30)
  check('a normal left click on empty workspace still deselects', (await selectedCount(page)) === 0)

  // ── Gestures on an element at the extreme edge of the data range ──────
  await page.getByTestId('layers-list').locator('button').first().click()
  await setProp(page, 'x', '9990')
  const edge = await readElement(page, name)
  const handle = await handleCenter(page, 'se').catch(() => null)
  check('an element at x = 9990 is still valid and selectable', noNaN(edge) && edge.x === 9990 && handle !== null)
  await page.close()
}
