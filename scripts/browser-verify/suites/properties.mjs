/**
 * The properties panel: valid edits, two-way sync with the canvas, and invalid input handling.
 */
import {
  addElement,
  approx,
  canvasEl,
  dist,
  dragFrom,
  handleCenter,
  pointOf,
  readElement,
  readProps,
  stageOrigin,
} from '../lib.mjs'

export const title = 'Properties panel'

const error = (page, key) => page.getByTestId(`prop-${key}-error`)

export async function run({ open, shot, check }) {
  const page = await open()
  const name = await addElement(page, 'rectangle')
  const so = await stageOrigin(page)

  // ── Display ───────────────────────────────────────────────────────────
  const initial = await readProps(page)
  check('panel shows the six values of the selected element', JSON.stringify(initial) === JSON.stringify({ x: '380', y: '210', width: '200', height: '120', rotation: '0', opacity: '100' }), JSON.stringify(initial))
  check('panel shows the element name (Name field) and type', (await page.getByTestId('prop-name').inputValue()) === name && (await page.getByTestId('properties-summary').innerText()).includes('Type: Rectangle'))

  // ── Valid edits move the element, and its handles follow ──────────────
  const type = async (key, text) => {
    const input = page.getByTestId(`prop-${key}`)
    await input.fill(text)
  }
  const handlesOnElement = async () => {
    const el = await readElement(page, name)
    const north = await handleCenter(page, 'n')
    const south = await handleCenter(page, 's')
    return dist({ x: (north.x + south.x) / 2, y: (north.y + south.y) / 2 }, pointOf(el, so, 0, 0)) <= 2
  }

  await type('x', '123')
  let el = await readElement(page, name)
  check('typing X moves the element immediately (no Enter needed)', el.x === 123, JSON.stringify(el))
  check('handles follow a typed X', await handlesOnElement())

  await type('y', '45.5')
  el = await readElement(page, name)
  check('typing Y (decimal) moves the element', el.y === 45.5)
  await type('width', '300')
  await type('height', '80')
  el = await readElement(page, name)
  check('typing width and height resizes the element', el.w === 300 && el.h === 80, JSON.stringify(el))
  check('handles follow typed size', await handlesOnElement())
  await type('rotation', '45')
  el = await readElement(page, name)
  check('typing rotation rotates the element', el.r === 45)
  check('handles follow typed rotation (and stay centred on the element)', await handlesOnElement())
  const rotatedBox = await handleCenter(page, 'se')
  const expectedSe = pointOf(el, so, 1, 1)
  check('the rotated south-east handle sits on the rotated corner', dist(rotatedBox, expectedSe) <= 2, `${JSON.stringify(rotatedBox)} vs ${JSON.stringify(expectedSe)}`)
  await type('opacity', '40')
  el = await readElement(page, name)
  check('typing opacity as 40 % stores 0.4 and dims the element', el.opacity === 0.4, String(el.opacity))
  await page.getByTestId('prop-opacity').press('Enter')
  check('after Enter the field shows the stored value again', (await page.getByTestId('prop-opacity').inputValue()) === '40')
  await shot(page, 'cp3-properties-edited')

  await type('rotation', '-450')
  check('negative multi-turn rotation is accepted', (await readElement(page, name)).r === -450)
  await type('x', '-40')
  check('negative position is accepted (partly off-canvas)', (await readElement(page, name)).x === -40)

  // ── Draft text is not rewritten while typing ──────────────────────────
  await type('x', '12.')
  check('while typing "12." the field keeps exactly "12."', (await page.getByTestId('prop-x').inputValue()) === '12.')
  check('"12." is valid and was applied', (await readElement(page, name)).x === 12)
  await page.getByTestId('prop-x').press('Enter')
  check('after leaving, the field is formatted as "12"', (await page.getByTestId('prop-x').inputValue()) === '12')

  // ── Two-way: canvas gestures update the panel ─────────────────────────
  await type('rotation', '0')
  await type('width', '200')
  await type('height', '120')
  await type('x', '380')
  await type('y', '210')
  await page.getByTestId('prop-y').press('Enter')
  const c = pointOf(await readElement(page, name), so, 0, 0)
  await dragFrom(page, c, { x: c.x + 77, y: c.y + 33 })
  let props = await readProps(page)
  const dom = await readElement(page, name)
  check('dragging on the canvas updates X and Y in the panel', approx(Number(props.x), 457, 1) && approx(Number(props.y), 243, 1) && Number(props.x) === dom.x && Number(props.y) === dom.y, JSON.stringify(props))
  const se = await handleCenter(page, 'se')
  await dragFrom(page, se, { x: se.x + 40, y: se.y + 20 })
  props = await readProps(page)
  check('resizing on the canvas updates width and height in the panel', approx(Number(props.width), 240, 1) && approx(Number(props.height), 140, 1), JSON.stringify(props))

  // ── Invalid input ─────────────────────────────────────────────────────
  const stableBefore = await readElement(page, name)
  const invalidCases = [
    ['x', 'abc', 'X must be a number'],
    ['x', '', 'X must be a number'],
    ['x', '-', 'X must be a number'],
    ['y', '1e3', 'Y must be a number'],
    ['y', '1,5', 'Y must be a number'],
    ['width', '0', 'Width must be at least 1'],
    ['width', '-5', 'Width must be at least 1'],
    ['height', '10001', 'Height must be at most 10000'],
    ['x', '10001', 'X must be at most 10000'],
    ['rotation', '99999', 'Rotation must be at most 3600'],
    ['opacity', '101', 'Opacity must be between 0 and 100%'],
    ['opacity', '-1', 'Opacity must be between 0 and 100%'],
  ]
  for (const [key, text, message] of invalidCases) {
    await type(key, text)
    const shown = await error(page, key).innerText().catch(() => '(no message)')
    const invalidFlag = await page.getByTestId(`prop-${key}`).getAttribute('aria-invalid')
    const alertRole = await error(page, key).getAttribute('role').catch(() => null)
    const after = await readElement(page, name)
    check(
      `invalid ${key} = ${JSON.stringify(text)}: shows "${message}", marks the field, and leaves the element unchanged`,
      shown === message && invalidFlag === 'true' && alertRole === 'alert' && JSON.stringify(after) === JSON.stringify(stableBefore),
      `message=${JSON.stringify(shown)} aria-invalid=${invalidFlag} role=${alertRole} changed=${JSON.stringify(after) !== JSON.stringify(stableBefore)}`,
    )
    await page.getByTestId(`prop-${key}`).blur()
  }
  await page.getByTestId('prop-x').fill('abc')
  await page.waitForTimeout(400) // the border colour fades in (CSS transition); wait for the final colour
  await shot(page, 'cp3-invalid-input')
  const borderColour = await page.getByTestId('prop-x').evaluate((node) => getComputedStyle(node).borderTopColor)
  check('an invalid field has a red border', /248,\s*113,\s*113|rgb\(248, 113, 113\)/.test(borderColour) || borderColour.includes('248'), borderColour)

  await page.getByTestId('prop-x').blur()
  check('leaving an invalid field restores the stored value', (await page.getByTestId('prop-x').inputValue()) === String(stableBefore.x))
  check('leaving an invalid field clears the message', (await page.getByTestId('prop-x-error').count()) === 0)

  await type('x', '5000')
  await type('x', 'zzz')
  check('invalid after valid: the last valid value stays applied', (await readElement(page, name)).x === 5000)
  await type('x', '300')
  check('typing a valid value after an invalid one clears the message and applies it', (await page.getByTestId('prop-x-error').count()) === 0 && (await readElement(page, name)).x === 300)

  await type('y', 'nope')
  await page.getByTestId('prop-y').press('Escape')
  check('Escape discards the draft and clears the message', (await page.getByTestId('prop-y-error').count()) === 0 && (await page.getByTestId('prop-y').inputValue()) === String((await readElement(page, name)).y))

  // ── Selection change discards drafts and errors ───────────────────────
  const other = await addElement(page, 'circle')
  await page.locator('[data-testid^="layer-"]', { hasText: name }).click()
  await type('x', 'bad')
  check('error is visible before switching', (await page.getByTestId('prop-x-error').count()) === 1)
  await page.locator('[data-testid^="layer-"]', { hasText: other }).click()
  check('switching selection clears the error', (await page.getByTestId('prop-x-error').count()) === 0)
  const otherEl = await readElement(page, other)
  props = await readProps(page)
  check('switching selection shows the other element\'s values', Number(props.x) === otherEl.x && Number(props.width) === otherEl.w, JSON.stringify(props))
  await page.locator('[data-testid^="layer-"]', { hasText: name }).click()
  check('the first element was not changed by the discarded draft', (await readElement(page, name)).x === 300)

  // ── Editing never changes other elements ──────────────────────────────
  const otherBefore = await readElement(page, other)
  await type('x', '111')
  check('editing one element leaves the other untouched', JSON.stringify(await readElement(page, other)) === JSON.stringify(otherBefore))

  // ── Scale (schema version 2) ──────────────────────────────────────────
  await page.locator('[data-testid^="layer-"]', { hasText: name }).click()
  const resizeHandles = () => page.locator('.moveable-direction.moveable-control').count()
  check('the panel has a Scale field, showing 1 for an element that was never scaled', (await page.getByTestId('prop-scale').inputValue()) === '1')
  check('an unscaled element has its 8 resize handles', (await resizeHandles()) === 8)
  const plain = await canvasEl(page, name).boundingBox()
  const plainStored = await readElement(page, name)
  await type('scale', '2')
  const doubled = await canvasEl(page, name).boundingBox()
  check('Scale 2 draws the element twice as large', approx(doubled.width, plain.width * 2, 2) && approx(doubled.height, plain.height * 2, 2), `${plain.width} -> ${doubled.width}`)
  check('it grows about its centre (the centre does not move)', approx(doubled.x + doubled.width / 2, plain.x + plain.width / 2, 2) && approx(doubled.y + doubled.height / 2, plain.y + plain.height / 2, 2))
  const scaledStored = await readElement(page, name)
  check('width, height and position are unchanged: scale is a separate value', scaledStored.w === plainStored.w && scaledStored.h === plainStored.h && scaledStored.x === plainStored.x && scaledStored.y === plainStored.y)
  check('while scaled, the resize handles are hidden but the rotation handle stays', (await resizeHandles()) === 0 && (await page.locator('.moveable-rotation-control').count()) === 1)
  await type('scale', '0')
  check('Scale 0 is refused with the domain message, and the element keeps its last valid scale', (await error(page, 'scale').innerText()) === 'Scale must be at least 0.01' && approx((await canvasEl(page, name).boundingBox()).width, plain.width * 2, 2))
  await type('scale', '1000')
  check('Scale 1000 is refused as too large', (await error(page, 'scale').innerText()) === 'Scale must be at most 100')
  await type('scale', '1')
  check('back to 1: the resize handles return and the size is as before', (await resizeHandles()) === 8 && approx((await canvasEl(page, name).boundingBox()).width, plain.width, 2))
  await page.close()
}
