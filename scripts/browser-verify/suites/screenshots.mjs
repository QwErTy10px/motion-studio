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

export async function run({ open, openTab, shot, check }) {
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

  // ── Checkpoint 3: a customised scene and the properties panel for different types ──
  const styled = await open({ width: 1440, height: 900 })
  const fill = async (testId, value) => {
    await styled.getByTestId(testId).fill(value)
    await styled.getByTestId(testId).press('Enter')
  }

  await place(styled, 'rectangle', { x: 70, y: 70, w: 560, h: 340 })
  await fill('prop-name', 'Card')
  await fill('prop-backgroundColor', '#1e293b')
  await fill('prop-borderRadius', '28')

  await place(styled, 'text', { x: 110, y: 110, w: 480, h: 70 })
  await fill('prop-name', 'Headline')
  await fill('prop-text', 'Motion Studio')
  await fill('prop-color', '#f8fafc')
  await fill('prop-fontSize', '52')
  await styled.getByTestId('prop-fontWeight').selectOption('800')

  await place(styled, 'text', { x: 112, y: 190, w: 480, h: 40 })
  await fill('prop-name', 'Subtitle')
  await fill('prop-text', 'Design motion in the browser')
  await fill('prop-color', '#94a3b8')
  await fill('prop-fontSize', '24')
  await styled.getByTestId('prop-fontWeight').selectOption('300')

  await place(styled, 'button', { x: 112, y: 300, w: 220, h: 64 })
  await fill('prop-name', 'Call to action')
  await fill('prop-text', 'Get started')
  await fill('prop-backgroundColor', '#f97316')
  await fill('prop-color', '#ffffff')
  await fill('prop-fontSize', '22')
  await fill('prop-borderRadius', '32')
  await styled.getByTestId('prop-fontWeight').selectOption('700')

  await place(styled, 'circle', { x: 700, y: 120, w: 180, h: 180 })
  await fill('prop-name', 'Sun')
  await fill('prop-backgroundColor', '#facc15')

  await place(styled, 'rectangle', { x: 690, y: 330, w: 220, h: 110, r: -8 })
  await fill('prop-name', 'Accent')
  await fill('prop-backgroundColor', '#6366f1')
  await fill('prop-borderRadius', '16')

  // The panel scrolls inside itself; focusing the last field scrolled it, so start each shot at the top.
  const panelScroll = (top) => styled.getByTestId('properties-summary').evaluate((node, y) => (node.scrollTop = y === 'bottom' ? node.scrollHeight : 0), top)

  await styled.locator('[data-testid^="layer-"]', { hasText: 'Call to action' }).click()
  await panelScroll('top')
  await styled.mouse.move(700, 880)
  await styled.waitForTimeout(400)
  await shot(styled, 'editor-button-properties', true)
  check('saved docs/images/editor-button-properties.png (a customised scene, a button selected: every section)', (await styled.getByTestId('section-typography').count()) === 1)

  await panelScroll('bottom')
  await shot(styled, 'editor-button-appearance', true)
  check('saved docs/images/editor-button-appearance.png (the same button, the panel scrolled to Appearance and Typography)', (await styled.getByTestId('prop-fontWeight').isVisible()))

  await styled.locator('[data-testid^="layer-"]', { hasText: 'Sun' }).click()
  await panelScroll('top')
  await styled.mouse.move(700, 880)
  await styled.waitForTimeout(400)
  await shot(styled, 'editor-circle-properties', true)
  check('saved docs/images/editor-circle-properties.png (a circle: no text, typography or radius controls)', (await styled.getByTestId('section-typography').count()) === 0 && (await styled.getByTestId('prop-borderRadius').count()) === 0)

  await styled.locator('[data-testid^="layer-"]', { hasText: 'Headline' }).click()
  await panelScroll('top')
  await styled.getByTestId('prop-text').fill('x'.repeat(501))
  await styled.waitForTimeout(400)
  await shot(styled, 'editor-text-validation', true)
  check('saved docs/images/editor-text-validation.png (text over the limit is refused with a message)', (await styled.getByTestId('prop-text-error').count()) === 1)
  await styled.close()

  // The save status in the toolbar: saved, and the two-tab conflict with its recovery choices.
  const tabA = await open({ width: 1440, height: 900 })
  await addElement(tabA, 'rectangle')
  await tabA.waitForSelector('[data-testid="save-status"][data-status="saved"]')
  await tabA.mouse.move(700, 880)
  await shot(tabA, 'editor-save-status-saved', true)
  check('saved docs/images/editor-save-status-saved.png (the toolbar says "Saved")', (await tabA.getByTestId('save-status-label').innerText()) === 'Saved')

  const tabB = await openTab(tabA)
  await addElement(tabA, 'circle')
  await tabA.waitForSelector('[data-testid="save-status"][data-status="saved"]')
  await addElement(tabB, 'text')
  await tabB.waitForSelector('[data-testid="save-status"][data-status="conflict"]')
  await tabB.mouse.move(700, 880)
  await shot(tabB, 'editor-save-conflict', true)
  check('saved docs/images/editor-save-conflict.png (another tab saved first: both recovery choices)', (await tabB.getByTestId('conflict-keep-copy').isVisible()))
  await tabB.close()
  await tabA.close()

  // The Projects dialog: several projects, one open, one that cannot be opened; then a delete confirmation.
  const projects = await open({ width: 1440, height: 900 })
  const rename = async (from, to) => {
    await projects.locator('[data-testid="project-row"]', { hasText: from }).getByTestId('project-rename').click()
    await projects.getByTestId('project-rename-input').fill(to)
    await projects.getByTestId('project-rename-input').press('Enter')
    await projects.locator('[data-testid="project-row"]', { hasText: to }).waitFor()
  }
  await place(projects, 'rectangle', { x: 70, y: 60, w: 400, h: 240 })
  await projects.waitForSelector('[data-testid="save-status"][data-status="saved"]')
  await projects.getByTestId('projects-button').click()
  await projects.waitForSelector('[data-testid="project-row"]')
  await rename('Untitled Project', 'Product launch')
  await projects.getByTestId('project-new').click()
  await projects.waitForSelector('[data-testid="projects-dialog"]', { state: 'hidden' })
  await projects.getByTestId('projects-button').click()
  await projects.waitForSelector('[data-testid="project-row"]')
  await rename('Untitled Project', 'Social teaser')
  await projects.getByTestId('project-duplicate').first().click()
  await projects.locator('[data-testid="project-row"]', { hasText: '(copy)' }).waitFor()
  await projects.evaluate(
    () =>
      new Promise((resolve) => {
        const request = indexedDB.open('motion-studio')
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('projects', 'readwrite')
          tx.objectStore('projects').put({ id: 'broken-0001', name: 'Quarterly pitch', updatedAt: Date.now() - 86_400_000, revision: 3, project: { half: 'written' } })
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
        }
      }),
  )
  await projects.getByTestId('projects-close').click()
  await projects.getByTestId('projects-button').click()
  await projects.locator('[data-testid="project-row"][data-damaged="true"]').waitFor()
  await projects.waitForTimeout(300)
  await shot(projects, 'editor-projects-dialog', true)
  check('saved docs/images/editor-projects-dialog.png (the open project, others, a copy and a damaged record)', (await projects.locator('[data-testid="project-row"]').count()) === 4)
  await projects.locator('[data-testid="project-row"][data-damaged="true"]').getByTestId('project-delete').click()
  await projects.waitForSelector('[data-testid="confirm-dialog"][open]')
  await projects.waitForTimeout(300)
  await shot(projects, 'editor-projects-delete-confirm', true)
  check('saved docs/images/editor-projects-delete-confirm.png (deleting asks first and says what is lost)', (await projects.getByTestId('confirm-message').innerText()).includes('cannot be undone'))
  await projects.getByTestId('confirm-cancel').click()
  await projects.close()
}
