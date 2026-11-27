/**
 * Guards the architecture rule: UI components do not contain state logic.
 *
 * Components may READ the stores (with selectors) and CALL commands from
 * `state/editorCommands`. They must not run domain operations, validate values, or
 * write to a store directly, because that would duplicate state logic that belongs in
 * `src/domain` and `src/state`.
 *
 * It reads the real source text of every non-test file in src/ui.
 */
import { describe, expect, it } from 'vitest'

const sources = import.meta.glob('./*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>
const uiFiles = Object.entries(sources).filter(([path]) => !/\.test\.tsx?$/.test(path))

/** Modules that build or validate project data. The UI must not import them. */
const FORBIDDEN_MODULES = [/^immer$/, /^zod$/, /domain\/schema$/, /domain\/elementFactory$/]

function importedModules(source: string): string[] {
  return [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((match) => match[1] ?? '')
}

describe('UI layer boundary', () => {
  it('finds the UI files (guards against this test silently checking nothing)', () => {
    expect(uiFiles.length).toBeGreaterThanOrEqual(8)
  })

  it.each(uiFiles)('%s does not import immer, zod, the schema or the element factory', (path, source) => {
    for (const module of importedModules(source)) {
      for (const pattern of FORBIDDEN_MODULES) {
        expect(pattern.test(module), `${path} imports "${module}"`).toBe(false)
      }
    }
  })

  it('keeps react-moveable isolated in SelectionOverlay.tsx', () => {
    const importers = uiFiles
      .filter(([, source]) => importedModules(source).includes('react-moveable'))
      .map(([path]) => path)
    expect(importers).toEqual(['./SelectionOverlay.tsx'])
  })

  it('keeps the checkResizableError workaround (and its explanation) in SelectionOverlay.tsx', () => {
    const overlay = sources['./SelectionOverlay.tsx'] ?? ''
    expect(overlay).toMatch(/checkResizableError=\{false\}/)
    expect(overlay).toMatch(/corrective/)
  })

  it.each(uiFiles)('%s never calls the domain mutation functions', (path, source) => {
    expect(source, path).not.toMatch(/\b(addElementToProject|updateElementInProject|removeElementFromProject)\b/)
  })

  it.each(uiFiles)('%s does not write to the stores directly', (path, source) => {
    // Subscribing with a selector is fine. Writing is not: go through editorCommands.
    expect(source, path).not.toMatch(/\.(getState|setState)\s*\(/)
    expect(source, path).not.toMatch(/\bsetSelectedElementId\b/)
    // Store actions are reached as `something.addElement(...)`. Commands are called bare.
    expect(source, path).not.toMatch(/\.(addElement|updateElement|removeElement)\b/)
  })
})
