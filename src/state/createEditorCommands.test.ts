import { beforeEach, describe, expect, it } from 'vitest'
import projectV1Text from '../domain/fixtures/projectV1.motion.json?raw'
import { createEmptyProject, findElement } from '../domain/projectOperations'
import type { ElementType } from '../domain/types'
import { animatedProject } from '../testing/animatedProject'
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

describe('loadProject', () => {
  // A project as it would arrive from a saved record: plain data, built by a second session.
  const savedProjectWith = (types: ElementType[]) => {
    const other = createEditorSession({ initialProject: createEmptyProject({ id: 'saved-project' }) })
    const ids = types.map((type) => unwrap(other.commands.addElement(type)))
    return { data: JSON.parse(JSON.stringify(other.stores.project.getState().project)) as unknown, ids }
  }

  it('replaces the project with valid data', () => {
    const { data, ids } = savedProjectWith(['rectangle', 'text'])
    unwrap(session.commands.loadProject(data))
    expect(project().id).toBe('saved-project')
    expect(project().elements.map((e) => e.id)).toEqual(ids)
  })

  it('rejects invalid data and changes neither the project nor the selection', () => {
    const id = unwrap(addElement('circle'))
    const before = project()
    const { data } = savedProjectWith(['rectangle'])
    const original = data as { elements: object[] }
    const broken = { ...original, elements: original.elements.map((e) => ({ ...e, width: -5 })) }

    const result = session.commands.loadProject(broken)

    expect(result.ok).toBe(false)
    expect(project()).toBe(before)
    expect(selectedId()).toBe(id)
  })

  it.each([null, 'text', 42, [], {}, { schemaVersion: 999 }])('rejects %j without throwing or changing anything', (input) => {
    const before = project()
    expect(session.commands.loadProject(input).ok).toBe(false)
    expect(project()).toBe(before)
  })

  it('rejects duplicate element ids', () => {
    const { data, ids } = savedProjectWith(['rectangle', 'circle'])
    const original = data as { elements: object[] }
    const duplicated = { ...original, elements: original.elements.map((e) => ({ ...e, id: ids[0] })) }
    expect(session.commands.loadProject(duplicated).ok).toBe(false)
  })

  it('clears a selection that points at an element missing from the new project', () => {
    unwrap(addElement('circle'))
    expect(selectedId()).not.toBeNull()
    const { data } = savedProjectWith(['rectangle'])

    unwrap(session.commands.loadProject(data))

    expect(selectedId()).toBeNull()
  })

  it('keeps a selection that still exists in the new project', () => {
    const id = unwrap(addElement('circle'))
    const snapshot = JSON.parse(JSON.stringify(project())) as unknown

    unwrap(session.commands.loadProject(snapshot))

    expect(selectedId()).toBe(id)
  })
})

describe('separation of project data and editor state', () => {
  it('selection never appears inside the project data', () => {
    unwrap(addElement('circle'))
    expect(JSON.stringify(project())).not.toContain('selected')
  })
})

describe('animated projects (schema version 2)', () => {
  beforeEach(() => {
    session = createEditorSession({ initialProject: animatedProject() })
  })

  it('deleting an element deletes its tracks in the SAME undo step, and Undo brings both back', () => {
    const before = project()
    unwrap(deleteElement('a'))
    expect(project().elements.map((e) => e.id)).toEqual(['b'])
    expect(project().animation.tracks.map((t) => t.id)).toEqual(['t-b-opacity'])
    expect(session.stores.history.getState().past).toHaveLength(1)

    unwrap(session.commands.undo())
    expect(project()).toBe(before) // the snapshot restores the element AND its track together
    expect(project().animation.tracks.map((t) => t.id)).toEqual(['t-a-x', 't-b-opacity'])

    unwrap(session.commands.redo())
    expect(project().animation.tracks.map((t) => t.id)).toEqual(['t-b-opacity'])
  })

  it('updateElement edits the base value only and never touches the animation', () => {
    const animation = project().animation
    unwrap(updateElement('a', { x: 5, scale: 2 }))
    expect(findElement(project(), 'a')).toMatchObject({ x: 5, scale: 2 })
    expect(project().animation).toBe(animation)
    unwrap(session.commands.undo())
    expect(findElement(project(), 'a')).toMatchObject({ scale: 1 })
  })

  it('loadProject upgrades a real version 1 project, and clears the history', () => {
    unwrap(updateElement('a', { x: 5 }))
    expect(session.stores.history.getState().past).toHaveLength(1)
    unwrap(session.commands.loadProject(JSON.parse(projectV1Text)))
    expect(project().schemaVersion).toBe(2)
    expect(project().elements.every((e) => e.scale === 1)).toBe(true)
    expect(project().animation).toEqual({ durationMs: 5000, tracks: [] })
    expect(session.stores.history.getState().past).toHaveLength(0)
  })

  it('loadProject refuses an animation that points at a missing element, and changes nothing', () => {
    const before = project()
    const broken = JSON.parse(JSON.stringify(before)) as { animation: { tracks: { elementId: string }[] } }
    broken.animation.tracks[0]!.elementId = 'ghost'
    expect(session.commands.loadProject(broken)).toMatchObject({ ok: false, error: expect.stringMatching(/^animation\.tracks\[0\]\.elementId/) })
    expect(project()).toBe(before)
  })
})
