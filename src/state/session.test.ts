/**
 * Sessions and store factories: the point of making stores creatable is that two of them never
 * share anything. These tests prove that, because the old singleton stores could not.
 */
import { describe, expect, it } from 'vitest'
import { createEmptyProject, findElement } from '../domain/projectOperations'
import { unwrap } from '../testing/unwrap'
import { createEditorStore } from './editorStore'
import { createProjectStore } from './projectStore'
import { createEditorSession } from './session'

describe('createEditorSession', () => {
  it('starts with an empty project and nothing selected', () => {
    const session = createEditorSession()
    expect(session.stores.project.getState().project.elements).toEqual([])
    expect(session.stores.editor.getState().selectedElementId).toBeNull()
  })

  it('can start from a given project', () => {
    const initial = createEmptyProject({ id: 'given', name: 'Given' })
    const session = createEditorSession({ initialProject: initial })
    expect(session.stores.project.getState().project).toBe(initial)
  })

  it('two sessions do not share elements, selection or ids', () => {
    const a = createEditorSession()
    const b = createEditorSession()

    const idInA = unwrap(a.commands.addElement('rectangle'))

    expect(a.stores.project.getState().project.elements).toHaveLength(1)
    expect(b.stores.project.getState().project.elements).toHaveLength(0)
    expect(a.stores.editor.getState().selectedElementId).toBe(idInA)
    expect(b.stores.editor.getState().selectedElementId).toBeNull()
    expect(a.stores.project.getState().project.id).not.toBe(b.stores.project.getState().project.id)
  })

  it('a command only acts on the stores of its own session', () => {
    const a = createEditorSession()
    const b = createEditorSession()
    const idInA = unwrap(a.commands.addElement('circle'))

    // B has never heard of A's element, so B's commands must refuse it.
    expect(b.commands.selectElement(idInA).ok).toBe(false)
    expect(b.commands.updateElement(idInA, { x: 5 }).ok).toBe(false)
    expect(b.commands.deleteElement(idInA).ok).toBe(false)
    expect(findElement(a.stores.project.getState().project, idInA)).toBeDefined()
  })

  it('creating and using one session leaves an existing session untouched', () => {
    const before = createEditorSession()
    const snapshot = before.stores.project.getState().project
    createEditorSession().commands.addElement('text')
    expect(before.stores.project.getState().project).toBe(snapshot)
    expect(before.stores.editor.getState().selectedElementId).toBeNull()
  })
})

describe('createProjectStore', () => {
  it('creates independent stores', () => {
    const a = createProjectStore()
    const b = createProjectStore()
    expect(a).not.toBe(b)
    expect(a.getState().project).not.toBe(b.getState().project)
  })

  it('a rejected change leaves the state object untouched', () => {
    const store = createProjectStore(createEmptyProject({ id: 'p' }))
    const before = store.getState()
    expect(store.getState().updateElement('missing', { x: 1 }).ok).toBe(false)
    expect(store.getState()).toBe(before)
  })

  it('replaceProject swaps in the given project and keeps its identity', () => {
    const store = createProjectStore()
    const replacement = createEmptyProject({ id: 'other', name: 'Other' })
    store.getState().replaceProject(replacement)
    expect(store.getState().project).toBe(replacement)
  })

  it('notifies subscribers when the project changes, and not when a change is rejected', () => {
    const session = createEditorSession()
    let notifications = 0
    const unsubscribe = session.stores.project.subscribe(() => {
      notifications++
    })

    unwrap(session.commands.addElement('rectangle'))
    expect(notifications).toBe(1)

    session.commands.updateElement('missing', { x: 1 })
    expect(notifications).toBe(1)

    unsubscribe()
    unwrap(session.commands.addElement('circle'))
    expect(notifications).toBe(1)
  })
})

describe('createEditorStore', () => {
  it('creates independent stores', () => {
    const a = createEditorStore()
    const b = createEditorStore()
    a.getState().setSelectedElementId('x')
    expect(a.getState().selectedElementId).toBe('x')
    expect(b.getState().selectedElementId).toBeNull()
  })
})
