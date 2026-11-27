import { describe, expect, it } from 'vitest'
import { createElement } from './elementFactory'
import { createEmptyProject } from './projectOperations'
import { canvasElementSchema, elementPatchSchema, firstErrorMessage, LIMITS, motionProjectSchema } from './schema'
import type { ElementType, MotionProject } from './types'

const ELEMENT_TYPES: ElementType[] = ['text', 'rectangle', 'circle', 'button']

describe('elementPatchSchema', () => {
  it('accepts a partial patch and an empty patch', () => {
    expect(elementPatchSchema.safeParse({ x: 10 }).success).toBe(true)
    expect(elementPatchSchema.safeParse({ x: 1, y: 2, width: 3, height: 4, rotation: 5, opacity: 0.5 }).success).toBe(true)
    expect(elementPatchSchema.safeParse({}).success).toBe(true)
  })

  it('accepts values exactly on the limits', () => {
    for (const patch of [{ opacity: 0 }, { opacity: 1 }, { width: 1 }, { x: -10_000 }, { x: 10_000 }, { rotation: -3600 }]) {
      expect(elementPatchSchema.safeParse(patch).success, JSON.stringify(patch)).toBe(true)
    }
  })

  it('rejects values outside the limits', () => {
    const bad = [
      { width: 0 },
      { height: -5 },
      { width: 10_001 },
      { opacity: 1.5 },
      { opacity: -0.1 },
      { rotation: 3601 },
      { x: 10_001 },
      { y: -10_001 },
    ]
    for (const patch of bad) {
      expect(elementPatchSchema.safeParse(patch).success, JSON.stringify(patch)).toBe(false)
    }
  })

  it('rejects NaN, Infinity and non-numbers', () => {
    // (`undefined` is NOT in this list: the schema allows it, and the update operation
    // ignores it. See "ignores keys whose value is undefined" in projectOperations.test.ts.)
    for (const value of [Number.NaN, Infinity, -Infinity, '10', null, true]) {
      expect(elementPatchSchema.safeParse({ x: value }).success, String(value)).toBe(false)
    }
  })

  it('rejects unknown keys, so id and type can never be patched', () => {
    expect(elementPatchSchema.safeParse({ id: 'hacked' }).success).toBe(false)
    expect(elementPatchSchema.safeParse({ type: 'circle' }).success).toBe(false)
    expect(elementPatchSchema.safeParse({ x: 1, banana: 2 }).success).toBe(false)
  })

  it('produces readable error messages', () => {
    const tooSmall = elementPatchSchema.safeParse({ width: 0 })
    expect(!tooSmall.success && firstErrorMessage(tooSmall.error)).toBe('Width must be at least 1')

    const tooBig = elementPatchSchema.safeParse({ opacity: 2 })
    expect(!tooBig.success && firstErrorMessage(tooBig.error)).toBe('Opacity must be at most 1')

    const notNumber = elementPatchSchema.safeParse({ x: 'abc' })
    expect(!notNumber.success && firstErrorMessage(notNumber.error)).toBe('X must be a number')
  })
})

describe('element rules that go beyond one field', () => {
  const project = createEmptyProject({ id: 'p1' })
  const rectangle = createElement(project, 'rectangle', 'r')
  const button = createElement(project, 'button', 'b')

  const error = (value: unknown) => {
    const result = canvasElementSchema.safeParse(value)
    return result.success ? null : firstErrorMessage(result.error)
  }

  describe('names', () => {
    it('trims surrounding spaces instead of rejecting them', () => {
      const result = canvasElementSchema.safeParse({ ...rectangle, name: '  Hero  ' })
      expect(result.success && result.data.name).toBe('Hero')
    })

    it('rejects an empty name and a name that is only spaces', () => {
      expect(error({ ...rectangle, name: '' })).toBe('Name must not be empty')
      expect(error({ ...rectangle, name: '    ' })).toBe('Name must not be empty')
    })

    it('accepts exactly the longest name and rejects one character more', () => {
      const longest = 'x'.repeat(LIMITS.name.maxLength)
      expect(canvasElementSchema.safeParse({ ...rectangle, name: longest }).success).toBe(true)
      expect(error({ ...rectangle, name: `${longest}x` })).toBe(`Name must be at most ${LIMITS.name.maxLength} characters`)
    })

    it('rejects a name that is not text', () => {
      expect(error({ ...rectangle, name: 5 })).toBe('Name must be text')
    })
  })

  describe('text', () => {
    it('is required on text and button elements and forbidden on the others', () => {
      expect(error({ ...button, text: undefined })).toBe('A button element needs text')
      expect(error({ ...rectangle, text: 'Hello' })).toBe('A rectangle element cannot have text')
      expect(error({ ...createElement(project, 'circle', 'c'), text: 'Hello' })).toBe('A circle element cannot have text')
      expect(error({ ...createElement(project, 'text', 't'), text: undefined })).toBe('A text element needs text')
    })

    it('allows empty text on a button', () => {
      expect(canvasElementSchema.safeParse({ ...button, text: '' }).success).toBe(true)
    })

    it('accepts exactly the longest label and rejects one character more', () => {
      const longest = 'x'.repeat(LIMITS.text.maxLength)
      expect(canvasElementSchema.safeParse({ ...button, text: longest }).success).toBe(true)
      expect(error({ ...button, text: `${longest}x` })).toBe(`Text must be at most ${LIMITS.text.maxLength} characters`)
    })
  })

  describe('font weight', () => {
    const withWeight = (fontWeight: number) => ({ ...rectangle, style: { ...rectangle.style, fontWeight } })

    it.each([100, 200, 400, 600, 900])('accepts %i', (weight) => {
      expect(canvasElementSchema.safeParse(withWeight(weight)).success).toBe(true)
    })

    it.each([150, 399, 450.5])('rejects %s (not a multiple of 100)', (weight) => {
      expect(error(withWeight(weight))).toBe('Font weight must be a multiple of 100')
    })

    it('still enforces the range', () => {
      expect(error(withWeight(0))).toBe('Font weight must be at least 100')
      expect(error(withWeight(1000))).toBe('Font weight must be at most 900')
    })
  })
})

describe('project rules that go beyond one field', () => {
  const projectWith = (...ids: string[]): MotionProject => {
    const empty = createEmptyProject({ id: 'p1' })
    return { ...empty, elements: ids.map((id) => createElement(empty, 'rectangle', id)) }
  }

  it('accepts unique ids', () => {
    expect(motionProjectSchema.safeParse(projectWith('a', 'b', 'c')).success).toBe(true)
  })

  it('rejects a repeated id and points at the repeat', () => {
    const result = motionProjectSchema.safeParse(projectWith('a', 'b', 'a'))
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues).toHaveLength(1)
      expect(result.error.issues[0]).toMatchObject({ message: 'Duplicate element id "a"', path: ['elements', 2, 'id'] })
    }
  })

  it('reports every repeat', () => {
    const result = motionProjectSchema.safeParse(projectWith('a', 'a', 'a'))
    expect(!result.success && result.error.issues.map((issue) => issue.path)).toEqual([
      ['elements', 1, 'id'],
      ['elements', 2, 'id'],
    ])
  })

  it('trims and limits the project name', () => {
    const trimmed = motionProjectSchema.safeParse({ ...projectWith(), name: '  My film ' })
    expect(trimmed.success && trimmed.data.name).toBe('My film')
    expect(motionProjectSchema.safeParse({ ...projectWith(), name: ' ' }).success).toBe(false)
    expect(motionProjectSchema.safeParse({ ...projectWith(), name: 'x'.repeat(LIMITS.name.maxLength + 1) }).success).toBe(false)
  })
})

describe('full-model schemas stay in step with the factories', () => {
  it('every element the factory creates is valid', () => {
    const project = createEmptyProject({ id: 'p1' })
    for (const type of ELEMENT_TYPES) {
      const result = canvasElementSchema.safeParse(createElement(project, type))
      expect(result.success, type).toBe(true)
    }
  })

  it('an empty project is valid', () => {
    expect(motionProjectSchema.safeParse(createEmptyProject()).success).toBe(true)
  })

  it('rejects a project with an invalid element', () => {
    const project = createEmptyProject()
    const broken = { ...project, elements: [{ ...createElement(project, 'circle'), opacity: 9 }] }
    expect(motionProjectSchema.safeParse(broken).success).toBe(false)
  })
})
