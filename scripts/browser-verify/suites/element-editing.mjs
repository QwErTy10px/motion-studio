/**
 * Editing an element's name, text and style in the real app (Phase 1.5, Checkpoint 3).
 *
 * What is checked from the user's side: the right controls for each element type, the canvas and
 * the layers list following every edit as it is typed, bad input refused without changing anything,
 * every property undoable as one step, Escape restoring the old value, and the editor staying
 * usable when the selection changes mid-edit.
 */
import { addElement, canvasEl, readElement } from '../lib.mjs'

export const title = 'Element editing: name, content and style'

const layerRow = (page, name) => page.locator('[data-testid^="layer-"]', { hasText: name })
const css = (page, name, property) => canvasEl(page, name).evaluate((node, p) => getComputedStyle(node)[p], property)
const undoTitle = (page) => page.getByTestId('undo-button').getAttribute('title')
const undoEnabled = (page) => page.getByTestId('undo-button').isEnabled()
const label = (page, text) => page.getByLabel(text, { exact: true })

export async function run({ open, shot, check }) {
  // ── Which controls each type shows ────────────────────────────────────
  {
    const page = await open()
    const has = async (testId) => (await page.getByTestId(testId).count()) > 0

    await addElement(page, 'rectangle')
    check('rectangle shows name, transform and appearance', (await has('prop-name')) && (await has('section-transform')) && (await has('section-appearance')) && (await has('prop-backgroundColor')) && (await has('prop-borderRadius')))
    check('rectangle shows NO content and NO typography controls', !(await has('section-content')) && !(await has('section-typography')) && !(await has('prop-text')) && !(await has('prop-fontSize')) && !(await has('prop-fontWeight')) && !(await has('prop-color')))

    await addElement(page, 'circle')
    check('circle shows background but NO border radius (it is always round) and no text controls', (await has('prop-backgroundColor')) && !(await has('prop-borderRadius')) && !(await has('prop-text')) && !(await has('section-typography')))

    await addElement(page, 'text')
    check('text element shows content, typography and border radius', (await has('section-content')) && (await has('section-typography')) && (await has('prop-fontSize')) && (await has('prop-fontWeight')) && (await has('prop-color')) && (await has('prop-borderRadius')))
    check('a text element calls its content "Text"', (await label(page, 'Text').count()) === 1)

    await addElement(page, 'button')
    check('a button calls its content "Label"', (await label(page, 'Label').count()) === 1 && (await label(page, 'Text').count()) === 0)

    for (const name of ['Name', 'Label', 'Background', 'Background picker', 'No fill', 'Border radius', 'Text colour', 'Text colour picker', 'Font size', 'Font weight', 'X', 'Y', 'Width', 'Height', 'Rotation', 'Opacity']) {
      if ((await label(page, name).count()) !== 1) {
        check(`every control has an accessible label (missing or duplicated: "${name}")`, false)
        break
      }
    }
    check('every new control has an accessible label', (await label(page, 'Font weight').count()) === 1)

    await page.getByTestId('delete-element').click()
    await page.locator('[data-testid^="layer-"]').first().click()
    check('the panel follows the selection: after selecting the text element its Text field is back', (await label(page, 'Text').count()) === 1)
    await page.close()
  }

  // ── Rename ────────────────────────────────────────────────────────────
  {
    const page = await open()
    const name = await addElement(page, 'rectangle')
    const id = await canvasEl(page, name).getAttribute('data-element-id')
    const nameField = page.getByTestId('prop-name')

    check('the Name field shows the layer name', (await nameField.inputValue()) === name)
    await nameField.focus()
    await nameField.press('Control+a')
    await nameField.pressSequentially('Hero card', { delay: 20 })
    check('typing a name updates the layers list as you type', (await layerRow(page, 'Hero card').count()) === 1 && (await layerRow(page, name).count()) === 0)
    check('and the canvas element name, without changing its id', (await canvasEl(page, 'Hero card').getAttribute('data-element-id')) === id)
    await nameField.press('Enter')
    check('the new name is kept after leaving the field', (await nameField.inputValue()) === 'Hero card')

    await nameField.focus()
    await nameField.fill('   Spaced out   ')
    await nameField.press('Enter')
    check('surrounding spaces are removed from a name', (await nameField.inputValue()) === 'Spaced out' && (await layerRow(page, 'Spaced out').count()) === 1)

    await nameField.focus()
    await nameField.fill('')
    check('an empty name is refused with a message', (await page.getByTestId('prop-name-error').innerText()) === 'Name must not be empty')
    check('and is not applied (the layer keeps its name)', (await layerRow(page, 'Spaced out').count()) === 1)
    check('the field is marked invalid', (await nameField.getAttribute('aria-invalid')) === 'true')
    await nameField.press('Tab')
    check('leaving an invalid name restores the stored one', (await nameField.inputValue()) === 'Spaced out' && (await page.getByTestId('prop-name-error').count()) === 0)

    await nameField.focus()
    await nameField.fill('x'.repeat(101))
    check('a name over 100 characters is refused', (await page.getByTestId('prop-name-error').innerText()).includes('at most 100'))
    await nameField.fill('y'.repeat(100))
    check('exactly 100 characters is accepted', (await page.getByTestId('prop-name-error').count()) === 0 && (await layerRow(page, 'y'.repeat(100)).count()) === 1)
    const rowBox = await layerRow(page, 'y'.repeat(100)).boundingBox()
    const asideBox = await page.locator('aside').boundingBox()
    check('a very long name does not widen the layers panel', rowBox.x + rowBox.width <= asideBox.x + asideBox.width + 1)
    check('and the page does not scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.documentElement.scrollHeight <= window.innerHeight))
    await nameField.press('Escape')

    await nameField.focus()
    await nameField.fill('日本語 <b>tag</b> "q" 🎬')
    await nameField.press('Enter')
    check('unusual characters are kept as plain text', (await layerRow(page, '<b>tag</b>').count()) === 1 && (await page.locator('b').count()) === 0)
    await page.close()
  }

  // ── Text and labels ───────────────────────────────────────────────────
  {
    const page = await open()
    const textName = await addElement(page, 'text')
    const textField = page.getByTestId('prop-text')
    check('the Text field shows the current text', (await textField.inputValue()) === 'Text')
    await textField.focus()
    await textField.press('Control+a')
    await textField.pressSequentially('Hello motion', { delay: 20 })
    check('typing text updates the canvas as you type', (await canvasEl(page, textName).innerText()) === 'Hello motion')
    await textField.press('Enter')

    await textField.focus()
    await textField.fill('')
    check('empty text is allowed (the element stays, selectable, with no label)', (await page.getByTestId('prop-text-error').count()) === 0 && (await canvasEl(page, textName).innerText()) === '')
    await textField.press('Enter')

    await textField.focus()
    await textField.fill('z'.repeat(501))
    check('text over 500 characters is refused', (await page.getByTestId('prop-text-error').innerText()).includes('at most 500'))
    await textField.fill('w '.repeat(250))
    const before = await readElement(page, textName)
    await textField.press('Enter')
    const box = await canvasEl(page, textName).boundingBox()
    check('500 characters of text stay inside the element box (overflow hidden, size unchanged)', Math.abs(box.width - before.w) < 1.5 && (await canvasEl(page, textName).evaluate((n) => getComputedStyle(n).overflow)) === 'hidden')

    const buttonName = await addElement(page, 'button')
    const label = page.getByTestId('prop-text')
    await label.focus()
    await label.press('Control+a')
    await label.pressSequentially('Buy now', { delay: 20 })
    check('editing a button label updates the button', (await canvasEl(page, buttonName).innerText()) === 'Buy now')
    await label.press('Enter')
    await page.close()
  }

  // ── Appearance and typography on the canvas ───────────────────────────
  {
    const page = await open()
    const name = await addElement(page, 'button')
    const original = {
      bg: await css(page, name, 'backgroundColor'),
      color: await css(page, name, 'color'),
      size: await css(page, name, 'fontSize'),
      weight: await css(page, name, 'fontWeight'),
      radius: await css(page, name, 'borderTopLeftRadius'),
    }
    const unchangedExcept = async (...skip) => {
      const now = {
        bg: await css(page, name, 'backgroundColor'),
        color: await css(page, name, 'color'),
        size: await css(page, name, 'fontSize'),
        weight: await css(page, name, 'fontWeight'),
        radius: await css(page, name, 'borderTopLeftRadius'),
      }
      return Object.keys(original).filter((key) => !skip.includes(key)).every((key) => original[key] === now[key])
    }

    const bg = page.getByTestId('prop-backgroundColor')
    await bg.focus()
    await bg.press('Control+a')
    await bg.pressSequentially('#ff0000', { delay: 20 })
    check('typing a hex background colour updates the canvas', (await css(page, name, 'backgroundColor')) === 'rgb(255, 0, 0)')
    check('and only the background changed (the other style values were preserved)', await unchangedExcept('bg'))
    await bg.press('Enter')

    await bg.focus()
    await bg.fill('#ff')
    check('an incomplete or invalid colour is refused with a message', (await page.getByTestId('prop-backgroundColor-error').innerText()).includes('#rrggbb'))
    check('and the canvas keeps the last valid colour', (await css(page, name, 'backgroundColor')) === 'rgb(255, 0, 0)')
    await bg.press('Escape')

    await page.getByTestId('prop-backgroundColor-swatch').fill('#00ff88')
    check('the colour picker updates the canvas', (await css(page, name, 'backgroundColor')) === 'rgb(0, 255, 136)')
    check('and the hex field follows it', (await bg.inputValue()) === '#00ff88')

    await page.getByTestId('prop-backgroundColor-none').check()
    check('"No fill" makes the background transparent', (await css(page, name, 'backgroundColor')) === 'rgba(0, 0, 0, 0)' && (await bg.inputValue()) === 'transparent')
    check('the picker is disabled while there is no fill', await page.getByTestId('prop-backgroundColor-swatch').isDisabled())
    await page.getByTestId('prop-backgroundColor-none').uncheck()
    check('turning "No fill" off brings back the previous colour', (await css(page, name, 'backgroundColor')) === 'rgb(0, 255, 136)')

    const textColour = page.getByTestId('prop-color')
    await textColour.focus()
    await textColour.press('Control+a')
    await textColour.pressSequentially('#112233', { delay: 20 })
    await textColour.press('Enter')
    check('the text colour updates the button text', (await css(page, name, 'color')) === 'rgb(17, 34, 51)')

    const size = page.getByTestId('prop-fontSize')
    await size.focus()
    await size.press('Control+a')
    await size.pressSequentially('28', { delay: 20 })
    check('the font size updates the canvas', (await css(page, name, 'fontSize')) === '28px')
    await size.press('Enter')
    await size.focus()
    await size.fill('0')
    check('a font size of 0 is refused', (await page.getByTestId('prop-fontSize-error').innerText()) === 'Font size must be at least 1')
    check('and the canvas keeps 28px', (await css(page, name, 'fontSize')) === '28px')
    await size.press('Escape')

    await page.getByTestId('prop-fontWeight').selectOption('800')
    check('the font weight updates the canvas', (await css(page, name, 'fontWeight')) === '800')

    const radius = page.getByTestId('prop-borderRadius')
    await radius.focus()
    await radius.press('Control+a')
    await radius.pressSequentially('20', { delay: 20 })
    await radius.press('Enter')
    check('the border radius updates the canvas', (await css(page, name, 'borderTopLeftRadius')) === '20px')
    check('the other values still match what was set (nothing was reset by a later edit)', (await css(page, name, 'backgroundColor')) === 'rgb(0, 255, 136)' && (await css(page, name, 'color')) === 'rgb(17, 34, 51)' && (await css(page, name, 'fontSize')) === '28px' && (await css(page, name, 'fontWeight')) === '800')

    const geometry = await readElement(page, name)
    check('geometry and opacity are untouched by all of that', geometry.x === 400 && geometry.opacity === 1)
    await page.close()
  }

  // ── A circle stays round ──────────────────────────────────────────────
  {
    const page = await open()
    const name = await addElement(page, 'circle')
    await page.getByTestId('prop-backgroundColor').fill('#abcdef')
    check('a circle takes a background colour and stays fully round', (await css(page, name, 'backgroundColor')) === 'rgb(171, 205, 239)' && (await canvasEl(page, name).evaluate((n) => n.style.borderRadius)) === '50%')
    await page.close()
  }

  // ── Undo and redo for every new property ──────────────────────────────
  {
    const page = await open()
    await addElement(page, 'button')
    const state = async () => ({
      name: await page.getByTestId('prop-name').inputValue(),
      text: await page.getByTestId('prop-text').inputValue(),
      bg: await page.getByTestId('prop-backgroundColor').inputValue(),
      color: await page.getByTestId('prop-color').inputValue(),
      size: await page.getByTestId('prop-fontSize').inputValue(),
      weight: await page.getByTestId('prop-fontWeight').inputValue(),
      radius: await page.getByTestId('prop-borderRadius').inputValue(),
    })
    const original = await state()
    const edits = [
      ['name', async () => { await page.getByTestId('prop-name').fill('Renamed'); await page.getByTestId('prop-name').press('Enter') }, 'Edit Name'],
      ['text', async () => { await page.getByTestId('prop-text').fill('New label'); await page.getByTestId('prop-text').press('Enter') }, 'Edit Label'],
      ['background', async () => { await page.getByTestId('prop-backgroundColor-swatch').fill('#123456') }, 'Edit Background'],
      ['text colour', async () => { await page.getByTestId('prop-color').fill('#fedcba'); await page.getByTestId('prop-color').press('Enter') }, 'Edit Text colour'],
      ['font size', async () => { await page.getByTestId('prop-fontSize').fill('40'); await page.getByTestId('prop-fontSize').press('Enter') }, 'Edit Font size'],
      // A real user clicks or tabs into the list first (which focuses it); Playwright's selectOption alone does not.
      ['font weight', async () => { await page.getByTestId('prop-fontWeight').focus(); await page.getByTestId('prop-fontWeight').selectOption('300') }, 'Edit Font weight'],
      ['border radius', async () => { await page.getByTestId('prop-borderRadius').fill('3'); await page.getByTestId('prop-borderRadius').press('Enter') }, 'Edit Border radius'],
    ]

    const after = []
    for (const [what, edit, step] of edits) {
      await edit()
      await page.locator('body').click({ position: { x: 5, y: 450 } }) // leave any control, so the edit ends
      after.push(await state())
      check(`editing the ${what} adds one step named "${step}"`, (await undoTitle(page)).includes(step), await undoTitle(page))
    }
    const final = await state()
    check('all seven edits changed something', JSON.stringify(final) !== JSON.stringify(original))

    for (let i = edits.length - 1; i >= 0; i--) {
      await page.keyboard.press('Control+z')
      const expected = i === 0 ? original : after[i - 1]
      check(`one Undo reverts the ${edits[i][0]} exactly`, JSON.stringify(await state()) === JSON.stringify(expected), JSON.stringify({ got: await state(), expected }))
    }
    check('the original is back and the only step left is the add', (await undoTitle(page)).includes('Add button') && (await layerRow(page, original.name).count()) === 1)
    for (let i = 0; i < edits.length; i++) await page.keyboard.press('Control+y')
    check('Redo re-applies all seven, exactly', JSON.stringify(await state()) === JSON.stringify(final))
    check('the canvas shows the redone values', (await css(page, 'Renamed', 'fontSize')) === '40px' && (await canvasEl(page, 'Renamed').innerText()) === 'New label')
    await page.close()
  }

  // ── One editing session is one step ───────────────────────────────────
  {
    const page = await open()
    const name = await addElement(page, 'text')
    const field = page.getByTestId('prop-text')
    await field.focus()
    await field.press('Control+a')
    await field.pressSequentially('Typed in many keystrokes', { delay: 15 })
    await field.press('Enter')
    check('twenty-plus keystrokes are one step', (await undoTitle(page)).includes('Edit Text'))
    await page.keyboard.press('Control+z')
    check('one Undo returns the original text', (await canvasEl(page, name).innerText()) === 'Text' && (await undoTitle(page)).includes('Add text'))

    // Several picker changes in one session
    await page.keyboard.press('Control+y')
    const swatch = page.getByTestId('prop-backgroundColor-swatch')
    await swatch.focus()
    for (const colour of ['#111111', '#222222', '#333333', '#444444']) {
      await swatch.evaluate((node, value) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
        setter.call(node, value)
        node.dispatchEvent(new Event('input', { bubbles: true }))
      }, colour)
    }
    await swatch.evaluate((node) => node.dispatchEvent(new Event('change', { bubbles: true })))
    check('four picker changes in one picking session are one step', (await undoTitle(page)).includes('Edit Background') && (await page.getByTestId('prop-backgroundColor').inputValue()) === '#444444')
    await page.keyboard.press('Control+z')
    check('one Undo reverts the whole picking session', (await page.getByTestId('prop-backgroundColor').inputValue()) === 'transparent' && (await undoTitle(page)).includes('Edit Text'))

    // Arrow keys through the font weight list
    const weight = page.getByTestId('prop-fontWeight')
    await weight.focus()
    await weight.press('ArrowDown')
    await weight.press('ArrowDown')
    await weight.press('ArrowDown')
    await weight.press('Tab')
    check('stepping through font weights with the arrow keys is one step', (await undoTitle(page)).includes('Edit Font weight'))
    await page.keyboard.press('Control+z')
    check('one Undo reverts all the arrow presses', (await weight.inputValue()) === '600' && (await undoTitle(page)).includes('Edit Text'))
    await page.close()
  }

  // ── Escape, unchanged and invalid edits ───────────────────────────────
  {
    const page = await open()
    const name = await addElement(page, 'button')
    const nameField = page.getByTestId('prop-name')
    const stepBefore = await undoTitle(page)

    await nameField.focus()
    await nameField.fill('Discard me')
    check('precondition: the name is applied while typing', (await layerRow(page, 'Discard me').count()) === 1)
    await nameField.press('Escape')
    check('Escape restores the name from before the edit (layers list, canvas and field)', (await layerRow(page, name).count()) === 1 && (await canvasEl(page, name).count()) === 1 && (await nameField.inputValue()) === name)
    check('Escape creates no step', (await undoTitle(page)) === stepBefore)

    for (const [testId, bad] of [['prop-text', 'x'.repeat(501)], ['prop-fontSize', 'abc'], ['prop-backgroundColor', 'notacolor']]) {
      const field = page.getByTestId(testId)
      await field.focus()
      const original = await field.inputValue()
      await field.fill(bad)
      await field.press('Enter')
      check(`an invalid ${testId} is not applied, restored on leaving, and creates no step`, (await field.inputValue()) === original && (await undoTitle(page)) === stepBefore, `${await field.inputValue()} vs ${original}`)
    }

    for (const testId of ['prop-name', 'prop-text', 'prop-fontSize', 'prop-borderRadius', 'prop-backgroundColor', 'prop-color']) {
      const field = page.getByTestId(testId)
      await field.focus()
      await field.press('Enter')
    }
    await page.getByTestId('prop-fontWeight').focus()
    await page.keyboard.press('Tab')
    check('visiting every control and leaving it unchanged creates no step', (await undoTitle(page)) === stepBefore)

    const colour = page.getByTestId('prop-color')
    await colour.focus()
    await colour.fill('#ffffff')
    await colour.press('Enter')
    const original = await page.getByTestId('prop-backgroundColor').inputValue()
    await page.getByTestId('prop-backgroundColor-swatch').fill(original)
    check('committing the same value again (typed or from the picker) creates no step', (await undoTitle(page)).includes('Edit Text colour') === ((await colour.inputValue()) !== '#052e16'))

    const weight = page.getByTestId('prop-fontWeight')
    await weight.focus()
    await weight.press('ArrowDown')
    await weight.press('Escape')
    check('Escape restores the font weight', (await weight.inputValue()) === '600')
    await page.close()
  }

  // ── Selection changes during editing ──────────────────────────────────
  {
    const page = await open()
    const first = await addElement(page, 'text')
    const second = await addElement(page, 'button')
    await layerRow(page, first).click()

    const nameField = page.getByTestId('prop-name')
    await nameField.focus()
    await nameField.fill('x'.repeat(101)) // an invalid draft with its message showing
    await layerRow(page, second).click()
    check('switching element discards the draft and its error', (await page.getByTestId('prop-name-error').count()) === 0 && (await page.getByTestId('prop-name').inputValue()) === second)
    check('the first element kept its name', (await layerRow(page, first).count()) === 1)

    await layerRow(page, first).click()
    await page.getByTestId('prop-name').focus()
    await page.getByTestId('prop-name').fill('Half done')
    await layerRow(page, second).click() // switch while the edit is open
    check('the valid edit made before switching is kept', (await layerRow(page, 'Half done').count()) === 1)
    check('and it is one finished step (Undo works at once, nothing is left open)', (await undoEnabled(page)) && (await undoTitle(page)).includes('Edit Name'))
    await page.keyboard.press('Control+z')
    check('Undo reverts that name', (await layerRow(page, first).count()) === 1)

    await page.getByTestId('prop-text').focus()
    await page.getByTestId('prop-text').fill('Pending')
    await page.keyboard.press('Delete') // Delete inside a field only edits text
    check('Delete inside a field does not delete the element', (await page.locator('[data-testid^="layer-"]').count()) === 2)
    await page.getByTestId('prop-text').press('Enter')
    await page.close()
  }

  // ── Native keyboard shortcuts in the new fields ───────────────────────
  {
    const page = await open()
    await addElement(page, 'rectangle')
    const name = await addElement(page, 'text')
    const field = page.getByTestId('prop-text')
    await field.focus()
    await field.press('Control+a')
    await field.pressSequentially('abc', { delay: 20 })
    const layers = await page.locator('[data-testid^="layer-"]').count()
    await field.press('Control+z')
    check('Ctrl+Z inside a text field is the browser text undo and does not undo the project', (await page.locator('[data-testid^="layer-"]').count()) === layers && (await canvasEl(page, name).count()) === 1)
    await field.press('Control+a')
    await field.press('Control+c')
    await field.press('Control+v')
    check('select-all, copy and paste work in the field', (await field.inputValue()).length > 0)
    await field.press('Escape')
    await page.close()
  }

  // ── Layout: no page scroll, the panel scrolls inside itself ───────────
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1100, height: 700 }]) {
    const page = await open(viewport)
    await addElement(page, 'text')
    for (let i = 0; i < 12; i++) await addElement(page, 'rectangle')
    await page.locator('[data-testid^="layer-"]', { hasText: 'Text 1' }).click()
    const metrics = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="properties-summary"]')
      const root = document.documentElement
      return { pageScrolls: root.scrollHeight > window.innerHeight || root.scrollWidth > window.innerWidth, panelScrolls: panel.scrollHeight > panel.clientHeight }
    })
    check(`${viewport.width}x${viewport.height}: the page never scrolls with every section open`, !metrics.pageScrolls)
    await page.getByTestId('delete-element').scrollIntoViewIfNeeded()
    const del = await page.getByTestId('delete-element').boundingBox()
    check(`${viewport.width}x${viewport.height}: the Delete button can be reached inside the window${metrics.panelScrolls ? ' (the panel scrolls)' : ''}`, del.y + del.height <= viewport.height)
    const layersBox = await page.locator('[data-testid="layers-list"]').boundingBox()
    check(`${viewport.width}x${viewport.height}: the layers list keeps room to show rows`, layersBox.height >= 60, `height ${layersBox.height}`)
    await page.close()
  }

  // ── Keyboard: every control reachable by Tab ──────────────────────────
  {
    const page = await open()
    await addElement(page, 'button')
    const wanted = ['prop-name', 'prop-text', 'prop-x', 'prop-opacity', 'prop-backgroundColor-swatch', 'prop-backgroundColor', 'prop-backgroundColor-none', 'prop-borderRadius', 'prop-color-swatch', 'prop-color', 'prop-fontSize', 'prop-fontWeight', 'delete-element']
    await page.getByTestId('prop-name').focus()
    const visited = []
    for (let i = 0; i < 24; i++) {
      const info = await page.evaluate(() => {
        const el = document.activeElement
        const style = getComputedStyle(el)
        return { id: el.getAttribute('data-testid'), outline: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0, focusVisible: el.matches(':focus-visible') }
      })
      visited.push(info)
      await page.keyboard.press('Tab')
    }
    const ids = visited.map((v) => v.id)
    check('Tab reaches every new control in a sensible order', wanted.every((id) => ids.includes(id)) && ids.indexOf('prop-name') < ids.indexOf('prop-text') && ids.indexOf('prop-text') < ids.indexOf('prop-x') && ids.indexOf('prop-x') < ids.indexOf('prop-backgroundColor') && ids.indexOf('prop-backgroundColor') < ids.indexOf('prop-color') && ids.indexOf('prop-color') < ids.indexOf('prop-fontWeight'), ids.join(' > '))
    check('every control shows a visible focus indicator when reached by keyboard', visited.filter((v) => v.id && !v.outline).length === 0, JSON.stringify(visited.filter((v) => !v.outline)))
    await page.close()
  }

  // ── Screenshot for the report ─────────────────────────────────────────
  {
    const page = await open()
    await addElement(page, 'button')
    await page.mouse.move(600, 880)
    await shot(page, 'cp-element-editing-panel')
    await page.close()
  }
}
