import { describe, expect, it } from 'vitest'
import { importStatements } from './imports'

describe('importStatements (the helper the boundary tests rely on)', () => {
  it('reads plain, named, default, namespace and side-effect imports', () => {
    const source = [
      "import { a } from './a'",
      "import b from '../b'",
      "import * as c from 'pkg'",
      "import './style.css'",
    ].join('\n')
    expect(importStatements(source)).toEqual([
      { module: './a', typeOnly: false },
      { module: '../b', typeOnly: false },
      { module: 'pkg', typeOnly: false },
      { module: './style.css', typeOnly: false },
    ])
  })

  it('reads default-plus-named imports, star re-exports and aliased star re-exports', () => {
    const source = ["import react, { useState } from 'react'", "export * from './all'", "export * as ns from './namespaced'"].join('\n')
    expect(importStatements(source)).toEqual([
      { module: 'react', typeOnly: false },
      { module: './all', typeOnly: false },
      { module: './namespaced', typeOnly: false },
    ])
  })

  it('tells type-only imports from value imports', () => {
    const source = ["import type { A } from './a'", "import { type B } from './b'", "import { c, type D } from './c'"].join('\n')
    expect(importStatements(source)).toEqual([
      { module: './a', typeOnly: true },
      { module: './b', typeOnly: false }, // still a run-time import under verbatimModuleSyntax
      { module: './c', typeOnly: false },
    ])
  })

  it('reads imports that span several lines, and re-exports', () => {
    const source = "import {\n  a,\n  b,\n} from './ab'\nexport { c } from './c'\nexport type { D } from './d'"
    expect(importStatements(source)).toEqual([
      { module: './ab', typeOnly: false },
      { module: './c', typeOnly: false },
      { module: './d', typeOnly: true },
    ])
  })

  it('does not mistake comments, strings or ordinary exports for imports', () => {
    const source = [
      '/**',
      " * We import { x } from 'nowhere' in the example below.",
      ' */',
      "// import { y } from 'also-nowhere'",
      "export const route = 'from here'",
      'export const { one, two } = something',
      'export function f() {}',
    ].join('\n')
    expect(importStatements(source)).toEqual([])
  })

  it('finds the first import even when the file starts with a byte-order mark', () => {
    // Regression: a BOM in front of the first import used to hide it, so a boundary test passed a file it should fail.
    expect(importStatements("﻿import { useState } from 'react'\nexport const x = 1")).toEqual([
      { module: 'react', typeOnly: false },
    ])
  })

  it('finds an import that is indented', () => {
    expect(importStatements("  import { a } from './a'")).toEqual([{ module: './a', typeOnly: false }])
  })
})
