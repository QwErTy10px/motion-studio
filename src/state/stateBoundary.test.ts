/**
 * Guards the architecture rule for the state layer: `src/state/` has no React, no UI and no browser.
 *
 * Why. The stores and commands must run unchanged in Node (tests today, an MCP server or script
 * later). That only works if nothing in this folder depends on React, on a component, or on a
 * browser-only global. It reads the real source text of every non-test file in this folder.
 *
 * Allowed imports: siblings, `src/domain`, `zustand/vanilla` (zustand without React), and TYPES from
 * `src/persistence` (a type leaves no trace at run time, so it cannot pull a database into the state layer).
 */
import { describe, expect, it } from 'vitest'
import { importStatements, type ImportStatement } from '../testing/imports'

const sources = import.meta.glob('./*.ts', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>
const stateFiles = Object.entries(sources).filter(([path]) => !path.endsWith('.test.ts'))

const ALLOWED_PACKAGES = new Set(['zustand/vanilla'])

function isAllowed({ module, typeOnly }: ImportStatement): boolean {
  if (module.startsWith('./')) return true
  if (module.startsWith('../domain/')) return true
  if (module.startsWith('../persistence/')) return typeOnly
  return ALLOWED_PACKAGES.has(module)
}

describe('state layer boundary', () => {
  it('finds the state files (guards against this test silently checking nothing)', () => {
    expect(stateFiles.length).toBeGreaterThanOrEqual(6)
  })

  it.each(stateFiles)('%s imports only siblings, the domain, zustand/vanilla or persistence types', (path, source) => {
    for (const statement of importStatements(source)) {
      expect(isAllowed(statement), `${path} imports "${statement.module}"`).toBe(true)
    }
  })

  it.each(stateFiles)('%s never imports React, the plain zustand package or the UI', (path, source) => {
    for (const { module } of importStatements(source)) {
      expect(module, path).not.toMatch(/^react(-dom)?(\/|$)/)
      expect(module, path).not.toBe('zustand') // `zustand` itself brings React; `zustand/vanilla` does not
      expect(module, path).not.toMatch(/\/ui\//)
    }
  })

  it.each(stateFiles)('%s uses no browser-only globals', (path, source) => {
    expect(source, path).not.toMatch(/\b(window|document|localStorage|sessionStorage|indexedDB)\b\s*[.[]/)
  })

  it('only editorCommands.ts and persistenceCommands.ts read the app session (everything else is handed its stores)', () => {
    const importers = stateFiles
      .filter(([, source]) => importStatements(source).some(({ module }) => module === './appSession'))
      .map(([path]) => path)
    expect(importers).toEqual(['./editorCommands.ts', './persistenceCommands.ts'])
  })
})

describe('isAllowed (the rule itself)', () => {
  it('allows the permitted modules', () => {
    expect(isAllowed({ module: './projectStore', typeOnly: false })).toBe(true)
    expect(isAllowed({ module: '../domain/schema', typeOnly: false })).toBe(true)
    expect(isAllowed({ module: 'zustand/vanilla', typeOnly: false })).toBe(true)
    expect(isAllowed({ module: '../persistence/repository', typeOnly: true })).toBe(true)
  })

  it('refuses everything else', () => {
    expect(isAllowed({ module: 'react', typeOnly: false })).toBe(false)
    expect(isAllowed({ module: 'zustand', typeOnly: false })).toBe(false)
    expect(isAllowed({ module: '../ui/useStores', typeOnly: false })).toBe(false)
    expect(isAllowed({ module: 'immer', typeOnly: false })).toBe(false)
    expect(isAllowed({ module: '../persistence/indexedDbRepository', typeOnly: false })).toBe(false)
    expect(isAllowed({ module: 'idb', typeOnly: false })).toBe(false)
  })
})
