import { describe, expect, it } from 'vitest'
import { createElement } from './elementFactory'
import { createEmptyProject } from './projectOperations'
import { canvasElementSchema, elementPatchSchema, firstErrorMessage, motionProjectSchema } from './schema'
import type { ElementType } from './types'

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
