/**
 * Saving and restoring in the real app, on the browser's real IndexedDB (Phase 1.5, Checkpoint 4).
 *
 * What is checked from the user's side: an edit survives a reload, the save status tells the truth
 * at every moment, autosave writes once for a burst or a whole gesture and never for a cancelled one,
 * Undo and Redo are saved, a failed save is shown and can be retried, two tabs cannot silently
 * overwrite each other (and both recovery choices work), and damaged or unreadable storage never
 * crashes the editor or destroys what is stored.
 *
 * How writes are counted: an init script wraps `IDBObjectStore.put` and counts the calls that go to
 * the `projects` store (`window.__puts`). It can also make them fail (`window.__failPuts`), which is
 * how a full disk is simulated without filling one.
 */
import { readFileSync } from 'node:fs'
import { addElement, canvasEl, readElement } from '../lib.mjs'

export const title = 'Persistence: autosave, recovery, conflicts, failures'

const statusOf = (page) => page.getByTestId('save-status').getAttribute('data-status')
const labelOf = (page) => page.getByTestId('save-status-label').innerText()
const waitStatus = (page, status, timeout = 8000) =>
  page.waitForSelector(`[data-testid="save-status"][data-status="${status}"]`, { timeout })
const waitReady = async (page) => {
  await page.waitForSelector('[data-testid="canvas-stage"]')
  await page.waitForSelector('[data-testid="save-status"]:not([data-status="loading"])')
}
const layerNames = (page) => page.locator('[data-testid^="layer-"] span.truncate').allInnerTexts()
const layerCount = (page) => page.locator('[data-testid^="layer-"]').count()
const puts = (page) => page.evaluate(() => window.__puts ?? 0)

/** Counts (and can fail) every write to the projects store, in this page and after reloads. */
async function instrumentWrites(page) {
  await page.addInitScript(() => {
    window.__puts = 0
    window.__failPuts = false
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'projects') {
        if (window.__failPuts) throw new DOMException('The disk is full', 'QuotaExceededError')
        window.__puts += 1
      }
      return put.apply(this, args)
    }
  })
  await page.reload()
  await waitReady(page)
  await page.evaluate(() => (window.__puts = 0)) // do not count the first project being created
}

/** Reads or writes the raw records in the app's real IndexedDB, bypassing the app. */
function rawIdb(page, op, store, value, key) {
  return page.evaluate(
    async ({ op, store, value, key }) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('motion-studio')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const mode = op === 'getAll' ? 'readonly' : 'readwrite'
      const tx = db.transaction(store, mode)
      const objectStore = tx.objectStore(store)
      const request =
        op === 'getAll' ? objectStore.getAll() : op === 'clear' ? objectStore.clear() : key === undefined ? objectStore.put(value) : objectStore.put(value, key)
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

/** Pretends the tab was hidden or shown again (what `visibilitychange` listeners see). */
const setVisibility = (page, state) =>
  page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value })
    document.dispatchEvent(new Event('visibilitychange'))
  }, state)

/**
 * Makes the app's first IndexedDB open "slow": its success event is held back until `window.__releaseOpen()`.
 * That is how the loading state, which normally lasts a few milliseconds, is held still long enough to test.
 */
async function holdFirstOpen(page) {
  await page.addInitScript(() => {
    window.__releaseOpen = () => {}
    const open = IDBFactory.prototype.open
    let used = false
    IDBFactory.prototype.open = function (...args) {
      const request = open.apply(this, args)
      if (used) return request
      used = true
      request.addEventListener('success', (event) => {
        if (event.__released) return
        event.stopImmediatePropagation()
        window.__releaseOpen = () => {
          const again = new Event('success')
          again.__released = true
          request.dispatchEvent(again)
        }
      })
      return request
    }
  })
}

export async function run({ open, openTab, check }) {
  // ── Save status and surviving a reload ────────────────────────────────
  {
    const page = await open()
    check('a fresh editor shows "Saved" (the first project was created and stored)', (await labelOf(page)) === 'Saved' && (await statusOf(page)) === 'saved')
    check('the editor is not locked once loading has finished', (await page.locator('[inert]').count()) === 0)
    check('the save status is a polite live region', (await page.getByTestId('save-status').getByRole('status').count()) === 1)

    const name = await addElement(page, 'rectangle')
    await page.getByTestId('prop-name').fill('Persisted box')
    await page.getByTestId('prop-name').press('Enter')
    check('right after an edit the status says "Unsaved changes"', (await statusOf(page)) === 'unsaved' && (await labelOf(page)) === 'Unsaved changes')
    await waitStatus(page, 'saved')
    check('a moment later it says "Saved"', (await labelOf(page)) === 'Saved')

    await page.reload()
    await waitReady(page)
    check('after a reload the edit is still there (name in the layers list)', (await layerNames(page)).includes('Persisted box'))
    check('after a reload the element is drawn on the canvas', (await canvasEl(page, 'Persisted box').count()) === 1 && name !== undefined)
    check('after a reload nothing is selected and history is empty (both are memory only)', (await page.locator('[data-selected="true"]').count()) === 0 && !(await page.getByTestId('undo-button').isEnabled()))
    check('after a reload the status is "Saved"', (await statusOf(page)) === 'saved')

    // A second reload without edits changes nothing and stays saved.
    await page.reload()
    await waitReady(page)
    check('reloading twice keeps the same project', (await layerNames(page)).join() === 'Persisted box')
    await page.close()
  }

  // ── Writes are batched: a burst, a gesture, a cancelled gesture ───────
  {
    const page = await open()
    await instrumentWrites(page)

    const name = await addElement(page, 'rectangle')
    await page.getByTestId('prop-name').fill('')
    await page.getByTestId('prop-name').pressSequentially('A burst of keystrokes', { delay: 15 })
    await page.getByTestId('prop-name').press('Enter')
    await waitStatus(page, 'saved')
    const burst = await puts(page)
    check('adding an element and typing a 21-character name wrote storage once or twice, not once per keystroke', burst >= 1 && burst <= 2, `writes: ${burst}`)

    const element = canvasEl(page, 'A burst of keystrokes')
    const box = await element.boundingBox()
    const start = await readElement(page, 'A burst of keystrokes')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 70, { steps: 30 })
    await page.waitForTimeout(1600) // longer than the debounce, with the button still held
    const duringDrag = (await puts(page)) - burst
    check('nothing is written while a drag is still in progress', duringDrag === 0, `writes during the drag: ${duringDrag}`)
    check('the status says "Unsaved changes" during the drag', (await statusOf(page)) === 'unsaved')
    await page.mouse.up()
    await waitStatus(page, 'saved')
    const afterDrag = (await puts(page)) - burst
    check('the finished drag is written exactly once', afterDrag === 1, `writes: ${afterDrag}`)

    const moved = await readElement(page, 'A burst of keystrokes')
    await page.reload()
    await waitReady(page)
    const restored = await readElement(page, 'A burst of keystrokes')
    check('after a reload the element is where the drag left it', moved.x !== start.x && Math.abs(restored.x - moved.x) < 0.01 && Math.abs(restored.y - moved.y) < 0.01, JSON.stringify({ start, moved, restored }))

    // Cancel a drag with Escape: the cancelled position must never be stored.
    await instrumentWrites(page)
    await page.locator('[data-testid^="layer-"]', { hasText: 'A burst of keystrokes' }).click()
    const before = await readElement(page, 'A burst of keystrokes')
    const box2 = await canvasEl(page, 'A burst of keystrokes').boundingBox()
    await page.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2)
    await page.mouse.down()
    await page.mouse.move(box2.x + box2.width / 2 - 150, box2.y + box2.height / 2 + 90, { steps: 20 })
    await page.waitForTimeout(1300)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await page.waitForTimeout(1800)
    const cancelledWrites = await puts(page)
    const after = await readElement(page, 'A burst of keystrokes')
    check('Escape puts the element back where it started', Math.abs(after.x - before.x) < 0.01 && Math.abs(after.y - before.y) < 0.01)
    check('a cancelled drag writes nothing to storage', cancelledWrites === 0, `writes: ${cancelledWrites}`)
    check('and the status stays "Saved"', (await statusOf(page)) === 'saved')
    await page.reload()
    await waitReady(page)
    const reloaded = await readElement(page, 'A burst of keystrokes')
    check('after a reload the cancelled position is not there', Math.abs(reloaded.x - before.x) < 0.01 && Math.abs(reloaded.y - before.y) < 0.01 && name !== undefined)
    await page.close()
  }

  // ── Undo and redo are saved ───────────────────────────────────────────
  {
    const page = await open()
    await addElement(page, 'rectangle')
    await addElement(page, 'circle')
    await waitStatus(page, 'saved')
    await page.getByTestId('undo-button').click()
    check('Undo marks the project as having unsaved changes', (await statusOf(page)) === 'unsaved')
    await waitStatus(page, 'saved')
    await page.reload()
    await waitReady(page)
    check('an undone element stays gone after a reload', (await layerCount(page)) === 1)

    await page.getByTestId('toolbox-text').click()
    await waitStatus(page, 'saved')
    await page.getByTestId('undo-button').click()
    await waitStatus(page, 'saved')
    await page.getByTestId('redo-button').click()
    await waitStatus(page, 'saved')
    await page.reload()
    await waitReady(page)
    check('a redone element is there after a reload', (await layerCount(page)) === 2)
    await page.close()
  }

  // ── A failed save is shown, never called "Saved", and can be retried ──
  {
    const page = await open()
    await instrumentWrites(page)
    await addElement(page, 'rectangle')
    await waitStatus(page, 'saved')

    await page.evaluate(() => (window.__failPuts = true))
    await page.getByTestId('toolbox-circle').click()
    await waitStatus(page, 'error')
    check('a failed save says "Save failed"', (await labelOf(page)) === 'Save failed')
    check('the reason is given to assistive technology and as a tooltip', ((await page.getByTestId('save-status').getByRole('status').getAttribute('title')) ?? '').includes('no storage space'))
    check('a Retry button appears', await page.getByTestId('save-retry').isVisible())
    check('the work is still on screen after the failure', (await layerCount(page)) === 2)
    await page.waitForTimeout(2500)
    check('it never turns to "Saved" by itself while storage keeps failing', (await statusOf(page)) === 'error')

    await page.evaluate(() => (window.__failPuts = false))
    await page.getByTestId('save-retry').click()
    await waitStatus(page, 'saved')
    check('Retry saves once storage works again', (await labelOf(page)) === 'Saved' && (await page.getByTestId('save-retry').count()) === 0)
    await page.reload()
    await waitReady(page)
    check('after the retry a reload shows both elements', (await layerCount(page)) === 2)

    // The next edit retries by itself, too.
    await page.evaluate(() => (window.__failPuts = true))
    await page.getByTestId('toolbox-text').click()
    await waitStatus(page, 'error')
    await page.evaluate(() => (window.__failPuts = false))
    await page.getByTestId('toolbox-button').click()
    await waitStatus(page, 'saved')
    await page.reload()
    await waitReady(page)
    check('the next edit after a failure saves everything, including the earlier unsaved change', (await layerCount(page)) === 4)
    await page.close()
  }

  // ── Leaving the page: a warning only when work is at risk ─────────────
  // The browser's own prompt cannot be driven reliably, so the page's `beforeunload` handler is called
  // the way the browser would, and whether it asked to block the unload is read from the event.
  {
    const asksToStay = (page) =>
      page.evaluate(() => {
        const event = new Event('beforeunload', { cancelable: true })
        window.dispatchEvent(event)
        return event.defaultPrevented
      })
    const page = await open()
    await instrumentWrites(page)
    await addElement(page, 'rectangle')
    await waitStatus(page, 'saved')
    check('leaving with everything saved is not blocked', !(await asksToStay(page)))

    await page.evaluate(() => (window.__failPuts = true))
    await page.getByTestId('toolbox-circle').click()
    await waitStatus(page, 'error')
    check('leaving after a failed save asks for confirmation', await asksToStay(page))
    await page.evaluate(() => (window.__failPuts = false))
    await page.getByTestId('save-retry').click()
    await waitStatus(page, 'saved')
    check('once the retry has saved, leaving is not blocked again', !(await asksToStay(page)))
    await page.close()
  }

  // ── Hiding the page saves at once, without waiting for the debounce ──
  {
    const page = await open()
    await addElement(page, 'rectangle')
    check('there are unsaved changes before the page is hidden', (await statusOf(page)) === 'unsaved')
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await waitStatus(page, 'saved', 700) // well under the one-second debounce
    check('hiding the page writes immediately', (await statusOf(page)) === 'saved')
    await page.close()
  }

  // ── Hiding the page mid-gesture writes the last COMPLETED state ───────
  {
    const page = await open()
    await addElement(page, 'rectangle')
    await waitStatus(page, 'saved')
    const circle = await addElement(page, 'circle') // finished, but not saved yet
    const start = await readElement(page, circle)
    const box = await canvasEl(page, circle).boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 130, box.y + box.height / 2 + 80, { steps: 20 })
    const mid = await readElement(page, circle)
    await setVisibility(page, 'hidden')
    await page.waitForTimeout(700)
    const stored = (await rawIdb(page, 'getAll', 'projects'))[0].project.elements
    const storedCircle = stored.find((element) => element.name === circle)
    check('hiding the page mid-drag writes the edits that were already finished (the added circle is stored)', stored.length === 2 && storedCircle !== undefined, `stored: ${stored.map((e) => e.name).join()}`)
    check('the unfinished drag was NOT written: the stored circle is still at its starting position', storedCircle && Math.abs(storedCircle.x - start.x) < 0.01 && Math.abs(storedCircle.y - start.y) < 0.01 && mid.x !== start.x, JSON.stringify({ start, mid, storedCircle: storedCircle && { x: storedCircle.x, y: storedCircle.y } }))
    check('the status still says "Unsaved changes", because the drag is not stored', (await statusOf(page)) === 'unsaved')
    await setVisibility(page, 'visible')
    await page.mouse.up()
    await waitStatus(page, 'saved')
    const done = (await rawIdb(page, 'getAll', 'projects'))[0].project.elements.find((element) => element.name === circle)
    check('finishing the drag saves it as usual', done && Math.abs(done.x - mid.x) < 0.01)
    await page.close()
  }

  {
    const page = await open()
    await addElement(page, 'rectangle')
    await page.getByTestId('prop-name').fill('Before')
    await page.getByTestId('prop-name').press('Enter')
    await waitStatus(page, 'saved')
    await page.getByTestId('prop-name').focus()
    await page.getByTestId('prop-name').pressSequentially('Half typed', { delay: 10 })
    await setVisibility(page, 'hidden')
    await page.waitForTimeout(700)
    const name = (await rawIdb(page, 'getAll', 'projects'))[0].project.elements[0].name
    check('hiding the page while a name is half typed does not store the half-typed name', name === 'Before', name)
    await setVisibility(page, 'visible')
    await page.getByTestId('prop-name').press('Enter')
    await waitStatus(page, 'saved')
    check('leaving the field saves the finished name', (await rawIdb(page, 'getAll', 'projects'))[0].project.elements[0].name === 'Half typed')
    await page.close()
  }

  // ── The editor is locked while the saved project loads ────────────────
  {
    const page = await open()
    await addElement(page, 'rectangle')
    await waitStatus(page, 'saved')
    await holdFirstOpen(page)
    await page.reload()
    await page.waitForSelector('[data-testid="canvas-stage"]')
    check('while storage is still opening the status says "Loading…"', (await statusOf(page)) === 'loading' && (await labelOf(page)) === 'Loading…')
    check('the editor is marked inert and busy', (await page.locator('[inert][aria-busy="true"]').count()) === 1)
    check('the toolbox sits inside the inert area', await page.getByTestId('toolbox-rectangle').evaluate((node) => node.closest('[inert]') !== null))
    const clicked = await page.getByTestId('toolbox-rectangle').click({ timeout: 1200 }).then(() => true, () => false)
    check('clicking a toolbox button does nothing while loading', !clicked)
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    check('Tab cannot move focus into the editor while loading', await page.evaluate(() => document.activeElement?.closest('[inert]') == null))
    check('no element was added to the temporary empty project', (await layerCount(page)) === 0)

    await page.evaluate(() => window.__releaseOpen())
    await waitReady(page)
    check('once loaded the lock is gone', (await page.locator('[inert]').count()) === 0)
    check('the saved project is shown, and the blocked click changed nothing', (await layerCount(page)) === 1 && (await statusOf(page)) === 'saved')
    const clickedNow = await page.getByTestId('toolbox-circle').click({ timeout: 3000 }).then(() => true, () => false)
    check('the editor works again after loading', clickedNow && (await layerCount(page)) === 2)
    await page.close()
  }

  // ── Two tabs: a stale save is a conflict, not an overwrite ────────────
  {
    const tabA = await open()
    await addElement(tabA, 'rectangle')
    await waitStatus(tabA, 'saved')
    const tabB = await openTab(tabA)
    check('the second tab opens the same project', (await layerCount(tabB)) === 1)

    await addElement(tabA, 'circle')
    await waitStatus(tabA, 'saved') // tab A saves revision 2
    await addElement(tabB, 'text') // tab B still holds revision 1
    await waitStatus(tabB, 'conflict')
    check('the tab with the stale copy shows "Changed in another tab"', (await labelOf(tabB)) === 'Changed in another tab')
    check('both recovery choices are offered', (await tabB.getByTestId('conflict-load-latest').isVisible()) && (await tabB.getByTestId('conflict-keep-copy').isVisible()))
    check('the conflicting tab keeps its own work on screen', (await layerCount(tabB)) === 2 && (await layerNames(tabB)).some((n) => n.startsWith('Text')))

    await tabB.waitForTimeout(2500)
    check('autosave stays paused while the conflict is unresolved', (await statusOf(tabB)) === 'conflict')
    await tabA.reload()
    await waitReady(tabA)
    check('the other tab\'s saved work was not overwritten', (await layerCount(tabA)) === 2 && (await layerNames(tabA)).some((n) => n.startsWith('Circle')))

    const originalName = await tabA.getByTestId('project-name').innerText()
    await tabB.getByTestId('conflict-keep-copy').click()
    await waitStatus(tabB, 'saved')
    check('"Keep mine as a copy" saves the local version under a new name', (await tabB.getByTestId('project-name').innerText()) === `${originalName} (copy)`)
    check('the copy has the local work', (await layerNames(tabB)).some((n) => n.startsWith('Text')))
    await tabB.reload()
    await waitReady(tabB)
    check('after a reload that tab opens the copy', (await tabB.getByTestId('project-name').innerText()).endsWith('(copy)') && (await layerNames(tabB)).some((n) => n.startsWith('Text')))
    // A reload opens whichever project was opened LAST (now the copy), so the original is read from storage.
    const stored = await rawIdb(tabA, 'getAll', 'projects')
    const original = stored.find((record) => record.name === originalName)
    const types = original?.project.elements.map((element) => element.type).sort().join()
    check('the original project is still exactly what the other tab saved, and the copy is stored beside it', stored.length === 2 && types === 'circle,rectangle', `${stored.length} records, original has ${types}`)
    await tabB.close()
    await tabA.close()
  }

  {
    const tabA = await open()
    await addElement(tabA, 'rectangle')
    await waitStatus(tabA, 'saved')
    const tabB = await openTab(tabA)
    await addElement(tabA, 'circle')
    await waitStatus(tabA, 'saved')
    await addElement(tabB, 'text')
    await waitStatus(tabB, 'conflict')

    await tabB.getByTestId('conflict-load-latest').click()
    await tabB.waitForSelector('[data-testid="confirm-dialog"][open]')
    const warning = await tabB.getByTestId('confirm-message').innerText()
    check('"Load latest" asks first, and says that local changes are discarded and cannot be recovered', warning.includes('discarded') && warning.includes('cannot be recovered') && warning.includes('Keep mine as a copy'), warning)
    await tabB.getByTestId('confirm-cancel').click()
    await tabB.waitForSelector('[data-testid="confirm-dialog"]', { state: 'hidden' })
    check('Cancel keeps the conflict and the local work', (await statusOf(tabB)) === 'conflict' && (await layerNames(tabB)).some((n) => n.startsWith('Text')))
    await tabB.getByTestId('conflict-load-latest').click()
    await tabB.waitForSelector('[data-testid="confirm-dialog"][open]')
    await tabB.getByTestId('confirm-ok').click()
    await waitStatus(tabB, 'saved')
    const names = await layerNames(tabB)
    check('"Load latest" shows the other tab\'s version and drops the local change', names.length === 2 && names.some((n) => n.startsWith('Circle')) && !names.some((n) => n.startsWith('Text')), names.join())
    check('after "Load latest" history is empty and nothing is selected', !(await tabB.getByTestId('undo-button').isEnabled()) && (await tabB.locator('[data-selected="true"]').count()) === 0)
    await addElement(tabB, 'button')
    await waitStatus(tabB, 'saved')
    await tabA.reload()
    await waitReady(tabA)
    check('editing continues and saves after "Load latest"', (await layerCount(tabA)) === 3)
    await tabB.close()
    await tabA.close()
  }

  // ── A project saved by the previous version of the app (schema version 1) ──
  {
    const page = await open()
    await rawIdb(page, 'clear', 'projects')
    const v1 = JSON.parse(readFileSync(new URL('../../../src/domain/fixtures/projectV1.motion.json', import.meta.url), 'utf8'))
    const record = { id: v1.id, name: v1.name, updatedAt: Date.now(), revision: 4, project: v1 }
    await rawIdb(page, 'put', 'projects', record)
    await rawIdb(page, 'put', 'settings', v1.id, 'lastOpenedProjectId')
    await page.reload()
    await waitReady(page)
    check('a project saved by the previous version opens, with all its elements', (await statusOf(page)) === 'saved' && (await layerCount(page)) === 2 && (await layerNames(page)).join() === 'Text 1,Rectangle 1')
    check('it is not reported as unreadable', (await page.getByTestId('save-notice').count()) === 0)
    const [rectangle] = v1.elements
    const drawn = await readElement(page, rectangle.name)
    check('the elements look exactly as they did (same position, size, rotation and opacity)', drawn.x === rectangle.x && drawn.y === rectangle.y && drawn.w === rectangle.width && drawn.h === rectangle.height && drawn.r === rectangle.rotation && drawn.opacity === rectangle.opacity)
    check('opening it did not rewrite the stored record: still version 1, same revision', JSON.stringify(await rawIdb(page, 'getAll', 'projects')) === JSON.stringify([record]))
    await addElement(page, 'circle')
    await waitStatus(page, 'saved')
    const [after] = await rawIdb(page, 'getAll', 'projects')
    check('the first edit saves it as version 2: scale 1 on every element and an empty animation', after.project.schemaVersion === 2 && after.revision === 5 && after.project.elements.every((e) => e.scale === 1) && after.project.animation.tracks.length === 0 && after.project.animation.durationMs === 5000)
    check('and the old ids and values are unchanged', v1.elements.every((old, i) => after.project.elements[i].id === old.id && after.project.elements[i].x === old.x && after.project.elements[i].opacity === old.opacity))
    await page.close()
  }

  // ── Legacy ids: version 1 accepted any element id and any project id ──
  {
    const page = await open()
    await rawIdb(page, 'clear', 'projects')
    const v1 = JSON.parse(readFileSync(new URL('../../../src/domain/fixtures/projectV1.motion.json', import.meta.url), 'utf8'))
    const oddIds = ['my element / 1', 'a-very-long-descriptive-element-name-that-goes-on-and-on-and-on-forever', '图层 1 😀']
    const odd = { ...v1, elements: oddIds.map((id, index) => ({ ...v1.elements[0], id, name: `Layer ${index} 图层 😀 / "q"` })) }
    const record = { id: v1.id, name: 'Odd ids', updatedAt: Date.now(), revision: 6, project: odd }
    await rawIdb(page, 'put', 'projects', record)
    await rawIdb(page, 'put', 'settings', v1.id, 'lastOpenedProjectId')
    await page.reload()
    await waitReady(page)
    check('a version 1 project whose element ids version 2 refuses opens, with every layer and its Unicode name', (await statusOf(page)) === 'saved' && (await layerNames(page)).join('|') === [2, 1, 0].map((i) => `Layer ${i} 图层 😀 / "q"`).join('|'))
    const shownIds = await page.locator('[data-element-id]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-element-id')))
    check('its elements got valid, unique ids (letters, digits and . _ : - only, at most 48 characters)', shownIds.length === 3 && new Set(shownIds).size === 3 && shownIds.every((id) => /^[A-Za-z0-9._:-]{1,48}$/.test(id)), JSON.stringify(shownIds))
    check('opening it did not rewrite the stored record: the original ids are still there', JSON.stringify(await rawIdb(page, 'getAll', 'projects')) === JSON.stringify([record]))
    await addElement(page, 'circle')
    await waitStatus(page, 'saved')
    const [after] = await rawIdb(page, 'getAll', 'projects')
    const savedIds = after.project.elements.map((e) => e.id)
    check('the first edit saves it as version 2 with those replaced ids, in the same order', after.project.schemaVersion === 2 && savedIds.slice(0, 3).join() === shownIds.join() && new Set(savedIds).size === 4, JSON.stringify(savedIds))
    await page.reload()
    await waitReady(page)
    const reloadedIds = await page.locator('[data-element-id]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-element-id')))
    check('and after a reload the ids are the same (stable, nothing is generated again)', reloadedIds.length === 4 && shownIds.every((id) => reloadedIds.includes(id)))

    // A legacy PROJECT id longer than 128 characters can no longer be opened. It must be reported, kept exactly, and never overwritten.
    const longId = 'legacy-project-id-'.repeat(12) // 216 characters
    const legacy = { id: longId, name: 'Legacy long id', updatedAt: Date.now() + 500000, revision: 9, project: { ...v1, id: longId } }
    await rawIdb(page, 'put', 'projects', legacy)
    await rawIdb(page, 'put', 'settings', longId, 'lastOpenedProjectId')
    await page.reload()
    await waitReady(page)
    check('with such a record last opened, the editor still starts, on the newest project that can be read', (await statusOf(page)) === 'saved' && (await layerCount(page)) === 4)
    check('and it says that one saved project could not be opened', ((await page.getByTestId('save-notice').innerText()) ?? '').includes('1 saved project could not be opened'))
    await addElement(page, 'button')
    await waitStatus(page, 'saved')
    await page.reload()
    await waitReady(page)
    const records = await rawIdb(page, 'getAll', 'projects')
    check('the legacy record is still in storage, byte for byte as it was, after editing, saving and reloading', JSON.stringify(records.find((r) => r.id === longId)) === JSON.stringify(legacy))
    await page.close()
  }

  // ── Damaged and unreadable storage ────────────────────────────────────
  {
    const page = await open()
    await addElement(page, 'rectangle')
    await page.getByTestId('prop-name').fill('Good project')
    await page.getByTestId('prop-name').press('Enter')
    await waitStatus(page, 'saved')

    const broken = { id: 'broken', name: 'Broken', updatedAt: Date.now() + 100000, revision: 1, project: { schemaVersion: 1, id: 'broken' } }
    const future = { id: 'future', name: 'From the future', updatedAt: Date.now() + 200000, revision: 1, project: { schemaVersion: 99, id: 'future', name: 'x', canvas: {}, elements: [] } }
    await rawIdb(page, 'put', 'projects', broken)
    await rawIdb(page, 'put', 'projects', future)
    await rawIdb(page, 'put', 'settings', 'broken', 'lastOpenedProjectId')
    await page.reload()
    await waitReady(page)
    check('with damaged records stored, the editor still opens', (await statusOf(page)) === 'saved')
    check('it opens the newest project that CAN be read', (await layerNames(page)).includes('Good project'))
    check('it tells the user how many saved projects could not be opened', ((await page.getByTestId('save-notice').innerText()) ?? '').includes('2 saved projects could not be opened'))
    await addElement(page, 'circle')
    await waitStatus(page, 'saved')
    const records = await rawIdb(page, 'getAll', 'projects')
    const byId = Object.fromEntries(records.map((r) => [r.id, r]))
    check('the damaged records are still in storage, unchanged', JSON.stringify(byId.broken) === JSON.stringify(broken) && JSON.stringify(byId.future) === JSON.stringify(future))
    await page.close()
  }

  {
    const page = await open()
    await rawIdb(page, 'clear', 'projects')
    const broken = { id: 'broken', name: 'Broken', updatedAt: 5, revision: 1, project: 'not a project' }
    await rawIdb(page, 'put', 'projects', broken)
    await rawIdb(page, 'put', 'settings', 'broken', 'lastOpenedProjectId')
    await page.reload()
    await waitReady(page)
    check('when ONLY damaged records exist, a new empty project is started beside them', (await statusOf(page)) === 'saved' && (await layerCount(page)) === 0)
    await addElement(page, 'rectangle')
    await waitStatus(page, 'saved')
    const records = await rawIdb(page, 'getAll', 'projects')
    check('the damaged record was not overwritten or deleted, and the new project is stored next to it', records.length === 2 && JSON.stringify(records.find((r) => r.id === 'broken')) === JSON.stringify(broken))
    await page.close()
  }

  {
    // The database cannot be opened at all (a newer database version exists): the editor must still work.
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
    check('if the database cannot be opened, the status is "Save failed" with the reason', (await statusOf(page)) === 'error' && ((await page.getByTestId('save-status').getByRole('status').getAttribute('title')) ?? '').includes('could not be opened'))
    await addElement(page, 'rectangle')
    check('the editor still works in memory', (await layerCount(page)) === 1)
    await page.waitForTimeout(1600)
    check('and keeps reporting the failure honestly instead of "Saved"', (await statusOf(page)) === 'error')
    await page.close()
  }
}
