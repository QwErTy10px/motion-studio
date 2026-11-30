/**
 * Undo/redo as the editor uses it: through commands, on real sessions.
 * (The pure rules have their own tests in history.test.ts.)
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { createEmptyProject, findElement } from '../domain/projectOperations'
import { fail, ok } from '../domain/result'
import { unwrap } from '../testing/unwrap'
import { createEditorSession, type EditorSession } from './session'

let session: EditorSession

const project = () => session.stores.project.getState().project
const selectedId = () => session.stores.editor.getState().selectedElementId
const history = () => session.stores.history.getState()
const geometry = (id: string) => {
  const element = findElement(project(), id)
  return element && { x: element.x, y: element.y, width: element.width, height: element.height, rotation: element.rotation }
}

beforeEach(() => {
  session = createEditorSession({ initialProject: createEmptyProject({ id: 'test-project' }) })
})

describe('undo and redo of single commands', () => {
  it('undoes and redoes an added element, with the selection', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    expect(selectedId()).toBe(id)

    unwrap(session.commands.undo())
    expect(project().elements).toHaveLength(0)
    expect(selectedId()).toBeNull()

    unwrap(session.commands.redo())
    expect(project().elements.map((e) => e.id)).toEqual([id])
    expect(selectedId()).toBe(id)
  })

  it('undoes a delete: the element comes back, in its place, and is selected again', () => {
    const first = unwrap(session.commands.addElement('rectangle'))
    const second = unwrap(session.commands.addElement('circle'))
    const third = unwrap(session.commands.addElement('text'))
    session.commands.selectElement(second)
    unwrap(session.commands.deleteElement(second))
    expect(project().elements.map((e) => e.id)).toEqual([first, third])
    expect(selectedId()).toBeNull()

    unwrap(session.commands.undo())
    expect(project().elements.map((e) => e.id)).toEqual([first, second, third])
    expect(selectedId()).toBe(second)

    unwrap(session.commands.redo())
    expect(project().elements.map((e) => e.id)).toEqual([first, third])
    expect(selectedId()).toBeNull()
  })

  it('undoes and redoes a property update', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const original = geometry(id)
    unwrap(session.commands.updateElement(id, { x: 123, width: 77 }))

    unwrap(session.commands.undo())
    expect(geometry(id)).toEqual(original)
    unwrap(session.commands.redo())
    expect(geometry(id)).toMatchObject({ x: 123, width: 77 })
  })

  it('walks back and forward through many steps in order', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    for (const x of [10, 20, 30, 40]) unwrap(session.commands.updateElement(id, { x }))

    for (const x of [30, 20, 10]) {
      unwrap(session.commands.undo())
      expect(geometry(id)?.x).toBe(x)
    }
    for (const x of [20, 30, 40]) {
      unwrap(session.commands.redo())
      expect(geometry(id)?.x).toBe(x)
    }
    expect(session.commands.redo().ok).toBe(false) // at the newest state again
  })

  it('refuses to undo or redo when there is nothing to do, and changes nothing', () => {
    const before = project()
    expect(session.commands.undo()).toEqual({ ok: false, error: 'Nothing to undo' })
    expect(session.commands.redo()).toEqual({ ok: false, error: 'Nothing to redo' })
    expect(project()).toBe(before)
  })

  it('a new change after undo clears the redo history', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    unwrap(session.commands.updateElement(id, { x: 50 }))
    unwrap(session.commands.undo())
    expect(history().future).toHaveLength(1)

    unwrap(session.commands.updateElement(id, { x: 99 }))
    expect(history().future).toHaveLength(0)
    expect(session.commands.redo().ok).toBe(false)
  })
})

describe('what does not create history', () => {
  it('a rejected update records nothing and leaves the project untouched', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const entries = history().past.length
    const before = project()
    expect(session.commands.updateElement(id, { width: -5 }).ok).toBe(false)
    expect(session.commands.updateElement('ghost', { x: 1 }).ok).toBe(false)
    expect(session.commands.deleteElement('ghost').ok).toBe(false)
    expect(history().past).toHaveLength(entries)
    expect(project()).toBe(before)
  })

  it('an update that changes nothing records nothing', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const entries = history().past.length
    const x = geometry(id)!.x
    unwrap(session.commands.updateElement(id, { x }))
    unwrap(session.commands.updateElement(id, {}))
    expect(history().past).toHaveLength(entries)
  })

  it('selecting records nothing and does not clear the redo history', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    unwrap(session.commands.updateElement(id, { x: 5 }))
    unwrap(session.commands.undo())
    const { past, future } = history()

    unwrap(session.commands.selectElement(null))
    unwrap(session.commands.selectElement(id))

    expect(history().past).toBe(past)
    expect(history().future).toBe(future)
  })
})

describe('selection stays valid', () => {
  it('undo never leaves the selection on an element that does not exist', () => {
    unwrap(session.commands.addElement('rectangle'))
    const b = unwrap(session.commands.addElement('circle')) // selected
    unwrap(session.commands.undo()) // removes b
    expect(findElement(project(), b)).toBeUndefined()
    expect(selectedId()).not.toBe(b)
    expect(selectedId() === null || findElement(project(), selectedId()!) !== undefined).toBe(true)
  })

  it('redo restores the selection that existed after the change', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    unwrap(session.commands.undo())
    unwrap(session.commands.redo())
    expect(selectedId()).toBe(id)
  })

  it('drops a restored selection that is missing from the restored project', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    unwrap(session.commands.updateElement(id, { x: 7 }))
    // Simulate a snapshot whose selection points at an element that is not in it.
    session.stores.history.setState({
      past: [{ label: 'Edit', project: createEmptyProject({ id: 'x' }), selectedElementId: 'ghost' }],
    })
    unwrap(session.commands.undo())
    expect(selectedId()).toBeNull()
  })
})

describe('the history limit', () => {
  it('keeps only the newest steps', () => {
    session = createEditorSession({ historyLimit: 3 })
    const id = unwrap(session.commands.addElement('rectangle'))
    for (let x = 1; x <= 6; x++) unwrap(session.commands.updateElement(id, { x }))
    expect(history().past).toHaveLength(3)

    for (let i = 0; i < 3; i++) unwrap(session.commands.undo())
    expect(geometry(id)?.x).toBe(3) // the 3 newest steps undone: 6 -> 3
    expect(session.commands.undo().ok).toBe(false) // older ones were dropped
  })

  it('defaults to 100 steps', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    for (let i = 1; i <= 130; i++) unwrap(session.commands.updateElement(id, { x: i % 900 }))
    expect(history().past).toHaveLength(100)
  })
})

describe('loading a project', () => {
  it('clears the history, so undo cannot lead back into the previous project', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    unwrap(session.commands.updateElement(id, { x: 5 }))
    unwrap(session.commands.undo()) // leaves something to redo as well

    const other = createEditorSession({ initialProject: createEmptyProject({ id: 'other' }) })
    unwrap(other.commands.addElement('circle'))
    unwrap(session.commands.loadProject(JSON.parse(JSON.stringify(other.stores.project.getState().project))))

    expect(history().past).toEqual([])
    expect(history().future).toEqual([])
    expect(session.commands.undo().ok).toBe(false)
  })

  it('a refused load keeps the history', () => {
    unwrap(session.commands.addElement('rectangle'))
    expect(session.commands.loadProject({ nonsense: true }).ok).toBe(false)
    expect(history().past).toHaveLength(1)
  })
})

describe('independent sessions', () => {
  it('each session has its own history', () => {
    const other = createEditorSession()
    unwrap(session.commands.addElement('rectangle'))
    expect(history().past).toHaveLength(1)
    expect(other.stores.history.getState().past).toHaveLength(0)
    expect(other.commands.undo().ok).toBe(false)

    unwrap(other.commands.addElement('circle'))
    unwrap(other.commands.undo())
    expect(project().elements).toHaveLength(1) // this session was not affected
  })
})

describe('transactions (what a drag or a typed edit uses)', () => {
  it('many updates inside one transaction are ONE undo step', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const original = geometry(id)
    const entries = history().past.length

    session.commands.beginTransaction('Move')
    for (let x = 1; x <= 40; x++) unwrap(session.commands.updateElement(id, { x, y: x * 2 }))
    expect(history().past).toHaveLength(entries) // nothing recorded yet
    session.commands.endTransaction()

    expect(history().past).toHaveLength(entries + 1)
    expect(history().past[entries]?.label).toBe('Move')
    expect(geometry(id)).toMatchObject({ x: 40, y: 80 })

    unwrap(session.commands.undo())
    expect(geometry(id)).toEqual(original) // exact, not approximately
    unwrap(session.commands.redo())
    expect(geometry(id)).toMatchObject({ x: 40, y: 80 })
  })

  it('a transaction that ends where it began records nothing', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const entries = history().past.length
    const x = geometry(id)!.x

    session.commands.beginTransaction('Move')
    unwrap(session.commands.updateElement(id, { x: x + 50 }))
    unwrap(session.commands.updateElement(id, { x }))
    session.commands.endTransaction()

    expect(history().past).toHaveLength(entries)
  })

  it('a transaction with only rejected updates records nothing', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const entries = history().past.length
    session.commands.beginTransaction('Resize')
    expect(session.commands.updateElement(id, { width: 0 }).ok).toBe(false)
    session.commands.endTransaction()
    expect(history().past).toHaveLength(entries)
  })

  it('cancelling restores the original state and records nothing', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const original = geometry(id)
    const entries = history().past.length

    session.commands.beginTransaction('Move')
    unwrap(session.commands.updateElement(id, { x: 400 }))
    session.commands.cancelTransaction()

    expect(geometry(id)).toEqual(original)
    expect(history().past).toHaveLength(entries)
    expect(history().open).toBeNull()
  })

  it('ending or cancelling with no transaction open does nothing', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const before = project()
    session.commands.endTransaction()
    session.commands.cancelTransaction()
    expect(project()).toBe(before)
    expect(geometry(id)).toBeDefined()
  })

  it('starting a transaction ends one that was left open, so none is stranded', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const entries = history().past.length

    session.commands.beginTransaction('Move')
    unwrap(session.commands.updateElement(id, { x: 100 }))
    session.commands.beginTransaction('Resize') // the first was never ended
    unwrap(session.commands.updateElement(id, { width: 300 }))
    session.commands.endTransaction()

    expect(history().past.slice(entries).map((e) => e.label)).toEqual(['Move', 'Resize'])
    expect(history().open).toBeNull()
  })

  it('a command that is not part of the gesture closes the open transaction first', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    session.commands.beginTransaction('Move')
    unwrap(session.commands.updateElement(id, { x: 100 }))

    unwrap(session.commands.deleteElement(id))

    expect(history().open).toBeNull()
    expect(history().past.slice(-2).map((e) => e.label)).toEqual(['Move', 'Delete element'])
    unwrap(session.commands.undo()) // un-delete: the element is back at the END of the move
    expect(geometry(id)?.x).toBe(100)
    unwrap(session.commands.undo())
    expect(geometry(id)?.x).not.toBe(100)
  })

  it('refuses undo and redo while a transaction is open, instead of splitting it', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    session.commands.beginTransaction('Move')
    unwrap(session.commands.updateElement(id, { x: 100 }))

    expect(session.commands.undo().ok).toBe(false)
    expect(session.commands.redo().ok).toBe(false)
    expect(geometry(id)?.x).toBe(100)

    session.commands.endTransaction()
    unwrap(session.commands.undo())
  })

  it('loading a project discards an open transaction', () => {
    unwrap(session.commands.addElement('rectangle'))
    session.commands.beginTransaction('Move')
    const other = createEditorSession()
    unwrap(session.commands.loadProject(JSON.parse(JSON.stringify(other.stores.project.getState().project))))
    expect(history().open).toBeNull()
  })

  it('repeated gestures do not drift: out and back lands on the exact start', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const original = geometry(id)

    for (let round = 0; round < 25; round++) {
      session.commands.beginTransaction('Move')
      unwrap(session.commands.updateElement(id, { x: 300.5, y: 200.25, rotation: 33 }))
      session.commands.endTransaction()
      unwrap(session.commands.undo())
    }
    expect(geometry(id)).toEqual(original)
  })
})

describe('runInTransaction (one undo step for a batch)', () => {
  it('groups several commands, even adds and deletes, into one step', () => {
    const entries = history().past.length
    unwrap(
      session.commands.runInTransaction('Add three', () => {
        const first = unwrap(session.commands.addElement('rectangle'))
        unwrap(session.commands.addElement('circle'))
        unwrap(session.commands.addElement('text'))
        unwrap(session.commands.deleteElement(first))
        return ok(undefined)
      }),
    )
    expect(project().elements.map((e) => e.type)).toEqual(['circle', 'text'])
    expect(history().past).toHaveLength(entries + 1)
    expect(history().open).toBeNull()

    unwrap(session.commands.undo()) // the whole batch at once
    expect(project().elements).toHaveLength(0)
  })

  it('joins a transaction that is already open instead of ending it', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const entries = history().past.length
    session.commands.beginTransaction('Outer')
    unwrap(session.commands.runInTransaction('Inner', () => session.commands.updateElement(id, { x: 11 })))
    expect(history().open?.label).toBe('Outer')
    session.commands.endTransaction()
    expect(history().past).toHaveLength(entries + 1)
  })

  it('rolls everything back when the batch fails', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const original = geometry(id)
    const entries = history().past.length

    const result = session.commands.runInTransaction('Batch', () => {
      unwrap(session.commands.updateElement(id, { x: 500 }))
      return fail('second step failed')
    })

    expect(result).toEqual({ ok: false, error: 'second step failed' })
    expect(geometry(id)).toEqual(original)
    expect(history().past).toHaveLength(entries)
    expect(history().open).toBeNull()
  })

  it('rolls back and rethrows when the batch throws', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const original = geometry(id)
    expect(() =>
      session.commands.runInTransaction('Batch', () => {
        unwrap(session.commands.updateElement(id, { x: 500 }))
        throw new Error('boom')
      }),
    ).toThrow('boom')
    expect(geometry(id)).toEqual(original)
    expect(history().open).toBeNull()
  })

  it('records one step for several updates', () => {
    const id = unwrap(session.commands.addElement('rectangle'))
    const original = geometry(id)
    const entries = history().past.length
    unwrap(
      session.commands.runInTransaction('Arrange', () => {
        unwrap(session.commands.updateElement(id, { x: 10 }))
        unwrap(session.commands.updateElement(id, { y: 20 }))
        unwrap(session.commands.updateElement(id, { rotation: 45 }))
        return ok(undefined)
      }),
    )
    expect(history().past).toHaveLength(entries + 1)
    unwrap(session.commands.undo())
    expect(geometry(id)).toEqual(original)
  })
})
