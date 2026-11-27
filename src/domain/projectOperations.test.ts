import { describe, expect, it } from 'vitest'
import { unwrap } from '../testing/unwrap'
import { createElement } from './elementFactory'
import {
  addElementToProject,
  createEmptyProject,
  findElement,
  removeElementFromProject,
  updateElementInProject,
} from './projectOperations'
import type { MotionProject } from './types'

function threeElementProject(): MotionProject {
  let project = createEmptyProject({ id: 'p1' })
  for (const [type, id] of [['rectangle', 'a'], ['circle', 'b'], ['text', 'c']] as const) {
    project = unwrap(addElementToProject(project, createElement(project, type, id)))
  }
  return project
}

describe('addElementToProject', () => {
  it('appends to the end (front of the stack) and returns a new project', () => {
    const empty = createEmptyProject({ id: 'p1' })
    const added = unwrap(addElementToProject(empty, createElement(empty, 'circle', 'a')))
    expect(added.elements.map((e) => e.id)).toEqual(['a'])
    expect(added).not.toBe(empty)
    expect(empty.elements).toHaveLength(0) // the original is untouched
  })

  it('puts later elements in front of earlier ones', () => {
    expect(threeElementProject().elements.map((e) => e.id)).toEqual(['a', 'b', 'c'])
  })

  it('rejects a duplicate id', () => {
    const project = threeElementProject()
    const result = addElementToProject(project, createElement(project, 'circle', 'a'))
    expect(result.ok).toBe(false)
  })

  it('rejects an invalid element', () => {
    const project = createEmptyProject()
    const broken = { ...createElement(project, 'circle'), width: 0 }
    const result = addElementToProject(project, broken)
    expect(result).toEqual({ ok: false, error: 'Width must be at least 1' })
  })

  it('rejects text on a rectangle and a button without text', () => {
    const project = createEmptyProject()
    expect(addElementToProject(project, { ...createElement(project, 'rectangle'), text: 'Hi' })).toEqual({
      ok: false,
      error: 'A rectangle element cannot have text',
    })
    const noLabel = { ...createElement(project, 'button') }
    delete noLabel.text
    expect(addElementToProject(project, noLabel)).toEqual({ ok: false, error: 'A button element needs text' })
  })

  it('stores the validated copy: names are trimmed and the caller keeps no reference into the project', () => {
    const empty = createEmptyProject({ id: 'p1' })
    const input = { ...createElement(empty, 'circle', 'a'), name: '  Sun  ' }
    const added = unwrap(addElementToProject(empty, input))
    expect(findElement(added, 'a')?.name).toBe('Sun')
    expect(findElement(added, 'a')).not.toBe(input)
    expect(input.name).toBe('  Sun  ') // the caller's object is untouched
  })
})

describe('updateElementInProject', () => {
  it('changes only the patched properties', () => {
    const before = threeElementProject()
    const after = unwrap(updateElementInProject(before, 'a', { x: 5, rotation: 45 }))
    const a = findElement(after, 'a')
    const original = findElement(before, 'a')
    expect(a).toMatchObject({ x: 5, rotation: 45 })
    expect(a?.y).toBe(original?.y)
    expect(a?.width).toBe(original?.width)
    expect(a?.style).toEqual(original?.style)
  })

  it('never mutates the project it was given', () => {
    const before = threeElementProject()
    const snapshot = structuredClone(before)
    unwrap(updateElementInProject(before, 'a', { x: 999 }))
    expect(before).toEqual(snapshot)
  })

  it('keeps untouched elements as the same objects (cheap for React to compare)', () => {
    const before = threeElementProject()
    const after = unwrap(updateElementInProject(before, 'a', { x: 5 }))
    expect(findElement(after, 'b')).toBe(findElement(before, 'b'))
    expect(findElement(after, 'c')).toBe(findElement(before, 'c'))
    expect(findElement(after, 'a')).not.toBe(findElement(before, 'a'))
  })

  it('treats an empty patch as "nothing to do" and returns the same project', () => {
    const before = threeElementProject()
    expect(unwrap(updateElementInProject(before, 'a', {}))).toBe(before)
  })

  it('ignores keys whose value is undefined instead of wiping the property', () => {
    const before = threeElementProject()
    const originalX = findElement(before, 'a')?.x
    const after = unwrap(updateElementInProject(before, 'a', { x: undefined, y: 7 }))
    expect(findElement(after, 'a')?.x).toBe(originalX) // regression: used to become undefined
    expect(findElement(after, 'a')?.y).toBe(7)
    expect(unwrap(updateElementInProject(before, 'a', { x: undefined }))).toBe(before)
  })

  it('rejects bad values, unknown keys and unknown ids', () => {
    const project = threeElementProject()
    const attempts: [string, unknown][] = [
      ['a', { width: 0 }],
      ['a', { opacity: 2 }],
      ['a', { x: Number.NaN }],
      ['a', { x: '10' }],
      ['a', { id: 'z' }],
      ['a', { type: 'circle' }],
      ['a', { surprise: 1 }],
      ['a', null],
      ['a', 'x=5'],
      ['missing', { x: 1 }],
    ]
    for (const [id, patch] of attempts) {
      expect(updateElementInProject(project, id, patch).ok, JSON.stringify([id, patch])).toBe(false)
    }
  })

  it('a rejected patch changes nothing, even if part of it was valid', () => {
    const project = threeElementProject()
    const snapshot = structuredClone(project)
    const result = updateElementInProject(project, 'a', { x: 50, width: -1 })
    expect(result.ok).toBe(false)
    expect(project).toEqual(snapshot)
  })

  it('refuses a change that would leave the element invalid as a whole', () => {
    // The patch itself is fine (x: 5). The ELEMENT it would produce is not: a rectangle with text.
    // The editor never creates such an element, so build the broken project by hand to prove the safety net.
    const project = threeElementProject()
    const corrupt: MotionProject = {
      ...project,
      elements: project.elements.map((element) => (element.id === 'a' ? { ...element, text: 'stray' } : element)),
    }
    expect(updateElementInProject(corrupt, 'a', { x: 5 })).toEqual({
      ok: false,
      error: 'A rectangle element cannot have text',
    })
    // The other elements are still editable.
    expect(updateElementInProject(corrupt, 'b', { x: 5 }).ok).toBe(true)
  })

  it('an empty patch stays a no-op, without re-validating', () => {
    const before = threeElementProject()
    expect(unwrap(updateElementInProject(before, 'a', {}))).toBe(before)
    expect(unwrap(updateElementInProject(before, 'a', { x: undefined }))).toBe(before)
  })
})

describe('removeElementFromProject', () => {
  it('removes only the target and keeps the order of the rest', () => {
    const after = unwrap(removeElementFromProject(threeElementProject(), 'b'))
    expect(after.elements.map((e) => e.id)).toEqual(['a', 'c'])
  })

  it('fails for an unknown id', () => {
    expect(removeElementFromProject(threeElementProject(), 'nope').ok).toBe(false)
  })
})
