/**
 * Guards the lockfile against the problem in ROADMAP TD-15, early and on every machine.
 *
 * CI runs `npm ci` with npm 10 (the npm that ships with Node 22). `npm ci` refuses a lockfile in which a
 * package depends on something the lockfile has no entry for ("Missing: @emnapi/core from lock file").
 * npm 11 rewrites an existing lockfile WITHOUT some optional entries that npm 10 insists on, so a
 * dependency change made with npm 11 can look fine locally and fail only on GitHub.
 *
 * This test performs the check that matters, for every package: each dependency, optional dependency
 * and required peer dependency must resolve to an entry in the lockfile, the way Node would find it (the
 * package's own `node_modules`, then each parent's, then the root). It runs in `npm test`, so a bad
 * lockfile fails before it is pushed. The fix is to change dependencies with npm 10 (see AGENTS.md §3).
 */
import { describe, expect, it } from 'vitest'

interface LockPackage {
  dependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
}

const raw = import.meta.glob('../../package-lock.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

/** Where Node would look for `dependency` when loaded from the package at `from`, nearest first. */
export function candidatePaths(from: string, dependency: string): string[] {
  const paths: string[] = []
  let current = from
  while (current !== '') {
    paths.push(`${current}/node_modules/${dependency}`)
    const parent = current.lastIndexOf('/node_modules/')
    current = parent === -1 ? '' : current.slice(0, parent)
  }
  paths.push(`node_modules/${dependency}`)
  return paths
}

/** Every "package X needs Y but the lockfile has no Y" in a parsed lockfile. */
export function missingEntries(packages: Record<string, LockPackage>): string[] {
  const problems: string[] = []
  for (const [path, entry] of Object.entries(packages)) {
    // A peer dependency marked optional is allowed to be absent (for example vite's optional `sass`).
    const requiredPeers = Object.keys(entry.peerDependencies ?? {}).filter((name) => entry.peerDependenciesMeta?.[name]?.optional !== true)
    const needed = [...Object.keys(entry.dependencies ?? {}), ...Object.keys(entry.optionalDependencies ?? {}), ...requiredPeers]
    for (const dependency of needed) {
      if (!candidatePaths(path, dependency).some((candidate) => candidate in packages)) {
        problems.push(`${path === '' ? '(project)' : path} needs ${dependency}`)
      }
    }
  }
  return problems
}

describe('package-lock.json', () => {
  it('is found', () => {
    expect(Object.keys(raw)).toHaveLength(1)
  })

  it('has an entry for everything every package depends on (what npm 10 "npm ci" checks)', () => {
    const lock = JSON.parse(Object.values(raw)[0] ?? '{}') as { packages?: Record<string, LockPackage> }
    expect(lock.packages).toBeDefined()
    expect(missingEntries(lock.packages ?? {})).toEqual([])
  })
})

describe('missingEntries (the check itself)', () => {
  it('accepts hoisted, nested and root resolution', () => {
    expect(
      missingEntries({
        '': { dependencies: { a: '1' } },
        'node_modules/a': { dependencies: { b: '1' } },
        'node_modules/b': {},
        'node_modules/a/node_modules/c': {},
        'node_modules/a/node_modules/c/node_modules/d': {},
        'node_modules/e': { dependencies: { c: '1' } },
      }),
    ).toEqual(['node_modules/e needs c'])
  })

  it('reports a missing required peer, the case that broke CI', () => {
    const problems = missingEntries({
      'node_modules/@napi-rs/wasm-runtime': { peerDependencies: { '@emnapi/core': '1', '@emnapi/runtime': '1' } },
      'node_modules/@emnapi/core': {},
    })
    expect(problems).toEqual(['node_modules/@napi-rs/wasm-runtime needs @emnapi/runtime'])
  })

  it('ignores a peer dependency that is marked optional', () => {
    expect(
      missingEntries({
        'node_modules/vite': { peerDependencies: { sass: '1' }, peerDependenciesMeta: { sass: { optional: true } } },
      }),
    ).toEqual([])
  })

  it('lets a package find a dependency nested under a parent', () => {
    expect(
      missingEntries({
        'node_modules/x': {},
        'node_modules/x/node_modules/y': { dependencies: { z: '1' } },
        'node_modules/x/node_modules/z': {},
      }),
    ).toEqual([])
  })
})
