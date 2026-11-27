/**
 * Produces the screenshots kept in docs/images/ (for documentation and for the project page).
 *
 *   npm run screenshots
 *
 * This is not a test: it only builds a representative scene through the real UI and saves images.
 * It runs only when asked for by name (see OPT_IN in run.mjs), so normal verification never
 * rewrites these tracked files. Re-run it after a visual change and commit the new images.
 */
import { addElement, setProp } from '../lib.mjs'

export const title = 'Screenshots for the docs'

/** Builds the scene by adding elements from the toolbox and placing them with the properties panel. */
async function place(page, type, { x, y, w, h, r = 0 }) {
  const name = await addElement(page, type)
  await setProp(page, 'width', String(w))
  await setProp(page, 'height', String(h))
  await setProp(page, 'x', String(x))
  await setProp(page, 'y', String(y))
  if (r !== 0) await setProp(page, 'rotation', String(r))
  return name
}

export async function run({ open, shot, check }) {
  const page = await open({ width: 1440, height: 900 })

  await place(page, 'rectangle', { x: 70, y: 60, w: 560, h: 330 })
  const circle = await place(page, 'circle', { x: 560, y: 250, w: 210, h: 210 })
  await place(page, 'text', { x: 110, y: 100, w: 300, h: 60 })
  await place(page, 'button', { x: 120, y: 420, w: 220, h: 56 })
  const tilted = await place(page, 'rectangle', { x: 660, y: 90, w: 240, h: 130, r: -12 })

  await page.locator('[data-testid^="layer-"]', { hasText: tilted }).click()
  await page.mouse.move(700, 880) // park the pointer away from the UI so no hover state shows
  await page.waitForTimeout(400) // let the colour transitions finish, or the shot catches them mid-fade
  await shot(page, 'editor-multiple-elements-selected', true)
  check('saved docs/images/editor-multiple-elements-selected.png (5 elements, a rotated one selected)', (await page.locator('[data-testid^="canvas-element-"]').count()) === 5)

  await page.locator('[data-testid^="layer-"]', { hasText: circle }).click()
  await page.mouse.move(700, 880)
  await page.waitForTimeout(400)
  await shot(page, 'editor-circle-selected', true)
  check('saved docs/images/editor-circle-selected.png', true)

  await page.getByTestId('prop-x').fill('abc')
  await page.waitForTimeout(400)
  await shot(page, 'editor-validation-error', true)
  check('saved docs/images/editor-validation-error.png', true)
  await page.close()
}
