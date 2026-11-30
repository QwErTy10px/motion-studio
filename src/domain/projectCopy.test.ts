import { describe, expect, it } from 'vitest'
import { createElement } from './elementFactory'
import { parseProject } from './projectJson'
import { addElementToProject, copyProject, createEmptyProject } from './projectOperations'
import { LIMITS } from './schema'
import { unwrap } from '../testing/unwrap'

describe('copyProject', () => {
  const original = (() => {
    const empty = createEmptyProject({ id: 'orig', name: 'My project' })
    return unwrap(addElementToProject(empty, createElement(empty, 'circle')))
  })()

  it('gives a new id and a "(copy)" name, and keeps everything else', () => {
    const copy = copyProject(original)
    expect(copy.id).not.toBe(original.id)
    expect(copy.name).toBe('My project (copy)')
    expect(copy.elements).toEqual(original.elements)
    expect(copy.canvas).toEqual(original.canvas)
    expect(copy.schemaVersion).toBe(original.schemaVersion)
  })

  it('does not change the original', () => {
    const before = structuredClone(original)
    copyProject(original)
    expect(original).toEqual(before)
  })

  it('gives every copy its own id', () => {
    expect(copyProject(original).id).not.toBe(copyProject(original).id)
  })

  it('shortens a very long name so the copy still passes validation', () => {
    const long = createEmptyProject({ name: 'x'.repeat(LIMITS.name.maxLength) })
    const copy = copyProject(long)
    expect(copy.name.length).toBeLessThanOrEqual(LIMITS.name.maxLength)
    expect(copy.name.endsWith(' (copy)')).toBe(true)
    expect(parseProject(copy).ok).toBe(true)
  })

  it('a copy of a copy is still valid', () => {
    expect(parseProject(copyProject(copyProject(original))).ok).toBe(true)
  })
})
