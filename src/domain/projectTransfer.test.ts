import { describe, expect, it } from 'vitest'
import { createElement } from './elementFactory'
import { CURRENT_SCHEMA_VERSION } from './migrations'
import { MAX_IMPORT_CHARACTERS, exportFileName, importProjectJson, parseProject, serializeProject } from './projectJson'
import { addElementToProject, createEmptyProject, renameProject } from './projectOperations'
import { LIMITS } from './schema'
import { unwrap } from '../testing/unwrap'

const sample = (() => {
  let project = createEmptyProject({ id: 'orig', name: 'Sample' })
  project = unwrap(addElementToProject(project, createElement(project, 'text')))
  return unwrap(addElementToProject(project, createElement(project, 'button')))
})()

describe('renameProject', () => {
  it('renames, trimming spaces', () => {
    expect(unwrap(renameProject(sample, '  New name '))).toEqual({ ...sample, name: 'New name' })
  })
  it('refuses an empty, blank, non-text or too long name', () => {
    for (const bad of ['', '   ', 5, null, undefined, 'x'.repeat(LIMITS.name.maxLength + 1)]) {
      expect(renameProject(sample, bad).ok, String(bad)).toBe(false)
    }
  })
  it('the same name is not a change (the same object comes back)', () => {
    expect(unwrap(renameProject(sample, 'Sample'))).toBe(sample)
    expect(unwrap(renameProject(sample, ' Sample '))).toBe(sample)
  })
  it('does not change the original', () => {
    const before = structuredClone(sample)
    renameProject(sample, 'Other')
    expect(sample).toEqual(before)
  })
})

describe('importProjectJson', () => {
  it('gives the project a new id and keeps everything else', () => {
    const imported = unwrap(importProjectJson(serializeProject(sample)))
    expect(imported.id).not.toBe('orig')
    expect({ ...imported, id: 'orig' }).toEqual(sample)
    expect(parseProject(imported).ok).toBe(true)
  })
  it('gives a new id every time', () => {
    const text = serializeProject(sample)
    expect(unwrap(importProjectJson(text)).id).not.toBe(unwrap(importProjectJson(text)).id)
  })
  it('refuses a file over the size limit before parsing it', () => {
    const result = importProjectJson(' '.repeat(MAX_IMPORT_CHARACTERS + 1))
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/too large/) })
  })
  it('refuses text that is not JSON, and valid JSON that is not a project', () => {
    expect(importProjectJson('{oops')).toMatchObject({ ok: false, error: expect.stringMatching(/Not valid JSON/) })
    expect(importProjectJson('{}')).toMatchObject({ ok: false })
  })
  it('refuses a newer schema version with a clear message', () => {
    const newer = JSON.stringify({ ...sample, schemaVersion: CURRENT_SCHEMA_VERSION + 1 })
    expect(importProjectJson(newer)).toMatchObject({ ok: false, error: expect.stringMatching(/newer version/) })
  })
})

describe('the element limit', () => {
  const crowded = (count: number) => ({
    ...sample,
    elements: Array.from({ length: count }, (_, i) => ({ ...sample.elements[0]!, id: `e${i}` })),
  })
  it('accepts exactly the maximum and refuses one more, when parsing', () => {
    expect(parseProject(crowded(LIMITS.elements.maxCount)).ok).toBe(true)
    expect(parseProject(crowded(LIMITS.elements.maxCount + 1))).toMatchObject({ ok: false, error: expect.stringMatching(/at most 1000 elements/) })
  })
  it('refuses adding an element to a full project', () => {
    const full = parseProject(crowded(LIMITS.elements.maxCount))
    const project = unwrap(full)
    expect(addElementToProject(project, createElement(createEmptyProject(), 'text'))).toMatchObject({ ok: false, error: expect.stringMatching(/at most 1000 elements/) })
  })
})

describe('exportFileName', () => {
  it('names the file after the project', () => {
    expect(exportFileName('My project')).toBe('My project.motion.json')
  })
  it('replaces characters that are not allowed in file names', () => {
    expect(exportFileName('a/b:c')).toBe('a-b-c.motion.json')
  })
})

// The largest legal project, the import limit and the computed upper bound are tested in projectSize.test.ts.

describe('Unicode survives export and import exactly', () => {
  it.each([
    ['emoji and surrogate pairs', '🎬 Motion 😀 Studio 👩🏽‍💻'],
    ['Chinese, Arabic (right to left), Hindi and Thai', '动画 مرحبا नमस्ते สวัสดี'],
    ['combining marks', 'é ä ñ'],
    ['quotes, backslashes and a line break', 'say "hi" \\ and\nnew line'],
    ['a zero-width joiner and a byte-order mark inside', 'a‍b﻿c'],
  ])('%s', (_label, value) => {
    let project = createEmptyProject({ id: 'u', name: `Name ${value}`.slice(0, 100) })
    project = unwrap(addElementToProject(project, { ...createElement(project, 'button'), name: value.slice(0, 100), text: value }))
    const imported = unwrap(importProjectJson(serializeProject(project)))
    expect(imported.name).toBe(project.name)
    expect(imported.elements[0]!.text).toBe(value)
    expect(imported.elements[0]!.name).toBe(value.slice(0, 100).trim())
  })
})
