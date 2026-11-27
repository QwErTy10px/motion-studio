/**
 * Test helper for the architecture ("boundary") tests: reads the import statements out of a source
 * file's text, so a test can assert which modules a layer is allowed to depend on.
 *
 * It looks only at lines that START with `import` or `export`, so a sentence in a comment that
 * happens to contain "import" or "from" is ignored. The clause between the keyword and the path may
 * not contain `=`, `(`, `)`, quotes or `;`, which keeps `export const x = ...` from being mistaken
 * for a re-export.
 */
export interface ImportStatement {
  /** The module path exactly as written, e.g. `'../domain/schema'` or `'zustand/vanilla'`. */
  module: string
  /** True for `import type ... from` / `export type ... from`, which leave no trace at run time. */
  typeOnly: boolean
}

const IMPORT_PATTERN = /(?:^|\n)[ \t]*(?:import|export)\s+(type\s+)?(?:[^'";=()]*?\s+from\s+)?['"]([^'"]+)['"]/g

export function importStatements(source: string): ImportStatement[] {
  // Some Windows editors save files with a byte-order mark (an invisible U+FEFF) at the very start.
  // It would sit in front of the first `import` and hide it from the line-start anchor, which would
  // let a file slip past a boundary test. Found by a negative control; see imports.test.ts.
  const text = source.replace(/^﻿/, '')
  return [...text.matchAll(IMPORT_PATTERN)].map((match) => ({
    module: match[2] ?? '',
    typeOnly: match[1] !== undefined,
  }))
}
