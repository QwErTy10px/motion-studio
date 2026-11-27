/**
 * Deleting elements: the Delete button, the Delete / Backspace keys, and the rule that
 * the keys must never fire while the user is typing.
 */
import { addElement, canvasEl } from '../lib.mjs'

export const title = 'Deletion and shortcuts'

const layerCount = (page) => page.locator('[data-testid^="layer-"]').count()
const elementCount = (page) => page.locator('[data-testid^="canvas-element-"]').count()
const handlesCount = (page) => page.locator('.moveable-control-box').count()
const hasSelection = async (page) => (await page.locator('[data-testid^="canvas-element-"][data-selected="true"]').count()) > 0

export async function run({ open, check }) {
  const page = await open()

  // ── Delete key ────────────────────────────────────────────────────────
  await addElement(page, 'rectangle')
  await page.keyboard.press('Delete')
  check('Delete removes the selected element from the canvas and layers', (await elementCount(page)) === 0 && (await layerCount(page)) === 0)
  check('after deleting, handles are gone and nothing is selected', (await handlesCount(page)) === 0 && !(await hasSelection(page)))
  check('after deleting, the panel shows the empty hint', (await page.getByTestId('properties-summary').innerText()).includes('Select an element'))
  check('after deleting the last element the empty canvas hint returns', await page.getByText('Add an element from the toolbox').isVisible())

  // ── Backspace key ─────────────────────────────────────────────────────
  await addElement(page, 'circle')
  await page.keyboard.press('Backspace')
  check('Backspace removes the selected element', (await elementCount(page)) === 0)

  // ── Nothing selected: harmless ────────────────────────────────────────
  await page.keyboard.press('Delete')
  await page.keyboard.press('Backspace')
  check('Delete/Backspace with nothing selected does nothing and does not error', (await elementCount(page)) === 0)

  // ── Only the selected one is deleted, others keep their order ─────────
  const r1 = await addElement(page, 'rectangle')
  const c1 = await addElement(page, 'circle')
  const t1 = await addElement(page, 'text')
  await page.locator('[data-testid^="layer-"]', { hasText: c1 }).click()
  await page.keyboard.press('Delete')
  const remaining = await page.locator('[data-testid^="layer-"] span.truncate').allTextContents()
  check('only the selected element is deleted; the others keep their order', JSON.stringify(remaining) === JSON.stringify([t1, r1]), JSON.stringify(remaining))
  check('deleting one of several clears the selection (nothing highlighted)', !(await hasSelection(page)) && (await page.locator('[data-testid^="layer-"][data-selected="true"]').count()) === 0)

  // ── Keys work when a button has focus (focus is not "typing") ─────────
  await page.locator('[data-testid^="layer-"]', { hasText: t1 }).click() // focus is now on that layer row
  await page.keyboard.press('Delete')
  check('Delete works while a layer row has focus', (await layerCount(page)) === 1)

  // ── Typing in a field: keys edit the text, they never delete ──────────
  await page.locator('[data-testid^="layer-"]', { hasText: r1 }).click()
  const x = page.getByTestId('prop-x')
  await x.click()
  const before = await x.inputValue()
  await page.keyboard.press('End')
  await page.keyboard.press('Backspace')
  check('Backspace inside a field edits the text', (await x.inputValue()) === before.slice(0, -1), `${before} -> ${await x.inputValue()}`)
  check('…and does NOT delete the element', (await elementCount(page)) === 1 && (await canvasEl(page, r1).count()) === 1)

  await x.press('Home')
  await x.press('Delete')
  check('Delete inside a field edits the text and does NOT delete the element', (await elementCount(page)) === 1)

  // Press Backspace until the field is empty (cursor at the end, so every press removes a character):
  // the element must survive.
  await x.press('End')
  for (let i = 0; i < 8; i++) await page.keyboard.press('Backspace')
  check('the field really is empty at this point', (await x.inputValue()) === '')
  check('emptying a field with Backspace keeps the element (it just shows a validation message)', (await elementCount(page)) === 1 && (await page.getByTestId('prop-x-error').count()) === 1)
  await x.press('Escape')

  for (const key of ['width', 'rotation', 'opacity']) {
    const input = page.getByTestId(`prop-${key}`)
    await input.click()
    await input.press('Backspace')
    await input.press('Delete')
  }
  check('Backspace and Delete in every other field never delete the element', (await elementCount(page)) === 1)

  // Modifier combinations are not ours.
  await page.getByTestId('canvas-workspace').click({ position: { x: 20, y: 20 } })
  await canvasEl(page, r1).click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+Backspace')
  check('Ctrl+Backspace does not delete', (await elementCount(page)) === 1)

  // ── Delete button ─────────────────────────────────────────────────────
  const keep = await addElement(page, 'button')
  await page.locator('[data-testid^="layer-"]', { hasText: r1 }).click()
  await page.getByTestId('delete-element').click()
  const afterButton = await page.locator('[data-testid^="layer-"] span.truncate').allTextContents()
  check('the Delete button removes the selected element and keeps the others', JSON.stringify(afterButton) === JSON.stringify([keep]), JSON.stringify(afterButton))
  check('after the button delete: handles gone, nothing selected, panel shows the hint', (await handlesCount(page)) === 0 && !(await hasSelection(page)) && (await page.getByTestId('delete-element').count()) === 0)

  // ── The layer list and canvas agree after several operations ──────────
  for (let i = 0; i < 5; i++) await addElement(page, 'rectangle')
  await page.keyboard.press('Delete')
  await page.keyboard.press('Delete') // second press: nothing selected any more
  check('after repeated Delete presses the layer list and canvas still agree', (await layerCount(page)) === (await elementCount(page)) && (await elementCount(page)) === 5)

  // New elements still work after deletions, and get a fresh selection.
  const fresh = await addElement(page, 'text')
  check('adding after deleting works and selects the new element', (await canvasEl(page, fresh).getAttribute('data-selected')) === 'true' && (await handlesCount(page)) === 1)
  await page.close()
}
