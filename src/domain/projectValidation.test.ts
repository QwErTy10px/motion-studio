import { describe, expect, it } from 'vitest'
import { elementHasText, elementTextProblem, findDuplicateIds } from './projectValidation'
import type { ElementType } from './types'

describe('elementHasText', () => {
  it('is true for text and button only', () => {
    const answers = (['text', 'button', 'rectangle', 'circle'] as ElementType[]).map((type) => [type, elementHasText(type)])
    expect(answers).toEqual([
      ['text', true],
      ['button', true],
      ['rectangle', false],
      ['circle', false],
    ])
  })
})

describe('elementTextProblem', () => {
  it.each<ElementType>(['text', 'button'])('accepts a %s that has text, including empty text', (type) => {
    expect(elementTextProblem({ type, text: 'Hello' })).toBeNull()
    expect(elementTextProblem({ type, text: '' })).toBeNull()
  })

  it.each<ElementType>(['rectangle', 'circle'])('accepts a %s without text', (type) => {
    expect(elementTextProblem({ type })).toBeNull()
  })

  it.each<ElementType>(['text', 'button'])('reports a %s without text', (type) => {
    expect(elementTextProblem({ type })).toBe(`A ${type} element needs text`)
  })

  it.each<ElementType>(['rectangle', 'circle'])('reports a %s that has text', (type) => {
    expect(elementTextProblem({ type, text: 'oops' })).toBe(`A ${type} element cannot have text`)
    // Empty text is still text: the rule is about presence, not length.
    expect(elementTextProblem({ type, text: '' })).toBe(`A ${type} element cannot have text`)
  })
})

describe('findDuplicateIds', () => {
  it('returns nothing for unique ids and for an empty list', () => {
    expect(findDuplicateIds([])).toEqual([])
    expect(findDuplicateIds([{ id: 'a' }, { id: 'b' }, { id: 'c' }])).toEqual([])
  })

  it('reports the later use of a repeated id, not the first', () => {
    expect(findDuplicateIds([{ id: 'a' }, { id: 'b' }, { id: 'a' }])).toEqual([{ id: 'a', index: 2 }])
  })

  it('reports every repeat, so an error can point at each one', () => {
    const duplicates = findDuplicateIds([{ id: 'a' }, { id: 'a' }, { id: 'b' }, { id: 'a' }, { id: 'b' }])
    expect(duplicates).toEqual([
      { id: 'a', index: 1 },
      { id: 'a', index: 3 },
      { id: 'b', index: 4 },
    ])
  })

  it('treats ids as case-sensitive text', () => {
    expect(findDuplicateIds([{ id: 'a' }, { id: 'A' }])).toEqual([])
  })
})
