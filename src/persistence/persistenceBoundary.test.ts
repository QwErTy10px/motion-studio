/**
 * Guards the architecture rule for the persistence layer, BEFORE any persistence code exists.
 *
 * `src/persistence/` will hold the code that talks to IndexedDB (Phase 1.5, Checkpoint 4). It is a
 * boundary on purpose: it may use the domain (to validate what it reads) and the `idb` package, and
 * nothing else. In particular it must not import React, Zustand, the state layer or the UI, so the
 * same storage code could later run behind a server, or be swapped for another storage.
 *
 * Today this folder holds only this test, so the file checks below have nothing to look at yet and
 * pass trivially. The rule itself (`persistenceProblem`) is tested directly, so it is proven correct
 * now and starts guarding real files the moment the first one is added. The "finds the files" guard
 * that the other boundary tests have is added together with the first persistence file.
 */
import { describe, expect, it } from 'vitest'
import { importStatements, type ImportStatement } from '../testing/imports'

const sources = import.meta.glob('./*.ts', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>
const persistenceFiles = Object.entries(sources).filter(([path]) => !path.endsWith('.test.ts'))

const ALLOWED_PACKAGES = new Set(['idb'])

/** The reason an import is not allowed in the persistence layer, or `null` when it is fine. */
function persistenceProblem({ module }: ImportStatement): string | null {
  if (module.startsWith('./')) return null
  if (module.startsWith('../domain/')) return null
  if (ALLOWED_PACKAGES.has(module)) return null
  if (/^react(-dom)?(\/|$)/.test(module)) return 'persistence must not use React'
  if (module === 'zustand' || module.startsWith('zustand/')) return 'persistence must not use Zustand'
  if (module.startsWith('../state/') || module === '../state') return 'persistence must not import the state layer'
  if (module.startsWith('../ui/') || module === '../ui') return 'persistence must not import the UI'
  return `persistence may import only siblings, ../domain and idb, not "${module}"`
}

// These loop inside one test each, instead of `it.each(persistenceFiles)`, because Vitest treats
// `it.each([])` as an error and there are no persistence files yet. With files they check every one.
describe('persistence layer boundary', () => {
  it('every persistence file imports only siblings, the domain or idb', () => {
    for (const [path, source] of persistenceFiles) {
      for (const statement of importStatements(source)) {
        expect(persistenceProblem(statement), `${path} imports "${statement.module}"`).toBeNull()
      }
    }
  })

  it('no persistence file touches window, document or the Web Storage APIs', () => {
    for (const [path, source] of persistenceFiles) {
      expect(source, path).not.toMatch(/\b(window|document|localStorage|sessionStorage)\b\s*[.[]/)
    }
  })
})

describe('persistenceProblem (the rule itself)', () => {
  const value = (module: string): ImportStatement => ({ module, typeOnly: false })

  it('allows siblings, the domain and idb', () => {
    expect(persistenceProblem(value('./repository'))).toBeNull()
    expect(persistenceProblem(value('../domain/projectJson'))).toBeNull()
    expect(persistenceProblem(value('idb'))).toBeNull()
  })

  it('refuses React, Zustand, the state layer and the UI, each with its own reason', () => {
    expect(persistenceProblem(value('react'))).toBe('persistence must not use React')
    expect(persistenceProblem(value('react-dom/client'))).toBe('persistence must not use React')
    expect(persistenceProblem(value('zustand'))).toBe('persistence must not use Zustand')
    expect(persistenceProblem(value('zustand/vanilla'))).toBe('persistence must not use Zustand')
    expect(persistenceProblem(value('../state/session'))).toBe('persistence must not import the state layer')
    expect(persistenceProblem(value('../ui/useStores'))).toBe('persistence must not import the UI')
  })

  it('refuses any other package, so a new dependency needs a conscious decision', () => {
    expect(persistenceProblem(value('lodash'))).toContain('may import only siblings')
    expect(persistenceProblem(value('zod'))).toContain('may import only siblings') // validation goes through the domain
  })
})
