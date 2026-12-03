/**
 * How fast is the animation engine, on its own? (Phase 2, Checkpoint 2)
 *
 *   npm run perf:engine
 *
 * This measures ONLY the engine (src/domain/interpolation.ts and frame.ts): working out values from keyframes. It does
 * not draw anything, so it is separate from `npm run perf:browser`, which measures rendering in a real browser. A
 * frame of playback costs the engine time measured here PLUS React and the browser's own work; the full playback
 * frame-rate targets are checked in Checkpoints 3 and 6.
 *
 * METHOD
 *   1. The real engine source is bundled to a temporary ES module with Vite's library build (Vite is already a
 *      dependency), so what is timed is the code the app runs, not a copy.
 *   2. Test projects are built here as plain data (no validation: the engine's contract is validated input).
 *   3. For each scenario, 2 000 evaluation times are prepared once: pseudo-random (a fixed seed, so every run asks the
 *      same questions) and spread from slightly before the start to slightly after the end of the animation, so the
 *      timer sees early, middle and late segments, held values before and after, and no single repeated branch.
 *   4. WARM-UP: 200 untimed evaluations let the JavaScript engine optimise the code, so we measure it at speed.
 *   5. MEASURE: 40 timed rounds. A round times a batch of evaluations with `performance.now()` and divides by the
 *      batch size. For one-track calls a batch is 20 000 evaluations (a single call is too fast to time); for a frame a
 *      batch is 40 frames.
 *   6. REPORT the MEDIAN round (the typical cost), the BEST round (the cost with the least interference) and the
 *      95th percentile (what a slow round looks like: garbage collection, other programs). A frame that is
 *      comfortably inside the budget at the 95th percentile is safe.
 *   7. A checksum of every result is printed, so the work cannot be optimised away and two runs can be compared.
 *
 * WHAT TO COMPARE WITH. A frame at 60 Hz is 16.7 ms. The engine's share should be a small part of that: the approved
 * target is `evaluateFrame` at or below 2 ms for the heaviest scenario. These are numbers from one machine; compare
 * runs on the same machine, not absolute figures between machines.
 *
 * LIMITS OF THE SCHEMA. A saved project holds at most 1 000 elements, 5 000 tracks and 20 000 keyframes
 * (`LIMITS.keyframes`). The "stress" scenario goes BEYOND that (100 000 keyframes) on purpose, to show the engine has
 * headroom; such a project cannot exist as a real file.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, platform, release, tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const EASINGS = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold']
const PROPERTIES = ['x', 'y', 'rotation', 'scale', 'opacity']
const DURATION = 5000

// ── Build the engine ──────────────────────────────────────────────────────────────────────

const workDirectory = mkdtempSync(join(tmpdir(), 'motion-engine-bench-'))
const entry = join(workDirectory, 'entry.ts')
const toImportPath = (file) => file.replaceAll('\\', '/')
writeFileSync(entry, `export * from '${toImportPath(join(ROOT, 'src/domain/frame.ts'))}'\nexport * from '${toImportPath(join(ROOT, 'src/domain/interpolation.ts'))}'\n`)
await build({
  root: ROOT,
  configFile: false,
  logLevel: 'silent',
  build: { lib: { entry, formats: ['es'], fileName: 'engine' }, outDir: join(workDirectory, 'dist'), emptyOutDir: true, minify: false },
})
const engine = await import(pathToFileURL(join(workDirectory, 'dist', 'engine.js')).href)
const { evaluateTrack, evaluateElement, evaluateFrame, tracksByElement } = engine

// ── Test data ─────────────────────────────────────────────────────────────────────────────

/** A small deterministic generator, so every run measures the same projects and asks the same times. */
function generator(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x100000000
  }
}

const RANGE = { x: [-2000, 2000], y: [-2000, 2000], rotation: [-720, 720], scale: [0.1, 4], opacity: [0, 1] }

function makeTrack(random, id, elementId, property, keyframeCount) {
  const [low, high] = RANGE[property]
  const keyframes = []
  for (let index = 0; index < keyframeCount; index++) {
    keyframes.push({
      id: `${id}-k${index}`,
      time: Math.round((index * DURATION) / Math.max(1, keyframeCount - 1)),
      value: low + (high - low) * random(),
      easing: EASINGS[(index + Math.floor(random() * 5)) % EASINGS.length],
    })
  }
  return { id, elementId, property, keyframes }
}

function makeElement(index) {
  return {
    id: `e${index}`, type: 'rectangle', name: `Rectangle ${index + 1}`, x: index % 900, y: index % 500, width: 120, height: 80,
    rotation: 0, opacity: 1, scale: 1,
    style: { backgroundColor: '#6366f1', color: '#ffffff', borderRadius: 8, fontSize: 16, fontWeight: 400 },
  }
}

/** A project of `elementCount` elements of which the first `animatedCount` have `properties` tracks of `keyframeCount` keyframes. */
function makeProject(elementCount, animatedCount, properties, keyframeCount, seed = 1) {
  const random = generator(seed)
  const elements = Array.from({ length: elementCount }, (_, index) => makeElement(index))
  const tracks = []
  for (let index = 0; index < animatedCount; index++) {
    for (const property of PROPERTIES.slice(0, properties)) tracks.push(makeTrack(random, `t${index}-${property}`, `e${index}`, property, keyframeCount))
  }
  return { elements, animation: { durationMs: DURATION, tracks } }
}

function makeTimes(count, seed = 7) {
  const random = generator(seed)
  return Float64Array.from({ length: count }, () => -100 + random() * (DURATION + 200))
}

// ── Measuring ─────────────────────────────────────────────────────────────────────────────

function percentile(sorted, fraction) {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))]
}

/** `run(times, count)` evaluates `count` times starting anywhere in `times` and returns a number that depends on the results. */
function measure(run, { batch, rounds = 40, warmup = 200 }) {
  const times = makeTimes(2000)
  let checksum = 0
  for (let index = 0; index < warmup; index++) checksum += run(times, 1, index)
  const perCall = []
  for (let round = 0; round < rounds; round++) {
    const start = performance.now()
    checksum += run(times, batch, round * 13)
    perCall.push((performance.now() - start) / batch)
  }
  perCall.sort((a, b) => a - b)
  return { median: percentile(perCall, 0.5), best: perCall[0], p95: percentile(perCall, 0.95), checksum }
}

const rows = []
function report(label, result, unit) {
  const scale = unit === 'ns' ? 1_000_000 : unit === 'us' ? 1000 : 1
  const format = (value) => (value * scale).toFixed(unit === 'ns' ? 0 : unit === 'us' ? 2 : 3)
  rows.push({ scenario: label, unit, median: format(result.median), best: format(result.best), p95: format(result.p95) })
}

let sink = 0

// 1. One track, by keyframe count: the cost of the binary search grows slowly.
for (const count of [2, 20, 1000]) {
  const track = makeTrack(generator(3), 't', 'e0', 'x', count)
  const result = measure((times, batch, from) => {
    let sum = 0
    for (let index = 0; index < batch; index++) sum += evaluateTrack(track, times[(from + index) % times.length])
    return sum
  }, { batch: 20_000 })
  sink += result.checksum
  report(`evaluateTrack, ${count} keyframes`, result, 'ns')
}

// 2. One element with all five properties animated (20 keyframes each).
{
  const project = makeProject(1, 1, 5, 20)
  const element = project.elements[0]
  const tracks = tracksByElement(project).get('e0')
  const result = measure((times, batch, from) => {
    let sum = 0
    for (let index = 0; index < batch; index++) sum += evaluateElement(element, tracks, times[(from + index) % times.length]).x
    return sum
  }, { batch: 20_000 })
  sink += result.checksum
  report('evaluateElement, 5 tracks x 20 keyframes', result, 'ns')
}

// 3. Whole frames.
const frameScenarios = [
  ['frame: 24 elements, all animated, 5 tracks x 4 keyframes (small document)', makeProject(24, 24, 5, 4)],
  ['frame: 100 elements, all animated, 5 tracks x 4 keyframes', makeProject(100, 100, 5, 4)],
  ['frame: 300 elements, all animated, 5 tracks x 4 keyframes (the CP3 playback scenario)', makeProject(300, 300, 5, 4)],
  ['frame: 1000 elements, 100 animated (5 x 4) and 900 not', makeProject(1000, 100, 5, 4)],
  ['frame: 1000 elements, none animated', makeProject(1000, 0, 5, 4)],
  ['frame: 1000 elements, all animated, 5 tracks x 4 keyframes (the legal maximum: 20 000 keyframes)', makeProject(1000, 1000, 5, 4)],
  ['frame: STRESS 1000 elements, 5 tracks x 20 keyframes = 100 000 keyframes (5x the legal maximum)', makeProject(1000, 1000, 5, 20)],
]
for (const [label, project] of frameScenarios) {
  const result = measure((times, batch, from) => {
    let sum = 0
    for (let index = 0; index < batch; index++) sum += evaluateFrame(project, times[(from + index) % times.length]).size
    return sum
  }, { batch: 40 })
  sink += result.checksum
  report(label, result, 'ms')
}

// 4. The index: building it (once per change to the tracks) and asking for it (every frame).
{
  const project = makeProject(1000, 1000, 5, 4)
  const cold = measure((times, batch) => {
    let sum = 0
    for (let index = 0; index < batch; index++) sum += tracksByElement({ animation: { tracks: [...project.animation.tracks] } }).size // a new array each time: a cache miss
    return sum
  }, { batch: 40, warmup: 50 })
  sink += cold.checksum
  report('tracksByElement: build the index (5000 tracks, cache miss)', cold, 'ms')
  tracksByElement(project)
  const warm = measure((times, batch) => {
    let sum = 0
    for (let index = 0; index < batch; index++) sum += tracksByElement(project).size // the same project: a cache hit
    return sum
  }, { batch: 20_000 })
  sink += warm.checksum
  report('tracksByElement: ask again (cache hit)', warm, 'ns')
}

// ── Output ────────────────────────────────────────────────────────────────────────────────

const width = Math.max(...rows.map((row) => row.scenario.length))
console.log(`Engine benchmark | Node ${process.version} | ${platform()} ${release()} | ${cpus()[0]?.model.trim()} | ${cpus().length} threads`)
console.log('Per call (track, element, index) in nanoseconds; per frame in milliseconds. Lower is better.\n')
console.log(`${'scenario'.padEnd(width)}  unit   median      best       p95`)
for (const row of rows) console.log(`${row.scenario.padEnd(width)}  ${row.unit.padEnd(4)} ${row.median.padStart(8)} ${row.best.padStart(9)} ${row.p95.padStart(9)}`)
console.log(`\nchecksum ${sink.toFixed(3)} (identical between runs on the same engine)`)

rmSync(workDirectory, { recursive: true, force: true })
