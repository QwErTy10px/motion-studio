/**
 * Do the engine tests actually catch bugs? (Phase 2, Checkpoint 2)
 *
 *   npm run mutation:engine        (run from PowerShell on Windows, like `npm test`: ROADMAP TD-6)
 *
 * A passing test suite only proves something if it WOULD fail when the code is wrong. This script checks that: it
 * makes one small deliberate mistake at a time in the engine source (a "mutant": for example the easing of the
 * wrong keyframe, a missing clamp, an element changed in place), runs the engine tests, and expects them to FAIL.
 * A mutant the tests do not notice is a "survivor", which means a guarantee is not really being tested (or, now
 * and then, that the "mistake" was not one: a mutant must change the behaviour, not just the spelling of the same maths).
 *
 * Safety: each mutant is written to the real source file, tested, and the ORIGINAL text is restored in a `finally`
 * block (and checked) before the next one, so the working tree is never left changed. A test run that does not finish
 * in 60 seconds (a mutant that loops forever) counts as caught. Run it only on a tree with no unsaved work in the
 * three engine files. It is not part of `verify:browser`, `npm test` or CI: it takes about a minute.
 *
 * Exit code 0 when every mutant is caught, 1 when any survives or the unmodified tests do not pass first.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const vitest = join(ROOT, 'node_modules', 'vitest', 'vitest.mjs')
const TESTS = ['src/domain/easing.test.ts', 'src/domain/interpolation.test.ts', 'src/domain/frame.test.ts', 'src/domain/animationOperations.test.ts']

const EASING = 'src/domain/easing.ts'
const INTERPOLATION = 'src/domain/interpolation.ts'
const FRAME = 'src/domain/frame.ts'

/** [guarantee being protected, file, exact text to find (once), text to put instead] */
const MUTANTS = [
  // ── easing maths ──
  ['easeIn is a cube', EASING, 'const x = clamp01(t)\n  return x * x * x\n}\n\nfunction easeOut', 'const x = clamp01(t)\n  return x * x\n}\n\nfunction easeOut'],
  ['easeOut is 1 - (1 - t)³', EASING, 'return 1 - remaining * remaining * remaining\n}', 'return 1 - remaining * remaining\n}'],
  ['easeInOut first half is 4t³', EASING, 'return 4 * x * x * x', 'return 2 * x * x * x'],
  ['easeInOut second half is 1 - (2 - 2t)³ / 2', EASING, '(remaining * remaining * remaining) / 2', '(remaining * remaining * remaining) / 3'],
  ['hold jumps only at t = 1', EASING, 'return clamp01(t) < 1 ? 0 : 1', 'return clamp01(t) < 0.5 ? 0 : 1'],
  ['out-of-range t is clamped above (no overshoot)', EASING, 'return t > 0 ? (t < 1 ? t : 1) : 0', 'return t > 0 ? t : 0'],
  ['out-of-range t is clamped below', EASING, 'return t > 0 ? (t < 1 ? t : 1) : 0', 'return t < 1 ? t : 1'],
  ['NaN input becomes 0, never NaN', EASING, 'return t > 0 ? (t < 1 ? t : 1) : 0', 'return t <= 0 ? 0 : t >= 1 ? 1 : t'],
  // ── track evaluation ──
  ["a segment uses the EARLIER keyframe's easing", INTERPOLATION, 'EASINGS[a.easing](progress)', 'EASINGS[b.easing](progress)'],
  ['an interpolated value never leaves the two keyframe values', INTERPOLATION, 'return value < low ? low : value > high ? high : value', 'return value'],
  ['before the first keyframe the first value is held', INTERPOLATION, 'if (index === -1) return keyframes[0]!.value', 'if (index === -1) return 0'],
  ['after the last keyframe the last value is held', INTERPOLATION, 'if (b === undefined) return a.value', 'if (b === undefined) return a.value + (a.value - (keyframes[index - 1]?.value ?? a.value))'],
  ['a keyframe time gives exactly the stored value', INTERPOLATION, 'if (timeMs === a.time) return a.value', 'if (timeMs === a.time) return b.value'],
  ['the segment search finds the LAST keyframe at or before the time', INTERPOLATION, 'if (keyframes[middle]!.time <= timeMs) low = middle', 'if (keyframes[middle]!.time <= timeMs) low = middle + 1'],
  ['the segment search treats a time before the first keyframe as before it', INTERPOLATION, 'if (!(timeMs >= keyframes[0]!.time)) return -1', 'if (timeMs < keyframes[0]!.time - 5) return -1'],
  ['rotation is not wrapped', INTERPOLATION, 'return value < low ? low : value > high ? high : value', 'return (value < low ? low : value > high ? high : value) % 360'],
  ['the evaluator does not sort or change a track', INTERPOLATION, 'const keyframes = track.keyframes\n  const index', 'const keyframes = track.keyframes\n  keyframes.sort((p, q) => p.time - q.time)\n  const index'],
  ['progress is the fraction of the segment length', INTERPOLATION, 'const progress = (timeMs - a.time) / (b.time - a.time)', 'const progress = (timeMs - a.time) / (b.time - a.time + 1)'],
  // ── elements and frames ──
  ['an element without tracks is returned as the same object', FRAME, 'if (tracks === undefined || tracks.length === 0) return element', 'if (tracks === undefined || tracks.length === 0) return { ...element }'],
  ['an animated element whose values equal the stored ones is returned as the same object', FRAME, 'return evaluated ?? element', 'return evaluated ?? { ...element }'],
  ['the source element is never changed in place', FRAME, 'evaluated ??= { ...element }', 'evaluated ??= element'],
  ['every track of an element is evaluated', FRAME, 'for (const track of tracks) {\n    const value', 'for (const track of tracks.slice(0, 1)) {\n    const value'],
  ['only a changed value makes a new element', FRAME, 'if (value !== element[track.property]) {', 'if (value === element[track.property]) {'],
  ['an element\'s other properties come from the element, not from a track', FRAME, 'evaluated[track.property] = value', 'evaluated.x = value'],
  ['the frame is in the project\'s element order', FRAME, 'for (const element of project.elements) {\n    frame.set', 'for (const element of [...project.elements].reverse()) {\n    frame.set'],
  ['the frame is keyed by element id', FRAME, 'frame.set(element.id,', 'frame.set(element.name,'],
  ['the index is cached for an unchanged animation', FRAME, 'if (cached) return cached', 'if (cached && false) return cached'],
  ['the index keeps every track of an element', FRAME, 'if (list) list.push(track)', 'if (list) list[0] = track'],
  ['the index is keyed by element id', FRAME, 'grouped.set(track.elementId, [track])', 'grouped.set(track.id, [track])'],
]

function runTests() {
  const result = spawnSync(process.execPath, [vitest, 'run', ...TESTS], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 })
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
  const failed = /Tests\s+(\d+) failed/.exec(output)
  const passed = /Tests\s+(?:\d+ failed \| )?(\d+) passed/.exec(output)
  return { status: result.status, timedOut: result.error?.code === 'ETIMEDOUT', failed: failed ? Number(failed[1]) : 0, passed: passed ? Number(passed[1]) : 0, output }
}

const baseline = runTests()
if (baseline.status !== 0) {
  console.error('The engine tests do not pass before any mutation, so there is nothing to compare with:')
  console.error(baseline.output.slice(-1500))
  process.exit(1)
}
console.log(`Baseline: ${baseline.passed} engine tests pass. Trying ${MUTANTS.length} deliberate bugs, one at a time.\n`)

let survivors = 0
for (const [guarantee, file, find, replace] of MUTANTS) {
  const path = join(ROOT, file)
  const original = readFileSync(path, 'utf8')
  const eol = original.includes('\r\n') ? '\r\n' : '\n'
  const normalised = original.replaceAll('\r\n', '\n')
  const occurrences = normalised.split(find).length - 1
  if (occurrences !== 1) {
    console.error(`MISCONFIGURED  ${guarantee}: the text to change appears ${occurrences} times in ${file}, not once`)
    survivors++
    continue
  }
  try {
    writeFileSync(path, normalised.replace(find, () => replace).replaceAll('\n', eol))
    const result = runTests()
    const caught = result.status !== 0
    const how = result.timedOut ? 'the tests did not finish (an infinite loop)' : `${result.failed} test${result.failed === 1 ? '' : 's'} failed`
    console.log(`${caught ? 'CAUGHT  ' : 'SURVIVED'}  ${guarantee}  [${file.split('/').pop()}]  ${caught ? `(${how})` : ''}`)
    if (!caught) survivors++
  } finally {
    writeFileSync(path, original)
  }
  // Checked after the try block (a throw inside `finally` would hide the real error).
  if (readFileSync(path, 'utf8') !== original) {
    console.error(`Could not restore ${file}. Restore it with git or from your editor before doing anything else.`)
    process.exit(2)
  }
}

console.log(`\n${MUTANTS.length - survivors} of ${MUTANTS.length} deliberate bugs were caught.${survivors ? ` ${survivors} SURVIVED or were misconfigured: see above.` : ''}`)
process.exit(survivors === 0 ? 0 : 1)
