import { describe, expect, it } from 'vitest'
import { createElement } from '../domain/elementFactory'
import { createEmptyProject } from '../domain/projectOperations'
import { layersFrontToBack } from './layerOrder'

const project = createEmptyProject({ id: 'p' })
const els = ['a', 'b', 'c'].map((id) => createElement(project, 'rectangle', id))

describe('layersFrontToBack', () => {
  it('lists the front (last) element first', () => {
    expect(layersFrontToBack(els).map((e) => e.id)).toEqual(['c', 'b', 'a'])
  })

  it('returns an empty list for no elements', () => {
    expect(layersFrontToBack([])).toEqual([])
  })

  it('does not reorder the original array', () => {
    layersFrontToBack(els)
    expect(els.map((e) => e.id)).toEqual(['a', 'b', 'c'])
  })

  it('keeps the same element objects (no copies)', () => {
    expect(layersFrontToBack(els)[0]).toBe(els[2])
  })
})
