/**
 * Editing names, text and style is undoable, and edit sessions are single steps (Checkpoint 3).
 * It reuses the Checkpoint 2 history; nothing here adds a second history system.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { createEmptyProject, findElement } from '../domain/projectOperations'
import { unwrap } from '../testing/unwrap'
import { createEditorSession, type EditorSession } from './session'

let session: EditorSession

const project = () => session.stores.project.getState().project
const selectedId = () => session.stores.editor.getState().selectedElementId
const history = () => session.stores.history.getState()
const element = (id: string) => {
  const found = findElement(project(), id)
  if (!found) throw new Error(`no element ${id}`)
  return found
}

beforeEach(() => {
  session = createEditorSession({ initialProject: createEmptyProject({ id: 'test-project' }) })
})

describe('undo and redo of content and style', () => {
  it('restores each earlier value exactly, step by step, and redoes them', () => {
    const id = unwrap(session.commands.addElement('button'))
    const original = element(id)

    unwrap(session.commands.updateElement(id, { name: 'Buy' }))
    unwrap(session.commands.updateElement(id, { text: 'Buy now' }))
    unwrap(session.commands.updateElement(id, { style: { fontSize: 30, color: '#112233' } }))
    const final = element(id)

    unwrap(session.commands.undo())
    expect(element(id).style).toEqual(original.style)
    expect(element(id).text).toBe('Buy now')
    unwrap(session.commands.undo())
    expect(element(id).text).toBe(original.text)
    expect(element(id).name).toBe('Buy')
    unwrap(session.commands.undo())
    expect(element(id)).toEqual(original)

    for (let i = 0; i < 3; i++) unwrap(session.commands.redo())
    expect(element(id)).toEqual(final)
  })

  it('keeps the id and the selection when a rename is undone', () => {
    const id = unwrap(session.commands.addElement('circle'))
    unwrap(session.commands.updateElement(id, { name: 'Sun' }))
    unwrap(session.commands.undo())
    expect(element(id).id).toBe(id)
    expect(selectedId()).toBe(id)
  })
})

describe('an edit session is one step', () => {
  it('typing a name is one step however many keystrokes, and Undo restores the old name', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const oldName = element(id).name
    const entries = history().past.length

    session.commands.beginTransaction('Edit Name')
    for (const name of ['H', 'He', 'Her', 'Hero']) unwrap(session.commands.updateElement(id, { name }))
    session.commands.endTransaction()

    expect(history().past).toHaveLength(entries + 1)
    unwrap(session.commands.undo())
    expect(element(id).name).toBe(oldName)
    unwrap(session.commands.redo())
    expect(element(id).name).toBe('Hero')
  })

  it('a colour picked by dragging (fifty changes) is one step', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const original = element(id).style
    const entries = history().past.length

    session.commands.beginTransaction('Edit Background')
    for (let i = 0; i < 50; i++) {
      const hex = (i * 5).toString(16).padStart(2, '0')
      unwrap(session.commands.updateElement(id, { style: { backgroundColor: `#${hex}80ff` } }))
    }
    session.commands.endTransaction()

    expect(history().past).toHaveLength(entries + 1)
    unwrap(session.commands.undo())
    expect(element(id).style).toEqual(original)
  })

  it('cancelling restores the value from before the edit, for text and style, and records nothing', () => {
    const id = unwrap(session.commands.addElement('button'))
    const original = element(id)
    const entries = history().past.length

    session.commands.beginTransaction('Edit Text')
    unwrap(session.commands.updateElement(id, { text: 'changed', style: { fontWeight: 900 } }))
    session.commands.cancelTransaction()

    expect(element(id)).toEqual(original)
    expect(history().past).toHaveLength(entries)
  })

  it('an edit that ends on its original value records nothing', () => {
    const id = unwrap(session.commands.addElement('text'))
    const entries = history().past.length
    session.commands.beginTransaction('Edit Text')
    unwrap(session.commands.updateElement(id, { text: 'something else' }))
    unwrap(session.commands.updateElement(id, { text: 'Text' }))
    session.commands.endTransaction()
    expect(history().past).toHaveLength(entries)
  })

  it('unchanged, invalid and refused edits record nothing', () => {
    const id = unwrap(session.commands.addElement('button'))
    const entries = history().past.length
    const { name, text, style } = element(id)

    unwrap(session.commands.updateElement(id, { name, text, style: { ...style } })) // the same values
    expect(session.commands.updateElement(id, { name: '' }).ok).toBe(false)
    expect(session.commands.updateElement(id, { style: { color: 'red' } }).ok).toBe(false)
    expect(session.commands.updateElement(id, { style: { fontWeight: 450 } }).ok).toBe(false)
    const rectangle = unwrap(session.commands.addElement('rectangle'))
    expect(session.commands.updateElement(rectangle, { text: 'not allowed' }).ok).toBe(false)

    expect(history().past).toHaveLength(entries + 1) // only the rectangle being added
  })

  it('changing the selection while an edit is open does not strand the transaction', () => {
    const a = unwrap(session.commands.addElement('text'))
    const b = unwrap(session.commands.addElement('button'))
    session.commands.selectElement(a)
    session.commands.beginTransaction('Edit Text')
    unwrap(session.commands.updateElement(a, { text: 'edited' }))
    session.commands.selectElement(b)
    session.commands.beginTransaction('Edit Text') // the next edit closes the unfinished one first
    unwrap(session.commands.updateElement(b, { text: 'other' }))
    session.commands.endTransaction()

    expect(history().open).toBeNull()
    expect(history().past.slice(-2).map((e) => e.label)).toEqual(['Edit Text', 'Edit Text'])
    unwrap(session.commands.undo())
    expect(element(b).text).toBe('Button')
    expect(element(a).text).toBe('edited')
    unwrap(session.commands.undo())
    expect(element(a).text).toBe('Text')
  })
})
