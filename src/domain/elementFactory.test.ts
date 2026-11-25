import { describe, expect, it } from 'vitest'
import { createElement, nextElementName } from './elementFactory'
import { addElementToProject, createEmptyProject, removeElementFromProject } from './projectOperations'
import type { MotionProject } from './types'
import { unwrap } from '../testing/unwrap'

function projectWith(...types: Parameters<typeof createElement>[1][]): MotionProject {
  let project = createEmptyProject({ id: 'p1' })
  for (const type of types) {
    project = unwrap(addElementToProject(project, createElement(project, type)))
  }
  return project
}

describe('createElement', () => {
  it('generates a unique id every time', () => {
    const project = createEmptyProject()
    const ids = new Set(Array.from({ length: 200 }, () => createElement(project, 'rectangle').id))
    expect(ids.size).toBe(200)
  })

  it('uses a given id (so tests can be deterministic)', () => {
    expect(createElement(createEmptyProject(), 'text', 'fixed-id').id).toBe('fixed-id')
  })

  it('gives each type its defaults', () => {
    const project = createEmptyProject()
    const text = createElement(project, 'text')
    const rectangle = createElement(project, 'rectangle')
    const circle = createElement(project, 'circle')
    const button = createElement(project, 'button')

    expect(text.text).toBe('Text')
    expect(button.text).toBe('Button')
    expect('text' in rectangle).toBe(false)
    expect('text' in circle).toBe(false)
    expect(circle.width).toBe(circle.height)
    for (const element of [text, rectangle, circle, button]) {
      expect(element.rotation).toBe(0)
      expect(element.opacity).toBe(1)
    }
  })

  it('centres the first element and cascades the following ones', () => {
    const project = projectWith()
    const first = createElement(project, 'rectangle') // 200 x 120 on a 960 x 540 canvas
    expect(first.x).toBe(380)
    expect(first.y).toBe(210)

    const second = createElement(projectWith('rectangle'), 'rectangle')
    expect(second.x).toBe(380 + 24)
    expect(second.y).toBe(210 + 24)
  })

  it('keeps cascading elements on the canvas by wrapping after 8', () => {
    const project = projectWith(...Array.from({ length: 8 }, () => 'rectangle' as const))
    const ninth = createElement(project, 'rectangle')
    expect(ninth.x).toBe(380)
    expect(ninth.y).toBe(210)
  })

  it('does not share its style object between elements', () => {
    const project = createEmptyProject()
    const a = createElement(project, 'rectangle')
    const b = createElement(project, 'rectangle')
    expect(a.style).not.toBe(b.style)
  })
})

describe('nextElementName', () => {
  it('numbers each type separately', () => {
    const project = projectWith('rectangle', 'rectangle', 'circle')
    expect(nextElementName(project, 'rectangle')).toBe('Rectangle 3')
    expect(nextElementName(project, 'circle')).toBe('Circle 2')
    expect(nextElementName(project, 'text')).toBe('Text 1')
  })

  it('never reuses a name after a deletion', () => {
    let project = projectWith('rectangle', 'rectangle') // Rectangle 1, Rectangle 2
    const first = project.elements[0]
    if (!first) throw new Error('expected an element')
    project = unwrap(removeElementFromProject(project, first.id)) // only "Rectangle 2" is left
    expect(nextElementName(project, 'rectangle')).toBe('Rectangle 3')
  })
})
