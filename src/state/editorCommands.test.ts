/**
 * `editorCommands.ts` is the file the UI imports. Its logic is tested in createEditorCommands.test.ts
 * on isolated sessions; this file checks the one thing that is specific to it: the exported functions
 * are really bound to the app's session (the one the React hooks in `ui/useStores.ts` read).
 *
 * The app session is shared by everything in this test file, so each test cleans up after itself.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { unwrap } from '../testing/unwrap'
import { appSession } from './appSession'
import { addElement, deleteElement, deleteSelectedElement, selectElement, updateElement } from './editorCommands'

const elements = () => appSession.stores.project.getState().project.elements
const selectedId = () => appSession.stores.editor.getState().selectedElementId

afterEach(() => {
  for (const element of [...elements()]) deleteElement(element.id)
  selectElement(null)
})

describe('editorCommands (bound to the app session)', () => {
  it('addElement changes the app session stores', () => {
    const id = unwrap(addElement('rectangle'))
    expect(elements().map((e) => e.id)).toEqual([id])
    expect(selectedId()).toBe(id)
  })

  it('updateElement, selectElement and deleteElement all act on the same session', () => {
    const id = unwrap(addElement('circle'))
    unwrap(updateElement(id, { x: 42 }))
    expect(elements()[0]?.x).toBe(42)

    unwrap(selectElement(null))
    expect(selectedId()).toBeNull()

    unwrap(selectElement(id))
    unwrap(deleteSelectedElement())
    expect(elements()).toHaveLength(0)
  })
})
