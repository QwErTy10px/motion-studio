/**
 * Undo and redo in the real app: toolbar buttons, keyboard shortcuts, whole gestures as ONE step,
 * Escape cancelling a gesture, and property-field editing as one step.
 *
 * How "exactly one step" is proven from outside: the Undo button's tooltip names the newest step
 * ("Undo: Move"). After a gesture the tooltip must say so, ONE Ctrl+Z must bring back the exact
 * start state, and the tooltip must then name the step before it. Two steps would show up as an
 * extra tooltip or a geometry that has not fully returned.
 */
import { addElement, canvasEl, dragFrom, handleCenter, pointOf, readElement, rotationHandleCenter, stageOrigin } from '../lib.mjs'

export const title = 'Undo and redo (history, gestures, fields)'

const undoTitle = (page) => page.getByTestId('undo-button').getAttribute('title')
const redoTitle = (page) => page.getByTestId('redo-button').getAttribute('title')
const undoEnabled = (page) => page.getByTestId('undo-button').isEnabled()
const redoEnabled = (page) => page.getByTestId('redo-button').isEnabled()
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const layerCount = (page) => page.locator('[data-testid^="layer-"]').count()

export async function run({ open, shot, check }) {
  // ── Toolbar buttons ───────────────────────────────────────────────────
  {
    const page = await open()
    check('Undo and Redo are disabled in a fresh editor', !(await undoEnabled(page)) && !(await redoEnabled(page)))
    check('the buttons have accessible names and shortcut hints', (await page.getByRole('button', { name: 'Undo' }).count()) === 1 && (await page.getByRole('button', { name: 'Redo' }).count()) === 1 && Boolean(await page.getByTestId('undo-button').getAttribute('aria-keyshortcuts')))

    const name = await addElement(page, 'rectangle')
    check('after adding an element Undo is enabled, Redo is not, and the tooltip names the step', (await undoEnabled(page)) && !(await redoEnabled(page)) && (await undoTitle(page)).includes('Add rectangle'), await undoTitle(page))

    await page.getByTestId('undo-button').click()
    check('clicking Undo removes the element and clears the selection', (await layerCount(page)) === 0 && (await page.locator('[data-selected="true"]').count()) === 0)
    check('after Undo: Undo is disabled and Redo is enabled', !(await undoEnabled(page)) && (await redoEnabled(page)) && (await redoTitle(page)).includes('Add rectangle'))

    await page.getByTestId('redo-button').click()
    check('clicking Redo brings the element back, selected', (await layerCount(page)) === 1 && (await page.locator(`[data-testid^="layer-"][data-selected="true"]`).innerText()).includes(name))

    // Reach the button the way a keyboard user does (Tab), so :focus-visible applies.
    await page.getByTestId('undo-button').focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    const outline = await page.getByTestId('undo-button').evaluate((node) => {
      const style = getComputedStyle(node)
      return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0
    })
    check('a focused Undo button shows a visible focus indicator', outline)
    await page.close()
  }

  // ── Keyboard shortcuts ────────────────────────────────────────────────
  {
    const page = await open()
    await addElement(page, 'rectangle')
    await addElement(page, 'circle')
    await addElement(page, 'text')
    check('three elements exist', (await layerCount(page)) === 3)

    await page.keyboard.press('Control+z')
    check('Ctrl+Z undoes', (await layerCount(page)) === 2)
    await page.keyboard.press('Control+z')
    await page.keyboard.press('Control+z')
    check('Ctrl+Z three times empties the editor', (await layerCount(page)) === 0)
    await page.keyboard.press('Control+z')
    check('Ctrl+Z with nothing to undo does nothing and raises no error', (await layerCount(page)) === 0)

    await page.keyboard.press('Control+Shift+Z')
    check('Ctrl+Shift+Z redoes', (await layerCount(page)) === 1)
    await page.keyboard.press('Control+y')
    check('Ctrl+Y redoes', (await layerCount(page)) === 2)
    await page.keyboard.press('Meta+Shift+Z')
    check('Cmd+Shift+Z redoes (macOS key)', (await layerCount(page)) === 3)
    await page.keyboard.press('Meta+z')
    check('Cmd+Z undoes (macOS key)', (await layerCount(page)) === 2)
    await page.keyboard.press('Control+Shift+Z')

    // Delete still works, and is undoable with the selection restored
    const selectedBefore = await page.locator('[data-testid^="layer-"][data-selected="true"]').innerText()
    await page.keyboard.press('Delete')
    check('Delete still removes the selected element', (await layerCount(page)) === 2)
    await page.keyboard.press('Control+z')
    check('undoing a delete restores the element AND its selection', (await layerCount(page)) === 3 && (await page.locator('[data-testid^="layer-"][data-selected="true"]').innerText()) === selectedBefore)

    // A new edit after undo clears redo
    await page.keyboard.press('Control+z')
    check('Redo is available after Undo', await redoEnabled(page))
    await addElement(page, 'button')
    check('a new change after Undo disables Redo (redo history cleared)', !(await redoEnabled(page)))
    await page.close()
  }

  // ── Selection after undo ──────────────────────────────────────────────
  {
    const page = await open()
    const rect = await addElement(page, 'rectangle')
    const circle = await addElement(page, 'circle')
    await page.keyboard.press('Control+z')
    const selected = page.locator('[data-testid^="layer-"][data-selected="true"]')
    check('after undoing an add, the removed element is gone', (await page.locator('[data-testid^="layer-"]', { hasText: circle }).count()) === 0)
    check('and the selection returns to what was selected before the add', (await selected.count()) === 1 && (await selected.innerText()).includes(rect))
    check('the handles are drawn around the restored selection', (await page.locator('.moveable-direction.moveable-control').count()) === 8)
    await page.keyboard.press('Control+z')
    check('undoing the first add leaves no selection and no handles', (await selected.count()) === 0 && (await page.locator('.moveable-control').count()) === 0)
    await page.close()
  }

  // ── Gestures: ONE step each ───────────────────────────────────────────
  {
    const page = await open()
    const name = await addElement(page, 'rectangle')
    const so = await stageOrigin(page)
    const original = await readElement(page, name)
    const centre = pointOf(original, so, 0, 0)

    // Move, with many intermediate mouse events
    await dragFrom(page, centre, { x: centre.x + 90, y: centre.y - 55 }, 40)
    const moved = await readElement(page, name)
    check('a drag with 40 mouse moves moved the element', Math.abs(moved.x - original.x - 90) < 1.5)
    check('after a drag the Undo tooltip names the move', (await undoTitle(page)).includes('Move'), await undoTitle(page))
    await page.keyboard.press('Control+z')
    check('ONE Ctrl+Z puts the element back at its exact original geometry', same(await readElement(page, name), original), JSON.stringify({ now: await readElement(page, name), original }))
    check('and the step before it is the add, so the drag was exactly one entry', (await undoTitle(page)).includes('Add rectangle'), await undoTitle(page))
    await page.keyboard.press('Control+Shift+z')
    check('Redo restores the exact final geometry', same(await readElement(page, name), moved))

    // Resize
    await page.keyboard.press('Control+z')
    const beforeResize = await readElement(page, name)
    const from = await handleCenter(page, 'e')
    await dragFrom(page, from, { x: from.x + 70, y: from.y }, 30)
    const resized = await readElement(page, name)
    check('a resize drag changed the width', resized.w > beforeResize.w + 40)
    check('after a resize the Undo tooltip names it', (await undoTitle(page)).includes('Resize'), await undoTitle(page))
    await page.keyboard.press('Control+z')
    check('ONE Ctrl+Z restores the exact geometry from before the resize', same(await readElement(page, name), beforeResize))
    check('the resize was exactly one entry', (await undoTitle(page)).includes('Add rectangle'), await undoTitle(page))
    await page.keyboard.press('Control+y')
    check('Redo restores the exact resized geometry', same(await readElement(page, name), resized))

    // Rotate
    await page.keyboard.press('Control+z')
    const beforeRotate = await readElement(page, name)
    const handle = await rotationHandleCenter(page)
    await dragFrom(page, handle, { x: handle.x + 80, y: handle.y + 30 }, 30)
    const rotated = await readElement(page, name)
    check('a rotate drag changed the rotation', Math.abs(rotated.r - beforeRotate.r) > 5)
    check('after a rotation the Undo tooltip names it', (await undoTitle(page)).includes('Rotate'), await undoTitle(page))
    await page.keyboard.press('Control+z')
    check('ONE Ctrl+Z restores the exact rotation from before', same(await readElement(page, name), beforeRotate))
    check('the rotation was exactly one entry', (await undoTitle(page)).includes('Add rectangle'), await undoTitle(page))
    await page.keyboard.press('Control+y')
    check('Redo restores the exact rotated geometry', same(await readElement(page, name), rotated))
    await page.keyboard.press('Control+z')
    await page.close()
  }

  // ── Gestures that change nothing record nothing ───────────────────────
  {
    const page = await open()
    const name = await addElement(page, 'rectangle')
    const so = await stageOrigin(page)
    const original = await readElement(page, name)
    const centre = pointOf(original, so, 0, 0)

    await page.mouse.click(centre.x, centre.y)
    check('a click on the element (no movement) records nothing', (await undoTitle(page)).includes('Add rectangle'), await undoTitle(page))

    const handle = await handleCenter(page, 'se')
    await page.mouse.click(handle.x, handle.y)
    check('a click on a handle (no movement) records nothing', (await undoTitle(page)).includes('Add rectangle'), await undoTitle(page))

    await page.mouse.move(centre.x, centre.y)
    await page.mouse.down()
    await page.mouse.move(centre.x + 70, centre.y + 40, { steps: 10 })
    await page.mouse.move(centre.x, centre.y, { steps: 10 })
    await page.mouse.up()
    check('a drag that returns to the exact start records nothing', same(await readElement(page, name), original) && (await undoTitle(page)).includes('Add rectangle'), `${JSON.stringify(await readElement(page, name))} ${await undoTitle(page)}`)
    check('Redo stayed disabled (no phantom step was created)', !(await redoEnabled(page)))

    // Repeated gestures must not drift
    for (let i = 0; i < 6; i++) {
      await dragFrom(page, centre, { x: centre.x + 37, y: centre.y + 23 }, 12)
      await page.keyboard.press('Control+z')
    }
    check('six drag-and-undo rounds leave the exact original geometry (no drift)', same(await readElement(page, name), original), JSON.stringify(await readElement(page, name)))
    await page.close()
  }

  // ── Escape cancels a gesture (verified, not assumed) ──────────────────
  {
    const page = await open()
    const name = await addElement(page, 'rectangle')
    const so = await stageOrigin(page)
    const original = await readElement(page, name)
    const centre = pointOf(original, so, 0, 0)

    await page.mouse.move(centre.x, centre.y)
    await page.mouse.down()
    await page.mouse.move(centre.x + 80, centre.y + 40, { steps: 10 })
    const midDrag = await readElement(page, name)
    check('mid-drag the element has moved (precondition for the Escape test)', midDrag.x > original.x + 40)

    await page.keyboard.press('Escape')
    check('Escape mid-drag puts the element back at its original geometry', same(await readElement(page, name), original), JSON.stringify(await readElement(page, name)))

    await page.mouse.move(centre.x + 160, centre.y + 90, { steps: 10 })
    check('further mouse movement after Escape does not move the element', same(await readElement(page, name), original), JSON.stringify(await readElement(page, name)))
    await page.mouse.up()
    check('releasing the button after Escape leaves the element at the original geometry', same(await readElement(page, name), original))
    check('a cancelled drag records no history entry', (await undoTitle(page)).includes('Add rectangle'), await undoTitle(page))
    check('Redo is not enabled after a cancelled drag', !(await redoEnabled(page)))

    // The editor must be fully usable afterwards: handles in place and a fresh gesture is one step.
    const box = await canvasEl(page, name).boundingBox()
    const handleBox = await page.locator('.moveable-control.moveable-direction.moveable-se').first().boundingBox()
    check('the handles are still on the element after a cancelled drag', Boolean(box && handleBox) && Math.abs(handleBox.x + handleBox.width / 2 - (box.x + box.width)) < 6 && Math.abs(handleBox.y + handleBox.height / 2 - (box.y + box.height)) < 6, JSON.stringify({ box, handleBox }))
    await dragFrom(page, centre, { x: centre.x + 50, y: centre.y + 20 }, 10)
    const after = await readElement(page, name)
    check('a new drag after a cancelled one works', Math.abs(after.x - original.x - 50) < 1.5)
    check('and is a single step', (await undoTitle(page)).includes('Move'))
    await page.keyboard.press('Control+z')
    check('undoing it returns to the original', same(await readElement(page, name), original))

    // Escape cancels a resize and a rotation too
    const handle = await handleCenter(page, 'se')
    await page.mouse.move(handle.x, handle.y)
    await page.mouse.down()
    await page.mouse.move(handle.x + 60, handle.y + 40, { steps: 8 })
    await page.keyboard.press('Escape')
    await page.mouse.up()
    check('Escape cancels a resize', same(await readElement(page, name), original), JSON.stringify(await readElement(page, name)))

    const rot = await rotationHandleCenter(page)
    await page.mouse.move(rot.x, rot.y)
    await page.mouse.down()
    await page.mouse.move(rot.x + 70, rot.y + 20, { steps: 8 })
    await page.keyboard.press('Escape')
    await page.mouse.up()
    check('Escape cancels a rotation', same(await readElement(page, name), original), JSON.stringify(await readElement(page, name)))
    check('neither cancelled resize nor rotation recorded a step', (await undoTitle(page)).includes('Add rectangle'), await undoTitle(page))

    // Escape with no gesture in progress does nothing
    await page.keyboard.press('Escape')
    check('Escape with no gesture does nothing', same(await readElement(page, name), original) && (await undoEnabled(page)))
    await page.close()
  }

  // ── An interrupted gesture leaves no transaction behind ───────────────
  {
    const page = await open()
    const name = await addElement(page, 'rectangle')
    const so = await stageOrigin(page)
    const original = await readElement(page, name)
    const centre = pointOf(original, so, 0, 0)

    await page.mouse.move(centre.x, centre.y)
    await page.mouse.down()
    await page.mouse.move(centre.x + 60, centre.y + 30, { steps: 8 })
    await page.keyboard.press('Delete') // the element is deleted in the middle of the drag
    await page.mouse.up()
    check('deleting mid-drag removes the element', (await layerCount(page)) === 0)

    await page.keyboard.press('Control+z')
    check('afterwards Undo works (no transaction was left open) and restores the element', (await layerCount(page)) === 1)
    const restored = await readElement(page, name)
    check('the restored element is where the drag had taken it', restored && restored.x > original.x + 30, JSON.stringify(restored))
    await page.keyboard.press('Control+z')
    check('one more Undo returns it to before the drag', same(await readElement(page, name), original))
    await page.close()
  }

  // ── Property fields: one editing session is one step ──────────────────
  {
    const page = await open()
    const name = await addElement(page, 'rectangle')
    const original = await readElement(page, name)
    const x = page.getByTestId('prop-x')

    await x.focus()
    await x.press('Control+a')
    await x.pressSequentially('250', { delay: 30 })
    check('typing applies live (canvas follows each valid keystroke)', (await readElement(page, name)).x === 250)
    await x.press('Enter')
    check('Enter commits and leaves the field', await page.evaluate(() => document.activeElement === document.body || document.activeElement?.tagName !== 'INPUT'))
    check('three keystrokes ("250") are ONE step, named after the field', (await undoTitle(page)).includes('Edit X'), await undoTitle(page))
    await page.keyboard.press('Control+z')
    check('one Ctrl+Z restores the value from before the edit', (await readElement(page, name)).x === original.x)
    check('and that was the only step (the add is next)', (await undoTitle(page)).includes('Add rectangle'), await undoTitle(page))
    await page.keyboard.press('Control+y')
    check('Redo re-applies the typed value', (await readElement(page, name)).x === 250)

    // Escape restores the value from before the editing session
    await x.focus()
    await x.press('Control+a')
    await x.pressSequentially('400', { delay: 30 })
    check('precondition: 400 is applied while typing', (await readElement(page, name)).x === 400)
    await x.press('Escape')
    check('Escape restores the value from before the edit, on the canvas', (await readElement(page, name)).x === 250)
    check('and in the field', (await x.inputValue()) === '250')
    check('Escape records no step: the newest step is still the earlier "Edit X"', (await undoTitle(page)).includes('Edit X') && !(await redoEnabled(page)))

    // Unchanged commits create nothing
    const entriesTitle = await undoTitle(page)
    await x.focus()
    await x.press('Enter')
    await x.focus()
    await x.fill('250')
    await x.press('Enter')
    await x.focus()
    await x.fill('250.0')
    await x.press('Tab')
    check('committing an unchanged value (Enter, same text, same number) creates no step', (await undoTitle(page)) === entriesTitle && !(await redoEnabled(page)))

    // Invalid and incomplete input
    await page.getByTestId('prop-x').focus()
    await x.fill('abc')
    await x.press('Enter')
    check('invalid input is never applied and creates no step', (await readElement(page, name)).x === 250 && (await undoTitle(page)) === entriesTitle)
    await x.focus()
    await x.fill('-')
    await x.fill('')
    await x.press('Enter')
    check('incomplete or empty input is never applied and creates no step', (await readElement(page, name)).x === 250 && (await undoTitle(page)) === entriesTitle)
    await x.focus()
    await x.fill('12.')
    check('a number ending in a dot applies but keeps the text as typed', (await x.inputValue()) === '12.')
    await x.press('Enter')
    await page.keyboard.press('Control+z')
    check('that edit is one step too', (await readElement(page, name)).x === 250)

    // Switching between fields: each field is its own step
    await x.focus()
    await x.fill('111')
    await x.press('Tab') // moves to Y
    await page.getByTestId('prop-y').fill('222')
    await page.getByTestId('prop-y').press('Enter')
    const both = await readElement(page, name)
    check('editing X then Y applied both', both.x === 111 && both.y === 222)
    check('the newest step is the Y edit', (await undoTitle(page)).includes('Edit Y'), await undoTitle(page))
    await page.keyboard.press('Control+z')
    const afterOne = await readElement(page, name)
    check('one Undo reverts only Y', afterOne.x === 111 && afterOne.y !== 222)
    await page.keyboard.press('Control+z')
    check('the next Undo reverts X', (await readElement(page, name)).x === 250)
    check('and the field shows the restored value', (await x.inputValue()) === '250')
    await page.close()
  }

  // ── Native text editing is left alone ─────────────────────────────────
  {
    const page = await open()
    const name = await addElement(page, 'rectangle')
    await addElement(page, 'circle')
    await page.locator('[data-testid^="layer-"]', { hasText: name }).click()
    const x = page.getByTestId('prop-x')
    await x.focus()
    await x.press('Control+a')
    await x.pressSequentially('88', { delay: 30 })
    const layersBefore = await layerCount(page)
    await x.press('Control+z')
    check('Ctrl+Z inside a field does not undo the project (no element was removed)', (await layerCount(page)) === layersBefore && (await canvasEl(page, name).count()) === 1)
    await x.press('Control+Shift+z')
    await x.press('Control+y')
    check('Ctrl+Shift+Z and Ctrl+Y inside a field leave the project alone', (await layerCount(page)) === layersBefore)
    await x.press('Escape')
    await page.close()
  }

  // ── Toolbar buttons and focus ─────────────────────────────────────────
  {
    const page = await open()
    await addElement(page, 'rectangle')
    await page.getByTestId('prop-x').focus()
    await page.getByTestId('prop-x').fill('300')
    await page.getByTestId('undo-button').click() // the blur closes the edit first, then Undo undoes it
    const name = await page.locator('[data-testid^="canvas-element-"]').first().getAttribute('aria-label')
    check('clicking Undo while a field is being edited undoes that edit', (await readElement(page, name)).x !== 300, JSON.stringify(await readElement(page, name)))
    check('and the editor is not stuck (Undo then Redo still work)', (await undoTitle(page)).includes('Add rectangle') && (await redoEnabled(page)))
    await shot(page, 'cp2-toolbar-history')
    await page.close()
  }
}
