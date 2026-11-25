/**
 * Guards the architecture rule: `src/domain/` must stay free of React, Zustand,
 * the UI and browser-only APIs, so a backend or MCP server can reuse it.
 *
 * It reads the real source text of every non-test file in this folder.
 */
import { describe, expect, it } from 'vitest'

const sources = import.meta.glob('./*.ts', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>

const domainFiles = Object.entries(sources).filter(([path]) => !path.endsWith('.test.ts'))

/** Only these packages may be imported from the domain layer. */
const ALLOWED_PACKAGES = new Set(['zod', 'immer'])

function importedModules(source: string): string[] {
  return [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((match) => match[1] ?? '')
}

describe('domain layer boundary', () => {
  it('finds the domain files (guards against this test silently checking nothing)', () => {
    expect(domainFiles.length).toBeGreaterThanOrEqual(5)
  })

  it.each(domainFiles)('%s imports only siblings, zod or immer', (path, source) => {
    for (const module of importedModules(source)) {
      const isSibling = module.startsWith('./')
      expect(isSibling || ALLOWED_PACKAGES.has(module), `${path} imports "${module}"`).toBe(true)
    }
  })

  it.each(domainFiles)('%s uses no browser-only globals', (path, source) => {
    expect(source, path).not.toMatch(/\b(window|document|localStorage|sessionStorage)\./)
  })
})
