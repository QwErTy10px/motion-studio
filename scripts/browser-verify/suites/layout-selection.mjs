/**
 * Editor layout, rendering, selection (canvas ↔ layers sync), page fit and text contrast.
 * Carries over the Checkpoint 2 browser checks and adds the Checkpoint 3 layout checks.
 */
import { addElement, canvasEl, readElement, stageOrigin } from '../lib.mjs'

export const title = 'Layout, rendering and selection'

/** WCAG contrast ratio between two [r,g,b] colours. */
function contrast(a, b) {
  const lum = ([r, g, bl]) => {
    const [x, y, z] = [r, g, bl].map((v) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * x + 0.7152 * y + 0.0722 * z
  }
  const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (hi + 0.05) / (lo + 0.05)
}

/** Text colour of an element and the first opaque background colour behind it. */
async function colours(locator) {
  return locator.evaluate((node) => {
    const parse = (value) => value.match(/[\d.]+/g).map(Number)
    const fg = parse(getComputedStyle(node).color)
    let bgNode = node
    let bg = null
    while (bgNode && !bg) {
      const colour = getComputedStyle(bgNode).backgroundColor
      const parts = parse(colour)
      if (parts.length < 4 || parts[3] > 0.99) {
        if (!colour.startsWith('rgba(0, 0, 0, 0)')) bg = parts.slice(0, 3)
      }
      bgNode = bgNode.parentElement
    }
    return { fg: fg.slice(0, 3), bg: bg ?? [13, 15, 20] }
  })
}

const selectedLayerNames = (page) =>
  page.locator('[data-testid^="layer-"][data-selected="true"]').locator('span.truncate').allTextContents()

export async function run({ open, shot, check }) {
  const page = await open()

  // ── Layout ────────────────────────────────────────────────────────────
  check('toolbar present', (await page.locator('header').count()) === 1)
  check('toolbox present', (await page.getByRole('navigation', { name: 'Add element' }).count()) === 1)
  check('canvas workspace present', (await page.getByTestId('canvas-workspace').count()) === 1)
  check('layers panel present', (await page.getByRole('region', { name: 'Layers' }).count()) === 1)
  check('properties panel present', (await page.getByRole('region', { name: 'Properties' }).count()) === 1)
  check('timeline placeholder present and labelled as a later phase', (await page.getByTestId('timeline').isVisible()) && (await page.getByTestId('timeline').innerText()).includes('later phase'))
  check('Preview disabled', await page.getByRole('button', { name: 'Preview' }).isDisabled())
  check('Export disabled', await page.getByRole('button', { name: 'Export' }).isDisabled())
  const stage = await page.getByTestId('canvas-stage').boundingBox()
  check('stage is 960x540', Math.round(stage.width) === 960 && Math.round(stage.height) === 540, JSON.stringify(stage))
  check('empty canvas hint shown', await page.getByText('Add an element from the toolbox').isVisible())
  check('empty layers hint shown', await page.getByText('No layers yet').isVisible())
  check('properties shows a hint when nothing is selected', (await page.getByTestId('properties-summary').innerText()).includes('Select an element'))
  check('no handles when nothing is selected', (await page.locator('.moveable-control-box').count()) === 0)

  // ── Page fit: everything visible without page-level scrolling ─────────
  for (const [width, height] of [[1440, 900], [1280, 720], [1100, 700]]) {
    await page.setViewportSize({ width, height })
    const fit = await page.evaluate(() => ({
      scrollsPage: document.documentElement.scrollHeight > window.innerHeight || document.documentElement.scrollWidth > window.innerWidth,
      timeline: document.querySelector('[data-testid="timeline"]').getBoundingClientRect().toJSON(),
      height: window.innerHeight,
    }))
    check(
      `${width}×${height}: page does not scroll and the timeline is fully visible at the bottom`,
      !fit.scrollsPage && fit.timeline.top >= 0 && Math.abs(fit.timeline.bottom - fit.height) <= 1,
      JSON.stringify(fit),
    )
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  const wsScrolls = await page.getByTestId('canvas-workspace').evaluate((node) => node.scrollHeight > node.clientHeight)
  check('short window: the canvas workspace scrolls inside itself instead of the page', wsScrolls)
  await shot(page, 'cp3-layout-1280x720')
  await page.setViewportSize({ width: 1440, height: 900 })

  // ── Toolbox adds each type ────────────────────────────────────────────
  for (const type of ['rectangle', 'circle', 'text', 'button']) await page.getByTestId(`toolbox-${type}`).click()
  const canvasEls = page.locator('[data-testid^="canvas-element-"]')
  const layerRows = page.locator('[data-testid^="layer-"]')
  check('4 elements on canvas', (await canvasEls.count()) === 4)
  check('4 rows in layers', (await layerRows.count()) === 4)
  check('empty hint gone', (await page.getByText('Add an element from the toolbox').count()) === 0)

  const layerNames = await layerRows.locator('span.truncate').allTextContents()
  check('layers list front-first (newest on top)', JSON.stringify(layerNames) === JSON.stringify(['Button 1', 'Text 1', 'Circle 1', 'Rectangle 1']), JSON.stringify(layerNames))
  const domOrder = await canvasEls.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
  check('canvas DOM order is back-to-front', JSON.stringify(domOrder) === JSON.stringify(['Rectangle 1', 'Circle 1', 'Text 1', 'Button 1']), JSON.stringify(domOrder))
  check('new element selected in layers', JSON.stringify(await selectedLayerNames(page)) === '["Button 1"]')
  check('new element selected on canvas', (await page.locator('[data-testid^="canvas-element-"][data-selected="true"]').getAttribute('aria-label')) === 'Button 1')
  check('properties shows selected name', (await page.getByTestId('properties-summary').innerText()).includes('Button 1'))

  // ── Rendering follows the data model ──────────────────────────────────
  const rect = canvasEl(page, 'Rectangle 1')
  const so = await stageOrigin(page)
  const rb = await rect.boundingBox()
  check('rectangle drawn at stage coords (380,210) size 200x120', Math.abs(rb.x - so.x - 380) < 1 && Math.abs(rb.y - so.y - 210) < 1 && Math.round(rb.width) === 200 && Math.round(rb.height) === 120, JSON.stringify({ rb, so }))
  const radius = await canvasEl(page, 'Circle 1').evaluate((node) => getComputedStyle(node).borderTopLeftRadius)
  check('circle is fully round', radius === '50%' || parseFloat(radius) >= 60, radius)
  check('text element shows its label', (await canvasEl(page, 'Text 1').innerText()) === 'Text')
  check('button element shows its label', (await canvasEl(page, 'Button 1').innerText()) === 'Button')
  await shot(page, 'cp3-four-elements')

  // ── Selection sync (canvas ↔ layers ↔ properties ↔ handles) ───────────
  await rect.click({ position: { x: 5, y: 5 } })
  check('canvas click selects element', (await rect.getAttribute('data-selected')) === 'true')
  check('canvas click highlights the layer row', JSON.stringify(await selectedLayerNames(page)) === '["Rectangle 1"]')
  check('properties follows canvas selection', (await page.getByTestId('properties-summary').innerText()).includes('Rectangle 1'))

  await page.locator('[data-testid^="layer-"]', { hasText: 'Circle 1' }).click()
  check('layer click selects canvas element', (await canvasEl(page, 'Circle 1').getAttribute('data-selected')) === 'true')
  check('previous element deselected', (await rect.getAttribute('data-selected')) === 'false')
  check('only one element selected on canvas', (await page.locator('[data-testid^="canvas-element-"][data-selected="true"]').count()) === 1)
  check('only one layer selected', (await page.locator('[data-testid^="layer-"][data-selected="true"]').count()) === 1)

  // ── Deselect ──────────────────────────────────────────────────────────
  await page.getByTestId('canvas-workspace').click({ position: { x: 20, y: 20 } })
  check('empty workspace click deselects canvas', (await page.locator('[data-testid^="canvas-element-"][data-selected="true"]').count()) === 0)
  check('empty workspace click deselects layers', (await page.locator('[data-testid^="layer-"][data-selected="true"]').count()) === 0)
  check('empty workspace click removes the handles', (await page.locator('.moveable-control-box').count()) === 0)
  check('properties shows no selection', (await page.getByTestId('properties-summary').innerText()).includes('Select an element'))

  await rect.click({ position: { x: 5, y: 5 } })
  await page.getByTestId('canvas-stage').click({ position: { x: 10, y: 10 } })
  check('stage background click deselects', (await page.locator('[data-testid^="canvas-element-"][data-selected="true"]').count()) === 0)

  await rect.click({ position: { x: 5, y: 5 } })
  check('element click stays selected (not swallowed by the workspace deselect)', (await rect.getAttribute('data-selected')) === 'true')

  // Clicking a handle must not deselect.
  const n = await page.locator('.moveable-control.moveable-n').boundingBox()
  await page.mouse.click(n.x + n.width / 2, n.y + n.height / 2)
  check('clicking a handle does not deselect', (await rect.getAttribute('data-selected')) === 'true' && (await page.locator('.moveable-control-box').count()) === 1)

  // Keyboard
  await page.getByTestId('canvas-workspace').click({ position: { x: 20, y: 20 } })
  await rect.focus()
  await page.keyboard.press('Enter')
  check('keyboard Enter selects focused element', (await rect.getAttribute('data-selected')) === 'true')

  // ── Contrast of secondary text (WCAG AA = 4.5) ────────────────────────
  const samples = [
    ['layers heading', page.getByRole('heading', { name: 'Layers' })],
    ['layer type label', page.locator('[data-testid^="layer-"] span.text-faint').first()],
    ['toolbox label', page.getByTestId('toolbox-rectangle').locator('span')],
    ['properties field label', page.locator('label', { hasText: 'Width' })],
    ['timeline message', page.getByTestId('timeline').getByText('arrive in a later phase')],
    ['toolbar project name', page.getByTestId('project-name')],
  ]
  for (const [label, locator] of samples) {
    const { fg, bg } = await colours(locator)
    const ratio = contrast(fg, bg)
    check(`contrast of ${label} is at least 4.5:1`, ratio >= 4.5, `${ratio.toFixed(2)}:1 (${fg} on ${bg})`)
  }

  // ── Many elements: layers panel scrolls, nothing breaks ───────────────
  for (let i = 0; i < 20; i++) await page.getByTestId('toolbox-rectangle').click()
  check('24 elements rendered', (await canvasEls.count()) === 24)
  check('layers list scrolls instead of overflowing the page', await page.getByTestId('layers-list').evaluate((node) => node.scrollHeight > node.clientHeight))
  check('page itself does not scroll', !(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1)))
  check('properties panel is still fully visible with many layers', (await page.getByTestId('delete-element').isVisible()))
  await shot(page, 'cp3-many-layers')

  // Small window: workspace scrolls instead of clipping the stage.
  await page.setViewportSize({ width: 1100, height: 700 })
  check('narrow window: workspace scrolls horizontally', await page.getByTestId('canvas-workspace').evaluate((node) => node.scrollWidth > node.clientWidth))
  await page.close()

  // The element type icon/labels in layers also stay readable: sanity read of one geometry.
  const page2 = await open()
  const name = await addElement(page2, 'text')
  check('a fresh page starts empty and adding works', name === 'Text 1' && (await readElement(page2, name)).w === 200)
  await page2.close()
}
