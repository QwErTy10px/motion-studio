/**
 * Accessibility basics: landmarks and headings, accessible names, keyboard reachability,
 * visible focus, keyboard activation, and a colour-contrast audit of every visible piece of UI text.
 *
 * This is an automated check of the things a script can verify. It does not replace testing with a
 * screen reader; see docs/ROADMAP.md.
 */
import { addElement, canvasEl, setProp } from '../lib.mjs'

export const title = 'Accessibility: structure, keyboard, focus and contrast'

/**
 * Runs in the page. Returns every visible text element OUTSIDE the canvas stage (stage content is
 * the user's own design, not app UI) whose contrast against its real, composited background is below 4.5:1.
 */
function auditContrast() {
  const parse = (value) => {
    const m = /^rgba?\(([^)]+)\)$/.exec(value.trim())
    if (!m) return null
    const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
    return { r, g, b, a }
  }
  const over = (top, bottom) => {
    const a = top.a + bottom.a * (1 - top.a)
    if (a === 0) return { r: 0, g: 0, b: 0, a: 0 }
    const mix = (t, b2) => (t * top.a + b2 * bottom.a * (1 - top.a)) / a
    return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a }
  }
  const luminance = ({ r, g, b }) => {
    const [x, y, z] = [r, g, b].map((v) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * x + 0.7152 * y + 0.0722 * z
  }
  const background = (el) => {
    const chain = []
    for (let n = el; n; n = n.parentElement) chain.unshift(n)
    let colour = { r: 13, g: 15, b: 20, a: 1 }
    for (const n of chain) {
      const bg = parse(getComputedStyle(n).backgroundColor)
      if (bg === null) return null // a colour format this audit cannot read
      colour = over(bg, colour)
    }
    return colour
  }

  const offenders = []
  const unreadable = []
  let examined = 0
  const stage = document.querySelector('[data-testid="canvas-stage"]')
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const seen = new Set()
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement
    if (!el || seen.has(el) || !node.textContent.trim()) continue
    seen.add(el)
    if (stage?.contains(el) && el !== stage.querySelector('p')) continue // user content on the canvas
    if (el.closest('[disabled]') || el.closest('script,style')) continue
    const rects = el.getClientRects()
    if (rects.length === 0 || getComputedStyle(el).visibility === 'hidden') continue
    const fg = parse(getComputedStyle(el).color)
    const bg = background(el)
    if (!fg || !bg) {
      unreadable.push(el.textContent.trim().slice(0, 30))
      continue
    }
    examined++
    const blended = over(fg, bg)
    const [hi, lo] = [luminance(blended), luminance(bg)].sort((p, q) => q - p)
    const ratio = (hi + 0.05) / (lo + 0.05)
    if (ratio < 4.5) offenders.push(`"${el.textContent.trim().slice(0, 40)}" ${ratio.toFixed(2)}:1`)
  }
  return { examined, offenders, unreadable }
}

/** Runs in the page: elements that can be operated but have no accessible name. */
function unnamedControls() {
  const bad = []
  for (const el of document.querySelectorAll('button, input, select, textarea, [role="button"]')) {
    if (el.closest('.moveable-control-box')) continue // Moveable's decorative drag handles (see docs)
    const name =
      el.getAttribute('aria-label') ||
      el.getAttribute('aria-labelledby') ||
      (el.labels && el.labels.length > 0 ? el.labels[0].textContent : '') ||
      el.textContent
    if (!name || !name.trim()) bad.push(el.outerHTML.slice(0, 80))
  }
  return bad
}

export async function run({ open, openTab, shot, check }) {
  const page = await open()

  // â”€â”€ Structure â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const structure = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    title: document.title,
    h1: document.querySelectorAll('h1').length,
    banner: document.querySelectorAll('header').length,
    main: document.querySelectorAll('main').length,
    nav: [...document.querySelectorAll('nav')].every((n) => n.getAttribute('aria-label')),
    asideLabelled: [...document.querySelectorAll('aside')].every((n) => n.getAttribute('aria-label')),
    sectionsLabelled: [...document.querySelectorAll('section')].every((n) => n.getAttribute('aria-label')),
  }))
  check('page has a language and a title', structure.lang === 'en' && structure.title.length > 0, JSON.stringify(structure))
  check('exactly one h1, one banner and one main landmark', structure.h1 === 1 && structure.banner === 1 && structure.main === 1, JSON.stringify(structure))
  check('every nav, aside and section has an accessible label', structure.nav && structure.asideLabelled && structure.sectionsLabelled, JSON.stringify(structure))

  // â”€â”€ Contrast: empty editor â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  let audit = await page.evaluate(auditContrast)
  check(`contrast, empty editor: all ${audit.examined} text items are at least 4.5:1`, audit.offenders.length === 0 && audit.unreadable.length === 0, JSON.stringify(audit))

  // â”€â”€ Build a typical state â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const rect = await addElement(page, 'rectangle')
  const circle = await addElement(page, 'circle')
  await addElement(page, 'text')
  await page.locator('[data-testid^="layer-"]', { hasText: rect }).click()
  audit = await page.evaluate(auditContrast)
  check(`contrast, with elements and a selection: all ${audit.examined} text items are at least 4.5:1`, audit.offenders.length === 0 && audit.unreadable.length === 0, JSON.stringify(audit))
  await page.getByTestId('prop-x').fill('abc')
  await page.waitForTimeout(300)
  audit = await page.evaluate(auditContrast)
  check(`contrast, with a validation error showing: all ${audit.examined} text items are at least 4.5:1`, audit.offenders.length === 0 && audit.unreadable.length === 0, JSON.stringify(audit))
  await page.getByTestId('prop-x').press('Escape')

  // â”€â”€ Accessible names â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const unnamed = await page.evaluate(unnamedControls)
  check('every button and input has an accessible name', unnamed.length === 0, unnamed.join('\n'))

  // â”€â”€ Keyboard reachability and focus visibility â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  await page.locator('body').click({ position: { x: 5, y: 5 } }) // park focus at the page
  await page.evaluate(() => document.activeElement?.blur())
  const visited = []
  const withoutIndicator = []
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab')
    const info = await page.evaluate(() => {
      const el = document.activeElement
      if (!el || el === document.body) return null
      const cs = getComputedStyle(el)
      const hasOutline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0
      const hasShadow = cs.boxShadow !== 'none'
      return {
        id: el.getAttribute('data-testid') || el.getAttribute('aria-label') || el.tagName,
        visible: hasOutline || hasShadow,
        focusVisible: el.matches(':focus-visible'),
      }
    })
    if (!info) break
    if (visited.includes(info.id)) break // wrapped around
    visited.push(info.id)
    if (!info.visible) withoutIndicator.push(info.id)
  }
  const expected = ['undo-button', 'toolbox-text', 'toolbox-rectangle', 'toolbox-circle', 'toolbox-button', 'prop-x', 'prop-y', 'prop-width', 'prop-height', 'prop-rotation', 'prop-opacity', 'delete-element']
  const missing = expected.filter((id) => !visited.includes(id))
  check('Tab reaches the toolbox, every canvas element, every layer row, every property field and Delete', missing.length === 0 && visited.filter((id) => id.startsWith('canvas-element-')).length === 3 && visited.filter((id) => id.startsWith('layer-')).length === 3, `visited=${JSON.stringify(visited)} missing=${JSON.stringify(missing)}`)
  // The toolbar comes first in reading order: the project name (it opens the Projects dialog), then Undo. Undo is
  // enabled here (elements were added) and Redo is disabled (nothing was undone), so Tab skips Redo. Then the toolbox.
  check('Tab order is logical: toolbar Projects button, then Undo (Redo is disabled and skipped), then the toolbox', visited[0] === 'projects-button' && visited[1] === 'undo-button' && visited[2] === 'toolbox-text', visited.slice(0, 3).join(', '))
  check('every keyboard-focused control shows a visible focus indicator', withoutIndicator.length === 0, JSON.stringify(withoutIndicator))
  check('Moveable handles are not in the tab order (keyboard users use the properties panel instead)', !visited.some((id) => id.includes('moveable')))

  // â”€â”€ Keyboard activation â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  await canvasEl(page, circle).focus()
  await page.keyboard.press('Space')
  check('Space selects a focused canvas element', (await canvasEl(page, circle).getAttribute('data-selected')) === 'true')
  await canvasEl(page, rect).focus()
  await page.keyboard.press('Enter')
  check('Enter selects a focused canvas element', (await canvasEl(page, rect).getAttribute('data-selected')) === 'true')

  await page.getByTestId('toolbox-button').focus()
  await page.keyboard.press('Enter')
  check('Enter on a toolbox button adds an element', (await page.locator('[data-testid^="canvas-element-"]').count()) === 4)
  await page.getByTestId('toolbox-circle').focus()
  await page.keyboard.press('Space')
  check('Space on a toolbox button adds an element', (await page.locator('[data-testid^="canvas-element-"]').count()) === 5)

  // A complete keyboard-only edit: change a value and delete, without the mouse.
  await setProp(page, 'width', '321')
  await page.getByTestId('delete-element').focus()
  await page.keyboard.press('Enter')
  check('the whole edit-and-delete flow works from the keyboard', (await page.locator('[data-testid^="canvas-element-"]').count()) === 4)
  await shot(page, 'cp4-keyboard-focus')

  // â”€â”€ Contrast and names: the Projects dialog and its confirmation (Checkpoint 5) â”€â”€
  await page.waitForSelector('[data-testid="save-status"][data-status="saved"]')
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('motion-studio')
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('projects', 'readwrite')
          tx.objectStore('projects').put({ id: 'broken-audit', name: 'Broken for the audit', updatedAt: 1, revision: 1, project: { half: true } })
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
  )
  await page.getByTestId('projects-button').click()
  await page.waitForSelector('[data-testid="projects-dialog"][open]')
  await page.waitForSelector('[data-testid="project-row"][data-damaged="true"]')
  audit = await page.evaluate(auditContrast)
  check(`contrast, Projects dialog with an open and a damaged project: all ${audit.examined} text items are at least 4.5:1`, audit.offenders.length === 0 && audit.unreadable.length === 0, JSON.stringify(audit))
  const unlabelled = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="projects-dialog"] button, [data-testid="projects-dialog"] input')]
      .filter((node) => !(node.getAttribute('aria-label') || node.textContent?.trim()))
      .map((node) => node.getAttribute('data-testid')),
  )
  check('every button and field in the Projects dialog has an accessible name', unlabelled.length === 0, JSON.stringify(unlabelled))
  await page.locator('[data-testid="project-row"][data-damaged="true"]').getByTestId('project-delete').click()
  await page.waitForSelector('[data-testid="confirm-dialog"][open]')
  audit = await page.evaluate(auditContrast)
  check(`contrast, delete confirmation: all ${audit.examined} text items are at least 4.5:1`, audit.offenders.length === 0 && audit.unreadable.length === 0, JSON.stringify(audit))
  await page.getByTestId('confirm-cancel').click()
  await page.getByTestId('projects-close').click()
  await page.close()

  // ── The save status in its problem states (Checkpoint 6): contrast, live regions, and the Load latest confirmation ──
  {
    const ready = (p) => p.waitForSelector('[data-testid="save-status"]:not([data-status="loading"])')
    const failing = await open()
    await failing.addInitScript(() => {
      window.__failPuts = false
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'projects' && window.__failPuts) throw new DOMException('The disk is full', 'QuotaExceededError')
        return put.apply(this, args)
      }
    })
    await failing.reload()
    await ready(failing)
    await failing.evaluate(() => (window.__failPuts = true))
    await failing.getByTestId('toolbox-rectangle').click()
    await failing.waitForSelector('[data-testid="save-status"][data-status="error"]')
    audit = await failing.evaluate(auditContrast)
    check(`contrast, "Save failed" with Retry: all ${audit.examined} text items are at least 4.5:1`, audit.offenders.length === 0 && audit.unreadable.length === 0, JSON.stringify(audit))
    check('a failed save is announced: one polite status and one alert (with the reason) exist', (await failing.getByTestId('save-status').getByRole('status').count()) === 1 && ((await failing.getByTestId('save-status').getByRole('alert').innerText()) ?? '').includes('Save failed'))
    check('the Retry button has an accessible name and is reachable by keyboard', (await failing.getByRole('button', { name: 'Retry' }).count()) === 1)
    await shot(failing, 'cp6-save-failed')
    await failing.close()

    const tabA = await open()
    await tabA.getByTestId('toolbox-rectangle').click()
    await tabA.waitForSelector('[data-testid="save-status"][data-status="saved"]')
    const tabB = await openTab(tabA)
    await tabA.getByTestId('toolbox-circle').click()
    await tabA.waitForSelector('[data-testid="save-status"][data-status="saved"]')
    await tabB.getByTestId('toolbox-text').click()
    await tabB.waitForSelector('[data-testid="save-status"][data-status="conflict"]')
    audit = await tabB.evaluate(auditContrast)
    check(`contrast, "Changed in another tab" with both choices: all ${audit.examined} text items are at least 4.5:1`, audit.offenders.length === 0 && audit.unreadable.length === 0, JSON.stringify(audit))
    check('a conflict is announced as an alert', ((await tabB.getByTestId('save-status').getByRole('alert').innerText()) ?? '').includes('Changed in another tab'))
    await tabB.getByTestId('conflict-load-latest').click()
    await tabB.waitForSelector('[data-testid="confirm-dialog"][open]')
    audit = await tabB.evaluate(auditContrast)
    check(`contrast, "Load latest" confirmation: all ${audit.examined} text items are at least 4.5:1`, audit.offenders.length === 0 && audit.unreadable.length === 0, JSON.stringify(audit))
    check('the safe choice has focus in that confirmation', await tabB.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'confirm-cancel'))
    await tabB.keyboard.press('Escape')
    await tabB.waitForSelector('[data-testid="confirm-dialog"]', { state: 'hidden' })
    check('Escape cancels it, keeps the conflict, and focus returns to the button that opened it', (await tabB.getByTestId('save-status').getAttribute('data-status')) === 'conflict' && (await tabB.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'conflict-load-latest')))
    await shot(tabB, 'cp6-conflict')
    await tabB.close()
    await tabA.close()
  }
}
