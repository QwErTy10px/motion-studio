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
import packageJson from '../../package.json?raw'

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

  it('pins react-moveable to an exact version', () => {
    // react-moveable is 0.x, where a minor release may change behaviour, and the app relies on three
    // non-default options (see SelectionOverlay.tsx). A "^" range would let `npm install` upgrade it
    // silently. To upgrade on purpose: change this version, then run `npm run verify:browser`.
    const { dependencies } = JSON.parse(packageJson) as { dependencies: Record<string, string> }
    expect(dependencies['react-moveable']).toMatch(/^\d+\.\d+\.\d+$/)
  })

  it('keeps the checkResizableError workaround (and its explanation) in SelectionOverlay.tsx', () => {
    const overlay = sources['./SelectionOverlay.tsx'] ?? ''
    expect(overlay).toMatch(/checkResizableError=\{false\}/)
    expect(overlay).toMatch(/corrective/)
  })

  it.each(uiFiles)('%s never calls the domain mutation functions', (path, source) => {
    expect(source, path).not.toMatch(/\b(addElementToProject|updateElementInProject|removeElementFromProject)\b/)
  })

  it.each(uiFiles)('%s does not import the persistence layer or IndexedDB', (path, source) => {
    // Saving is the state layer's job (Phase 1.5, Checkpoint 4). Components only see its status, through
    // `useStores.ts` and the commands in `state/persistenceCommands.ts`, never the `src/persistence/` folder.
    for (const module of importedModules(source)) {
      expect(module, `${path} imports "${module}"`).not.toMatch(/persistence\//)
      expect(module, `${path} imports "${module}"`).not.toBe('idb')
    }
  })

  it('lets only useStores.ts import the app session or the store and command factories', () => {
    // Components read stores through the hooks in useStores.ts and change them through editorCommands.ts.
    // Importing the session (or building their own commands) elsewhere would be a second way in.
    const importers = uiFiles
      .filter(([, source]) =>
        importedModules(source).some((module) => /state\/(appSession|session|projectStore|editorStore|historyStore|createEditorCommands)$/.test(module)),
      )
      .map(([path]) => path)
    expect(importers).toEqual(['./useStores.ts'])
  })

  it.each(uiFiles)('%s does not write to the stores directly', (path, source) => {
    // Subscribing with a selector is fine. Writing is not: go through editorCommands.
    expect(source, path).not.toMatch(/\.(getState|setState)\s*\(/)
    expect(source, path).not.toMatch(/\bsetSelectedElementId\b/)
    // Store actions are reached as `something.addElement(...)`. Commands are called bare.
    expect(source, path).not.toMatch(/\.(addElement|updateElement|removeElement)\b/)
  })
})
