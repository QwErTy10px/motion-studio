/**
 * Integration test for the Checkpoint 2 user flows, using the REAL stores and commands.
 *
 * The canvas and the layers panel both read `selectedElementId` from the editor store and
 * both call `selectElement`. So "click on the canvas" and "click in the layers panel" are
 * the same command, and this test drives it the way each component does.
 * (Rendering itself is checked in the browser, see the Checkpoint 2 report.)
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { ElementType } from '../domain/types'
import { createEditorSession, type EditorSession } from '../state/session'
import { unwrap } from '../testing/unwrap'
import { layersFrontToBack } from './layerOrder'

// A fresh session (own stores and commands) for every test.
let session: EditorSession

const elements = () => session.stores.project.getState().project.elements
const selectedId = () => session.stores.editor.getState().selectedElementId
const addElement = (type: ElementType) => session.commands.addElement(type)
const selectElement = (id: string | null) => session.commands.selectElement(id)
const deleteElement = (id: string) => session.commands.deleteElement(id)
/** What the layers panel would list, as ids. */
const layerIds = () => layersFrontToBack(elements()).map((e) => e.id)

beforeEach(() => {
  session = createEditorSession()
})

describe('toolbox → canvas → layers', () => {
  it('adding from the toolbox adds a layer, on top, and selects it', () => {
    const first = unwrap(addElement('rectangle'))
    const second = unwrap(addElement('circle'))
    expect(layerIds()).toEqual([second, first])
    expect(selectedId()).toBe(second)
  })

  it('the canvas draws elements in array order, so the newest paints on top', () => {
    const first = unwrap(addElement('text'))
    const second = unwrap(addElement('button'))
    expect(elements().map((e) => e.id)).toEqual([first, second])
  })
})

describe('selection stays in sync between canvas and layers', () => {
  it('a click in either place changes the one shared selection', () => {
    const a = unwrap(addElement('rectangle'))
    const b = unwrap(addElement('rectangle'))

    unwrap(selectElement(a)) // like clicking the element on the canvas
    expect(selectedId()).toBe(a)

    unwrap(selectElement(b)) // like clicking a row in the layers panel
    expect(selectedId()).toBe(b)
  })

  it('clicking empty canvas deselects', () => {
    unwrap(addElement('rectangle'))
    unwrap(selectElement(null))
    expect(selectedId()).toBeNull()
  })

  it('deselecting does not change the project', () => {
    unwrap(addElement('rectangle'))
    const before = session.stores.project.getState().project
    unwrap(selectElement(null))
    expect(session.stores.project.getState().project).toBe(before)
  })

  it('selecting an id that does not exist is rejected and keeps the current selection', () => {
    const a = unwrap(addElement('rectangle'))
    const result = selectElement('nope')
    expect(result.ok).toBe(false)
    expect(selectedId()).toBe(a)
  })

  it('removing the selected element clears the selection, so nothing stays highlighted', () => {
    const a = unwrap(addElement('rectangle'))
    unwrap(deleteElement(a))
    expect(selectedId()).toBeNull()
    expect(layerIds()).toEqual([])
  })

  it('removing a different element keeps the selection', () => {
    const a = unwrap(addElement('rectangle'))
    const b = unwrap(addElement('circle'))
    unwrap(deleteElement(a))
    expect(selectedId()).toBe(b)
    expect(layerIds()).toEqual([b])
  })
})
