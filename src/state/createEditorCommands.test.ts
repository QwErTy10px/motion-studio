import { beforeEach, describe, expect, it } from 'vitest'
import { createEmptyProject, findElement } from '../domain/projectOperations'
import type { ElementType } from '../domain/types'
import { unwrap } from '../testing/unwrap'
import { createEditorSession, type EditorSession } from './session'

// Every test gets its OWN session (stores + commands), so nothing leaks between tests and no manual reset is needed.
let session: EditorSession

const project = () => session.stores.project.getState().project
const selectedId = () => session.stores.editor.getState().selectedElementId

const addElement = (type: ElementType) => session.commands.addElement(type)
const updateElement = (id: string, patch: unknown) => session.commands.updateElement(id, patch)
const selectElement = (id: string | null) => session.commands.selectElement(id)
const deleteElement = (id: string) => session.commands.deleteElement(id)
const deleteSelectedElement = () => session.commands.deleteSelectedElement()

beforeEach(() => {
  session = createEditorSession({ initialProject: createEmptyProject({ id: 'test-project' }) })
})

describe('addElement', () => {
  it.each<ElementType>(['text', 'rectangle', 'circle', 'button'])('adds and selects a %s', (type) => {
    const id = unwrap(addElement(type))
    expect(project().elements).toHaveLength(1)
    expect(findElement(project(), id)?.type).toBe(type)
    expect(selectedId()).toBe(id)
  })

  it('gives every element a unique id and selects the newest', () => {
    const ids = [unwrap(addElement('rectangle')), unwrap(addElement('rectangle')), unwrap(addElement('circle'))]
    expect(new Set(ids).size).toBe(3)
    expect(project().elements.map((e) => e.id)).toEqual(ids)
    expect(selectedId()).toBe(ids[2])
  })
})

describe('selectElement', () => {
  it('selects an existing element and clears with null', () => {
    const id = unwrap(addElement('circle'))
    selectElement(null)
    expect(selectedId()).toBeNull()
    expect(selectElement(id).ok).toBe(true)
    expect(selectedId()).toBe(id)
  })

  it('refuses an unknown id and keeps the current selection', () => {
    const id = unwrap(addElement('circle'))
    expect(selectElement('ghost').ok).toBe(false)
    expect(selectedId()).toBe(id)
  })
})

describe('updateElement', () => {
  it('applies a valid patch to the store', () => {
    const id = unwrap(addElement('rectangle'))
    expect(updateElement(id, { x: 12, opacity: 0.5 }).ok).toBe(true)
    expect(findElement(project(), id)).toMatchObject({ x: 12, opacity: 0.5 })
  })

  it('returns the error for an invalid patch and leaves the store unchanged', () => {
    const id = unwrap(addElement('rectangle'))
    const before = project()
    const result = updateElement(id, { width: -10 })
    expect(result).toEqual({ ok: false, error: 'Width must be at least 1' })
    expect(project()).toBe(before) // same object: nothing was written
  })
})

describe('deleteElement', () => {
  it('removes the element and clears the selection when it was selected', () => {
    const id = unwrap(addElement('circle'))
    expect(deleteElement(id).ok).toBe(true)
    expect(project().elements).toHaveLength(0)
    expect(selectedId()).toBeNull()
  })

  it('keeps the selection when a different element is deleted', () => {
    const first = unwrap(addElement('circle'))
    const second = unwrap(addElement('circle')) // now selected
    expect(deleteElement(first).ok).toBe(true)
    expect(selectedId()).toBe(second)
  })

  it('fails for an unknown id', () => {
    expect(deleteElement('ghost').ok).toBe(false)
  })
})

describe('deleteSelectedElement', () => {
  it('deletes the selected element', () => {
    const id = unwrap(addElement('text'))
    expect(deleteSelectedElement().ok).toBe(true)
    expect(findElement(project(), id)).toBeUndefined()
    expect(selectedId()).toBeNull()
  })

  it('fails when nothing is selected', () => {
    expect(deleteSelectedElement()).toEqual({ ok: false, error: 'No element is selected' })
  })
})

describe('separation of project data and editor state', () => {
  it('selection never appears inside the project data', () => {
    unwrap(addElement('circle'))
    expect(JSON.stringify(project())).not.toContain('selected')
  })
})
