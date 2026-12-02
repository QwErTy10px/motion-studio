/**
 * Several projects in the real app (Phase 1.5, Checkpoint 5): the Projects dialog, safe switching, deleting,
 * and JSON export and import, on the browser's real IndexedDB.
 *
 * What is checked from the user's side: every operation does what its button says and nothing else; a
 * project is never left with its latest work unsaved (or, when that is impossible, the user is asked
 * first, in words that name what is lost); a deleted project is never brought back by autosave; a bad
 * import changes nothing; a damaged record stays visible, can be backed up, and is never overwritten;
 * and the editor behind a dialog cannot be changed by the keyboard.
 */
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { addElement } from '../lib.mjs'

export const title = 'Projects: management, switching, import and export'

const statusOf = (page) => page.getByTestId('save-status').getAttribute('data-status')
const waitStatus = (page, status, timeout = 8000) =>
  page.waitForSelector(`[data-testid="save-status"][data-status="${status}"]`, { timeout })
const waitReady = async (page) => {
  await page.waitForSelector('[data-testid="canvas-stage"]')
  await page.waitForSelector('[data-testid="save-status"]:not([data-status="loading"])')
}
const layerCount = (page) => page.locator('[data-testid^="layer-"]').count()
const projectName = (page) => page.getByTestId('project-name').innerText()
const undoEnabled = (page) => page.getByTestId('undo-button').isEnabled()

/** The browser's own IndexedDB, bypassing the app (to look at, or to damage, what is stored). */
function rawIdb(page, op, store, value, key) {
  return page.evaluate(
    async ({ op, store, value, key }) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('motion-studio')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const tx = db.transaction(store, op === 'getAll' ? 'readonly' : 'readwrite')
      const objectStore = tx.objectStore(store)
      const request = op === 'getAll' ? objectStore.getAll() : op === 'clear' ? objectStore.clear() : key === undefined ? objectStore.put(value) : objectStore.put(value, key)
      const result = await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      await new Promise((resolve) => (tx.oncomplete = resolve))
      db.close()
      return result
    },
    { op, store, value, key },
  )
}
const storedProjects = (page) => rawIdb(page, 'getAll', 'projects')

/** Makes writes to the projects store fail on demand (`window.__failPuts`), like a full disk. */
async function failableWrites(page) {
  await page.addInitScript(() => {
    window.__failPuts = false
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'projects' && window.__failPuts) throw new DOMException('The disk is full', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await page.reload()
  await waitReady(page)
}

// ── dialog helpers ──────────────────────────────────────────────────────
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const dialogOpen = (page) => page.locator('[data-testid="projects-dialog"][open]')
const row = (page, name) =>
  page.locator('[data-testid="project-row"]').filter({ has: page.locator('[data-testid="project-row-name"]', { hasText: new RegExp(`^${escapeRegex(name)}$`) }) })
const rowNames = (page) => page.locator('[data-testid="project-row-name"]').allInnerTexts()
const rowCount = (page) => page.locator('[data-testid="project-row"]').count()
const notice = (page) => page.getByTestId('projects-notice')

async function openDialog(page) {
  await page.getByTestId('projects-button').click()
  await page.waitForSelector('[data-testid="projects-dialog"][open]')
  await page.waitForSelector('[data-testid="project-row"]')
}
const dialogClosed = (page) => page.waitForSelector('[data-testid="projects-dialog"]', { state: 'hidden' })
async function closeDialog(page) {
  await page.getByTestId('projects-close').click()
  await dialogClosed(page)
}
async function renameRow(page, from, to) {
  await row(page, from).getByTestId('project-rename').click()
  const input = page.getByTestId('project-rename-input')
  await input.fill(to)
  await input.press('Enter')
  await row(page, to.trim()).waitFor()
}
async function confirmDialog(page, button) {
  await page.waitForSelector('[data-testid="confirm-dialog"][open]')
  await page.getByTestId(button).click()
  await page.waitForSelector('[data-testid="confirm-dialog"]', { state: 'hidden' })
}

/** A fresh editor whose open project has been given a name and saved. */
async function namedEditor(open, name) {
  const page = await open()
  await openDialog(page)
  await renameRow(page, 'Untitled Project', name)
  await closeDialog(page)
  await waitStatus(page, 'saved')
  return page
}

export async function run({ open, openTab, check }) {
  // ── The dialog itself ─────────────────────────────────────────────────
  {
    const page = await namedEditor(open, 'Alpha')
    check('the project name in the toolbar is a button that opens the Projects dialog', (await page.getByTestId('projects-button').getAttribute('aria-haspopup')) === 'dialog' && (await projectName(page)) === 'Alpha')
    await addElement(page, 'rectangle')
    await waitStatus(page, 'saved')
    await openDialog(page)
    check('the dialog is modal, named "Projects", and lists the open project marked as open', (await page.getByRole('dialog', { name: 'Projects' }).count()) === 1 && (await rowCount(page)) === 1 && (await row(page, 'Alpha').getByTestId('project-open-badge').count()) === 1)
    check('the open project has no Open button (it is already open)', (await row(page, 'Alpha').getByTestId('project-open').count()) === 0)
    check('focus is inside the dialog', await page.evaluate(() => document.activeElement?.closest('dialog') !== null))

    await page.keyboard.press('Delete')
    await page.keyboard.press('Control+z')
    check('Delete and Ctrl+Z inside the dialog do not change the editor behind it', (await layerCount(page)) === 1 && !(await page.locator('[data-testid="projects-dialog"][open]').isHidden()))
    await page.keyboard.press('Escape')
    await dialogClosed(page)
    check('Escape closes the dialog', (await dialogOpen(page).count()) === 0)
    check('focus returns to the button that opened it', await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'projects-button'))
    check('after closing, the editor still has its element', (await layerCount(page)) === 1)
    await page.close()
  }

  // ── Create, open, and what is kept ────────────────────────────────────
  {
    const page = await namedEditor(open, 'Alpha')
    await addElement(page, 'rectangle')
    await addElement(page, 'circle')
    check('there is unsaved work before leaving', (await statusOf(page)) === 'unsaved')

    await openDialog(page)
    await page.getByTestId('project-new').click()
    await dialogClosed(page)
    check('"New project" opens an empty project', (await projectName(page)) === 'Untitled Project' && (await layerCount(page)) === 0)
    check('the new project starts with no history and nothing selected', !(await undoEnabled(page)) && (await page.locator('[data-selected="true"]').count()) === 0)
    check('the status describes the new project: Saved', (await statusOf(page)) === 'saved')

    await openDialog(page)
    check('the list now has both, with the new one marked open', (await rowCount(page)) === 2 && (await row(page, 'Untitled Project').getByTestId('project-open-badge').count()) === 1)
    await row(page, 'Alpha').getByTestId('project-open').click()
    await dialogClosed(page)
    check('the work that was unsaved when leaving was saved: opening the first project again shows both elements', (await layerCount(page)) === 2 && (await projectName(page)) === 'Alpha')
    check('opening a project clears undo history (Undo cannot reach into the other project)', !(await undoEnabled(page)))
    check('opening a project clears the selection', (await page.locator('[data-selected="true"]').count()) === 0)

    await page.reload()
    await waitReady(page)
    check('after a reload the project that was switched to is the one that opens', (await projectName(page)) === 'Alpha' && (await layerCount(page)) === 2)
    await page.close()
  }

  // ── Rename ────────────────────────────────────────────────────────────
  {
    const page = await namedEditor(open, 'Alpha')
    await openDialog(page)
    await page.getByTestId('project-new').click()
    await dialogClosed(page)
    await openDialog(page)

    await renameRow(page, 'Untitled Project', '  Beta  ')
    check('renaming the open project updates the list, with spaces trimmed', (await rowNames(page)).includes('Beta'))
    check('after renaming, keyboard focus is back on the Rename button of that row (not lost to the page)', await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'project-rename' && document.activeElement.closest('[data-project-id]') !== null).then(() => true, () => false))
    await closeDialog(page)
    check('and the toolbar', (await projectName(page)) === 'Beta')
    check('renaming the open project is an undoable edit', (await page.getByTestId('undo-button').getAttribute('title')).includes('Rename project'))

    await openDialog(page)
    await renameRow(page, 'Alpha', 'Alpha 2')
    check('renaming another project works from the list', (await rowNames(page)).includes('Alpha 2') && (await projectName(page)) === 'Beta')

    await row(page, 'Beta').getByTestId('project-rename').click()
    await page.getByTestId('project-rename-input').fill('   ')
    await page.getByTestId('project-rename-input').press('Enter')
    await notice(page).waitFor()
    check('an empty name is refused with a message, and the name is unchanged', (await notice(page).getAttribute('data-kind')) === 'error' && (await rowNames(page)).includes('Beta'))

    await row(page, 'Beta').getByTestId('project-rename').click()
    await page.getByTestId('project-rename-input').fill('Discarded')
    await page.getByTestId('project-rename-input').press('Escape')
    check('Escape cancels a rename without closing the dialog', (await dialogOpen(page).count()) === 1 && (await rowNames(page)).includes('Beta'))
    check('and focus returns to the Rename button', await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'project-rename').then(() => true, () => false))
    await closeDialog(page)
    await waitStatus(page, 'saved')
    await page.reload()
    await waitReady(page)
    await openDialog(page)
    check('renames survive a reload', (await rowNames(page)).sort().join() === 'Alpha 2,Beta')
    await page.close()
  }

  // ── Duplicate ─────────────────────────────────────────────────────────
  {
    const page = await namedEditor(open, 'Alpha')
    await addElement(page, 'rectangle')
    await openDialog(page)
    await row(page, 'Alpha').getByTestId('project-duplicate').click()
    await row(page, 'Alpha (copy)').waitFor()
    check('duplicating adds "<name> (copy)" and says so', ((await notice(page).innerText()) ?? '').includes('Alpha (copy)'))
    check('after Duplicate, keyboard focus is still on that button (it is not disabled while working)', await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'project-duplicate').then(() => true, () => false))
    check('the open project stays open (including work that was not saved yet)', (await row(page, 'Alpha').getByTestId('project-open-badge').count()) === 1 && (await projectName(page)) === 'Alpha')
    await row(page, 'Alpha (copy)').getByTestId('project-open').click()
    await dialogClosed(page)
    check('the copy has the same element, even though it was duplicated before autosave ran', (await layerCount(page)) === 1 && (await projectName(page)) === 'Alpha (copy)')
    check('opening the copy leaves nothing selected, although the element ids match', (await page.locator('[data-selected="true"]').count()) === 0)
    await page.close()
  }

  // ── Delete ────────────────────────────────────────────────────────────
  {
    const page = await namedEditor(open, 'Alpha')
    await openDialog(page)
    await page.getByTestId('project-new').click()
    await dialogClosed(page)
    await openDialog(page)
    await renameRow(page, 'Untitled Project', 'Beta')
    await row(page, 'Alpha').getByTestId('project-delete').click()
    await page.waitForSelector('[data-testid="confirm-dialog"][open]')
    const message = await page.getByTestId('confirm-message').innerText()
    check('deleting asks first, names the project and says it cannot be undone', message.includes('cannot be undone') && ((await page.getByRole('dialog', { name: /Delete "Alpha"/ }).count()) === 1))
    check('the safe choice (Cancel) has focus', await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'confirm-cancel'))
    await confirmDialog(page, 'confirm-cancel')
    check('Cancel deletes nothing', (await rowCount(page)) === 2)

    await row(page, 'Alpha').getByTestId('project-delete').click()
    await confirmDialog(page, 'confirm-ok')
    await row(page, 'Alpha').waitFor({ state: 'detached' })
    check('confirming deletes another project from the list, and the open one is untouched', (await rowNames(page)).join() === 'Beta' && (await projectName(page)) === 'Beta')
    check('after a delete, focus moves to a control that still exists (New project), not to the page', await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'project-new').then(() => true, () => false))

    // Deleting the open project, the only one: a new empty project takes its place.
    await row(page, 'Beta').getByTestId('project-delete').click()
    check('deleting the open project warns that unsaved changes go with it and another project opens', ((await page.getByTestId('confirm-message').innerText()) ?? '').includes('open'))
    await confirmDialog(page, 'confirm-ok')
    await page.waitForFunction(() => document.querySelector('[data-testid="project-name"]')?.textContent === 'Untitled Project')
    check('with no other project, a new empty one is opened', (await rowCount(page)) === 1 && (await layerCount(page)) === 0)
    await page.close()
  }

  {
    // A pending autosave must not bring a deleted project back.
    const page = await namedEditor(open, 'Doomed')
    await openDialog(page)
    await page.getByTestId('project-new').click()
    await dialogClosed(page)
    await openDialog(page)
    await renameRow(page, 'Untitled Project', 'Keeper')
    await row(page, 'Doomed').getByTestId('project-open').click()
    await dialogClosed(page)
    await addElement(page, 'rectangle') // an autosave is now scheduled for "Doomed"
    check('an autosave is pending for the project about to be deleted', (await statusOf(page)) === 'unsaved')
    await openDialog(page)
    await row(page, 'Doomed').getByTestId('project-delete').click()
    await confirmDialog(page, 'confirm-ok')
    await page.waitForFunction(() => document.querySelector('[data-testid="project-name"]')?.textContent === 'Keeper')
    await page.waitForTimeout(2500) // longer than the debounce
    const names = (await storedProjects(page)).map((record) => record.name)
    check('after waiting, the deleted project has NOT been written back', names.join() === 'Keeper', names.join())
    await page.reload()
    await waitReady(page)
    check('and a reload opens the other project', (await projectName(page)) === 'Keeper')
    await page.close()
  }

  // ── Export ────────────────────────────────────────────────────────────
  {
    const page = await namedEditor(open, 'My: pitch?')
    await addElement(page, 'rectangle')
    await addElement(page, 'button')
    check('exporting while autosave is still pending', (await statusOf(page)) === 'unsaved')
    await openDialog(page)
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('project-export').click()])
    check('the file is named after the project, with characters that are not allowed replaced', download.suggestedFilename() === 'My- pitch.motion.json', download.suggestedFilename())
    const exported = JSON.parse(readFileSync(await download.path(), 'utf8'))
    check('the export is the project: schemaVersion 2, id, name, canvas, elements and animation, nothing else', Object.keys(exported).sort().join() === 'animation,canvas,elements,id,name,schemaVersion' && exported.schemaVersion === 2 && exported.elements.every((e) => e.scale === 1))
    check('it contains the latest work even though autosave had not run', exported.elements.length === 2)
    check('it holds no storage metadata, history or selection', !JSON.stringify(exported).match(/revision|updatedAt|selected|undo|past|future/))

    // Round trip: import the file just exported.
    await page.getByTestId('project-import-file').setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)) })
    await dialogClosed(page)
    check('importing the export opens it as a project with the same name and elements', (await projectName(page)) === 'My: pitch?' && (await layerCount(page)) === 2)
    await waitStatus(page, 'saved')
    const stored = await storedProjects(page)
    check('it is a NEW project: two records now, with different ids, the original untouched', stored.length === 2 && new Set(stored.map((r) => r.id)).size === 2 && stored.some((r) => r.id === exported.id))
    await openDialog(page)
    await page.getByTestId('project-import-file').setInputFiles({ name: 'again.motion.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)) })
    await dialogClosed(page)
    await waitStatus(page, 'saved')
    check('importing the same file again adds another project instead of replacing one', (await storedProjects(page)).length === 3)
    await page.close()
  }

  // ── The largest supported projects: 1000 elements, Unicode, and the worst case for file size ──
  {
    const page = await namedEditor(open, 'Small')
    const element = (i, extra = {}) => ({
      id: `big-${i}`,
      type: 'text',
      name: `图层 😀 ${i}`,
      text: `Привет, мир ${i} — مرحبا 👩🏽‍💻`,
      x: (i % 40) * 20,
      y: Math.floor(i / 40) * 20,
      width: 120,
      height: 40,
      rotation: 0,
      opacity: 1,
      scale: 1,
      style: { backgroundColor: '#1b1e27', color: '#ffffff', borderRadius: 4, fontSize: 16, fontWeight: 400 },
      ...extra,
    })
    const big = { schemaVersion: 2, id: 'big', name: 'Бig 项目 😀', canvas: { width: 960, height: 540, backgroundColor: '#1b1e27' }, elements: Array.from({ length: 1000 }, (_, i) => element(i)), animation: { durationMs: 5000, tracks: [] } }
    await openDialog(page)
    const started = Date.now()
    await page.getByTestId('project-import-file').setInputFiles({ name: 'big.motion.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(big, null, 2)) })
    await dialogClosed(page)
    await page.waitForFunction(() => document.querySelectorAll('[data-testid^="layer-"]').length === 1000, null, { timeout: 30000 })
    const importMs = Date.now() - started
    check('a project with the maximum 1000 elements imports, with every element listed', (await layerCount(page)) === 1000 && (await projectName(page)) === 'Бig 项目 😀', `${importMs} ms`)
    await waitStatus(page, 'saved')
    await page.reload()
    await waitReady(page)
    check('and it is still complete after a reload (it was saved)', (await layerCount(page)) === 1000)

    await openDialog(page)
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('project-export').click()])
    const back = JSON.parse(readFileSync(await download.path(), 'utf8'))
    check('exporting it again gives back the same Unicode text, element for element', back.elements.length === 1000 && isDeepStrictEqual(back.elements, big.elements) && back.name === big.name)
    check('the file name keeps the non-Latin characters', download.suggestedFilename() === 'Бig 项目 😀.motion.json', download.suggestedFilename())
    await closeDialog(page)

    // The largest project we can build (the same shape as the unit test projectSize.test.ts, which also computes a proven
    // upper bound): 1000 elements at every limit, a track for all 5 properties of every element sharing the 20 000
    // keyframes, 48-character ids, the longest number forms, every name and text made of control characters (written as
    // \u0001: 6 bytes each) and a 128-character project id. It is about 9.4 MB, and it must be accepted: it is a valid project.
    const longId = (prefix) => prefix.padEnd(48, 'x')
    const longestNumberIn = (min, max) => {
      let best = min
      const consider = (value) => {
        if (value >= min && value <= max && JSON.stringify(value).length > JSON.stringify(best).length) best = value
      }
      consider(Number('-1.2345678901234567e-300')) // built from text: a literal with 17 digits trips the precision lint rule
      consider(Number('1.2345678901234567e-300'))
      for (let step = 1; step <= 4000; step++) consider(min + (max - min) * ((step * 0.6180339887498949) % 1))
      return best
    }
    const heavyValues = { x: longestNumberIn(-10000, 10000), y: longestNumberIn(-10000, 10000), rotation: longestNumberIn(-3600, 3600), scale: longestNumberIn(0.01, 100), opacity: longestNumberIn(0, 1) }
    const worstElement = (i) =>
      element(i, {
        id: longId(`e${String(i).padStart(4, '0')}-`),
        name: '\u0001'.repeat(100),
        text: '\u0001'.repeat(500),
        x: heavyValues.x,
        y: heavyValues.y,
        width: longestNumberIn(1, 10000),
        height: longestNumberIn(1, 10000),
        rotation: heavyValues.rotation,
        opacity: heavyValues.opacity,
        scale: heavyValues.scale,
        style: { backgroundColor: 'transparent', color: 'transparent', borderRadius: longestNumberIn(0, 10000), fontSize: longestNumberIn(1, 1000), fontWeight: 900 },
      })
    const worstElements = Array.from({ length: 1000 }, (_, i) => worstElement(i))
    const worstTracks = worstElements.flatMap((el, e) =>
      Object.keys(heavyValues).map((property, p) => ({
        id: longId(`t${e}-${p}-`),
        elementId: el.id,
        property,
        keyframes: Array.from({ length: 4 }, (_, k) => ({ id: longId(`k${e}-${p}-${k}-`), time: 599997 + k, value: heavyValues[property], easing: 'easeInOut' })),
      })),
    )
    const worstProject = { ...big, id: '\u0001'.repeat(128), name: 'Worst case', canvas: { width: 960, height: 540, backgroundColor: 'transparent' }, elements: worstElements, animation: { durationMs: 600000, tracks: worstTracks } }
    const worst = Buffer.from(JSON.stringify(worstProject, null, 2))
    await openDialog(page)
    await page.getByTestId('project-import-file').setInputFiles({ name: 'worst.motion.json', mimeType: 'application/json', buffer: worst })
    await dialogClosed(page)
    await page.waitForFunction(() => document.querySelector('[data-testid="project-name"]')?.textContent === 'Worst case', null, { timeout: 60000 })
    check(`the largest project we can build (${worst.length} bytes = ${(worst.length / 1e6).toFixed(2)} MB, under the 10 MB limit) imports`, worst.length < 10_000_000 && (await layerCount(page)) === 1000, `${worst.length} bytes`)
    await waitStatus(page, 'saved')
    check('and it is saved', (await storedProjects(page)).some((record) => record.name === 'Worst case'))
    await page.reload()
    await waitReady(page)
    check('and is complete after a reload (1000 elements, same name), read back through the real database', (await layerCount(page)) === 1000 && (await projectName(page)) === 'Worst case')

    // The limit itself, to the byte: a file of exactly 10 000 000 bytes is read; one byte more is refused without being read.
    const edgeProject = JSON.stringify({ ...big, id: 'edge', name: 'Edge', elements: [], animation: { durationMs: 5000, tracks: [] } })
    const padded = (bytes) => Buffer.concat([Buffer.from(edgeProject), Buffer.alloc(bytes - Buffer.byteLength(edgeProject), 32)]) // trailing spaces are valid JSON
    await openDialog(page)
    await page.getByTestId('project-import-file').setInputFiles({ name: 'edge.motion.json', mimeType: 'application/json', buffer: padded(10_000_000) })
    await dialogClosed(page)
    await page.waitForFunction(() => document.querySelector('[data-testid="project-name"]')?.textContent === 'Edge', null, { timeout: 60000 })
    check('a file of exactly 10 000 000 bytes (the limit) is accepted', (await projectName(page)) === 'Edge')
    await openDialog(page)
    await page.getByTestId('project-import-file').setInputFiles({ name: 'over.motion.json', mimeType: 'application/json', buffer: padded(10_000_001) })
    await page.waitForFunction(() => /too large/.test(document.querySelector('[data-testid="projects-notice"]')?.textContent ?? ''), null, { timeout: 30000 })
    check('and one byte more is refused as too large (the limit is 10 MB), leaving the open project as it was', (await notice(page).innerText()).includes('The file is too large (the limit is 10 MB)') && (await projectName(page)) === 'Edge')
    await page.close()
  }

  // ── Import failures ───────────────────────────────────────────────────
  {
    const page = await namedEditor(open, 'Safe')
    await addElement(page, 'rectangle')
    await waitStatus(page, 'saved')
    await openDialog(page)
    const [exportDownload] = await Promise.all([page.waitForEvent('download'), page.getByTestId('project-export').click()])
    const valid = JSON.parse(readFileSync(await exportDownload.path(), 'utf8'))
    await closeDialog(page)
    await addElement(page, 'circle') // unsaved work: a bad file must not even ask about it
    await openDialog(page)
    const unreadable = [
      ['not JSON', Buffer.from('definitely not json'), /Not valid JSON/],
      ['an empty file', Buffer.from(''), /Not valid JSON|valid/],
      ['JSON that is not a project', Buffer.from('[1,2,3]'), /object|valid|Project/],
      ['a project from a newer version', Buffer.from(JSON.stringify({ ...valid, schemaVersion: 7 })), /newer version/],
      ['a project with a broken element', Buffer.from(JSON.stringify({ ...valid, elements: [{ ...valid.elements[0], width: -4 }] })), /width|Width/i],
      ['duplicate element ids', Buffer.from(JSON.stringify({ ...valid, elements: [valid.elements[0], valid.elements[0]] })), /Duplicate element id/],
      ['a file over the size limit', Buffer.alloc(10_200_000, 32), /too large \(the limit is 10 MB\)/],
    ]
    for (const [label, buffer, expected] of unreadable) {
      const previous = (await notice(page).count()) > 0 ? await notice(page).innerText() : null
      await page.getByTestId('project-import-file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer })
      // Wait for a NEW message (the previous refusal is still on screen until the next one replaces it).
      await page.waitForFunction((before) => {
        const element = document.querySelector('[data-testid="projects-notice"]')
        return element !== null && element.textContent !== before
      }, previous)
      const text = await notice(page).innerText()
      check(`${label}: refused with a message that explains why`, (await notice(page).getAttribute('data-kind')) === 'error' && expected.test(text), text)
      check(`${label}: the open project, its work and the stored projects are unchanged`, (await projectName(page)) === 'Safe' && (await layerCount(page)) === 2 && (await storedProjects(page)).length === 1 && (await page.locator('[data-testid="confirm-dialog"][open]').count()) === 0)
    }
    await page.close()
  }

  // ── Damaged records ───────────────────────────────────────────────────
  {
    const page = await namedEditor(open, 'Healthy')
    const damaged = { id: 'broken-1234567890', name: 'Quarterly pitch', updatedAt: Date.now() + 5000, revision: 4, project: { schemaVersion: 1, id: 'broken-1234567890', half: 'written' } }
    await rawIdb(page, 'put', 'projects', damaged)
    await openDialog(page)
    await closeDialog(page)
    await page.reload()
    await waitReady(page)
    await openDialog(page)
    const damagedRow = row(page, 'Quarterly pitch')
    check('a damaged record is listed by its name, flagged, with the reason', (await damagedRow.getAttribute('data-damaged')) === 'true' && ((await damagedRow.innerText()) ?? '').includes('Cannot be opened'))
    check('it offers backup and delete, but not Open, Rename or Duplicate', (await damagedRow.getByTestId('project-open').count()) === 0 && (await damagedRow.getByTestId('project-rename').count()) === 0 && (await damagedRow.getByTestId('project-duplicate').count()) === 0 && (await damagedRow.getByTestId('project-download-damaged').count()) === 1 && (await damagedRow.getByTestId('project-delete').count()) === 1)
    check('the toolbar tells the user that a saved project could not be opened', ((await page.getByTestId('save-notice').innerText()) ?? '').includes('1 saved project could not be opened'))
    check('the healthy project is still open and listed normally', (await row(page, 'Healthy').getAttribute('data-current')) === 'true')

    const [download] = await Promise.all([page.waitForEvent('download'), damagedRow.getByTestId('project-download-damaged').click()])
    const backup = JSON.parse(readFileSync(await download.path(), 'utf8'))
    check('"Download data" gives the stored record exactly as it is', JSON.stringify(backup) === JSON.stringify(damaged))

    await page.getByTestId('project-new').click()
    await dialogClosed(page)
    await page.waitForTimeout(1500)
    check('creating projects and autosaving never touch the damaged record', JSON.stringify((await storedProjects(page)).find((r) => r.id === damaged.id)) === JSON.stringify(damaged))

    await openDialog(page)
    await row(page, 'Quarterly pitch').getByTestId('project-delete').click()
    check('deleting it warns that it cannot be recovered afterwards and suggests the backup', ((await page.getByTestId('confirm-message').innerText()) ?? '').includes('Download data'))
    await confirmDialog(page, 'confirm-cancel')
    check('Cancel keeps it', (await storedProjects(page)).some((r) => r.id === damaged.id))
    await row(page, 'Quarterly pitch').getByTestId('project-delete').click()
    await confirmDialog(page, 'confirm-ok')
    await row(page, 'Quarterly pitch').waitFor({ state: 'detached' })
    check('confirming removes it', !(await storedProjects(page)).some((r) => r.id === damaged.id))
    await page.waitForFunction(() => document.querySelector('[data-testid="save-notice"]') === null)
    check('and the toolbar notice about it goes away', (await page.getByTestId('save-notice').count()) === 0)
    await page.close()
  }

  // ── Leaving a project whose work cannot be saved ──────────────────────
  {
    const page = await namedEditor(open, 'Alpha')
    await openDialog(page)
    await page.getByTestId('project-new').click()
    await dialogClosed(page)
    await openDialog(page)
    await renameRow(page, 'Untitled Project', 'Beta')
    await closeDialog(page)
    await waitStatus(page, 'saved')
    await failableWrites(page) // reload with writes that can fail; Beta is the open project

    await page.evaluate(() => (window.__failPuts = true))
    await addElement(page, 'rectangle')
    await waitStatus(page, 'error')
    await openDialog(page)
    await row(page, 'Alpha').getByTestId('project-open').click()
    await page.waitForSelector('[data-testid="confirm-dialog"][open]')
    const text = await page.getByTestId('confirm-message').innerText()
    check('when the open project cannot be saved, switching asks before discarding, and says why', text.includes('could not be saved') && text.includes('discard') && text.includes('Export JSON'), text)
    await confirmDialog(page, 'confirm-cancel')
    check('Cancel keeps the project and its unsaved work open', (await projectName(page)) === 'Beta' && (await layerCount(page)) === 1 && (await statusOf(page)) === 'error')

    // Export still works as a way to keep the work.
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('project-export').click()])
    check('the unsaved work can still be exported as a backup', JSON.parse(readFileSync(await download.path(), 'utf8')).elements.length === 1)

    await row(page, 'Alpha').getByTestId('project-open').click()
    await confirmDialog(page, 'confirm-ok')
    await dialogClosed(page)
    check('after the user agrees, the other project opens', (await projectName(page)) === 'Alpha')
    const beta = (await storedProjects(page)).find((record) => record.name === 'Beta')
    check('the discarded edit is not in storage', beta.project.elements.length === 0)
    check('the status describes the project now open, not the earlier failure', (await statusOf(page)) === 'saved')
    await page.close()
  }

  // ── Two tabs ──────────────────────────────────────────────────────────
  {
    const tabA = await namedEditor(open, 'Shared')
    const tabB = await openTab(tabA)
    await addElement(tabA, 'rectangle')
    await waitStatus(tabA, 'saved')
    await addElement(tabB, 'circle')
    await waitStatus(tabB, 'conflict')

    await openDialog(tabB)
    await tabB.getByTestId('project-new').click()
    await tabB.waitForSelector('[data-testid="confirm-dialog"][open]')
    const text = await tabB.getByTestId('confirm-message').innerText()
    check('during a conflict, leaving the project asks first and mentions the other tab', text.includes('another tab') && text.includes('discard'), text)
    await confirmDialog(tabB, 'confirm-cancel')
    await closeDialog(tabB)
    check('Cancel keeps the conflict and the local work', (await statusOf(tabB)) === 'conflict' && (await layerCount(tabB)) === 1)
    await tabB.getByTestId('conflict-keep-copy').click()
    await waitStatus(tabB, 'saved')
    await openDialog(tabB)
    check('"Keep mine as a copy" still works, and both projects are listed', (await rowCount(tabB)) === 2 && (await rowNames(tabB)).some((name) => name.endsWith('(copy)')))
    await tabB.close()
    await tabA.close()
  }

  {
    // Another tab deletes the project this tab has open.
    const tabA = await namedEditor(open, 'Keep')
    await openDialog(tabA)
    await tabA.getByTestId('project-new').click()
    await dialogClosed(tabA)
    await openDialog(tabA)
    await renameRow(tabA, 'Untitled Project', 'Other')
    await closeDialog(tabA)
    await waitStatus(tabA, 'saved')
    const tabB = await openTab(tabA) // opens "Other" (the last opened)
    await openDialog(tabA)
    await row(tabA, 'Other').getByTestId('project-delete').click()
    await confirmDialog(tabA, 'confirm-ok')
    await tabA.waitForFunction(() => document.querySelector('[data-testid="project-name"]')?.textContent === 'Keep')
    await closeDialog(tabA)

    await addElement(tabB, 'rectangle')
    await waitStatus(tabB, 'conflict')
    await tabB.waitForTimeout(1500)
    check('a tab whose project was deleted elsewhere gets a conflict, and does NOT recreate it', (await storedProjects(tabB)).map((r) => r.name).join() === 'Keep')
    await tabB.close()
    await tabA.close()
  }

  // ── Storage that cannot be used ───────────────────────────────────────
  {
    const page = await open()
    await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open('motion-studio', 2)
          request.onupgradeneeded = () => {}
          request.onsuccess = () => {
            request.result.close()
            resolve()
          }
          request.onerror = () => reject(request.error)
        }),
    )
    await page.reload()
    await waitReady(page)
    await page.getByTestId('projects-button').click()
    await page.waitForSelector('[data-testid="projects-dialog"][open]')
    await notice(page).waitFor()
    check('when storage cannot be read, the dialog says so instead of showing a wrong list', (await notice(page).getAttribute('data-kind')) === 'error')
    await page.getByTestId('project-new').click()
    await page.waitForFunction(() => document.querySelector('[data-testid="projects-notice"]')?.textContent?.length > 0)
    check('creating a project fails with a message and the editor is unchanged', (await dialogOpen(page).count()) === 1 && (await projectName(page)) === 'Untitled Project')
    await closeDialog(page)
    await addElement(page, 'rectangle')
    check('the editor itself keeps working', (await layerCount(page)) === 1)
    await page.close()
  }
}
