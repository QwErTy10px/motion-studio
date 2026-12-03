/**
 * Evaluating elements and frames: which properties change, which objects are reused, what is cached, and that
 * nothing is ever modified. Expected values are worked out by hand (the project is small enough to do so) or follow
 * an analytic rule stated next to the test (for example "x = index + time" for a 1000-element project).
 */
import { describe, expect, it } from 'vitest'
import { unwrap } from '../testing/unwrap'
import { addKeyframe, setDuration } from './animationOperations'
import { createElement } from './elementFactory'
import { evaluateElement, evaluateElementAtTime, evaluateFrame, tracksByElement } from './frame'
import { parseProject } from './projectJson'
import { addElementToProject, createEmptyProject, updateElementInProject } from './projectOperations'
import type { AnimatableProperty, AnimationTrack, CanvasElement, EasingName, MotionProject } from './types'

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) deepFreeze(inner)
    Object.freeze(value)
  }
  return value
}

function keyframes(track: string, ...rows: [number, number, EasingName?][]) {
  return rows.map(([time, value, easing], index) => ({ id: `${track}-k${index}`, time, value, easing: easing ?? 'linear' }))
}

/**
 * Three elements, in this stacking order:
 *   a (rectangle, stored x 380): x 100 -> 300 -> 200 at 0, 1000, 2000 ms (easeOut, linear), and rotation 0 -> 720 over 1000 ms
 *   b (text, stored opacity 1):  opacity 0 -> 1 over 1000 ms (linear)
 *   c (circle):                  not animated at all
 */
function threeElements(): MotionProject {
  let project = createEmptyProject({ id: 'frame', name: 'Frame' })
  for (const [type, id] of [['rectangle', 'a'], ['text', 'b'], ['circle', 'c']] as const) project = unwrap(addElementToProject(project, createElement(project, type, id)))
  const tracks: AnimationTrack[] = [
    { id: 'ax', elementId: 'a', property: 'x', keyframes: keyframes('ax', [0, 100, 'easeOut'], [1000, 300], [2000, 200]) },
    { id: 'ar', elementId: 'a', property: 'rotation', keyframes: keyframes('ar', [0, 0], [1000, 720]) },
    { id: 'bo', elementId: 'b', property: 'opacity', keyframes: keyframes('bo', [0, 0], [1000, 1]) },
  ]
  return unwrap(parseProject({ ...project, animation: { durationMs: 5000, tracks } }))
}

const byId = (project: MotionProject, id: string) => project.elements.find((element) => element.id === id)!

describe('evaluateElement', () => {
  const project = threeElements()
  const a = byId(project, 'a')
  const tracksOfA = tracksByElement(project).get('a')

  it('returns an element with no tracks as the very same object (undefined, or an empty list)', () => {
    const c = byId(project, 'c')
    expect(evaluateElement(c, undefined, 500)).toBe(c)
    expect(evaluateElement(c, [], 500)).toBe(c)
    expect(evaluateElement(c, tracksByElement(project).get('c'), 500)).toBe(c)
  })

  it('replaces exactly the animated properties with their values at that time (hand calculated)', () => {
    const evaluated = evaluateElement(a, tracksOfA, 500)
    // x: easeOut(0.5) = 0.875, so 100 + 200 * 0.875 = 275.   rotation: 720 * 0.5 = 360 (a full turn, not wrapped to 0)
    expect(evaluated.x).toBeCloseTo(275, 10)
    expect(evaluated.rotation).toBeCloseTo(360, 10)
  })

  it('ignores the stored (base) value of an animated property, and keeps the others exactly', () => {
    expect(a.x).toBe(380) // the stored value is nothing like the track's
    const evaluated = evaluateElement(a, tracksOfA, 0)
    expect(evaluated.x).toBe(100)
    expect(evaluated.y).toBe(a.y)
    expect(evaluated.opacity).toBe(a.opacity)
    expect(evaluated.scale).toBe(a.scale)
    expect(evaluated.width).toBe(a.width)
    expect(evaluated.height).toBe(a.height)
  })

  it('keeps everything that is not animatable: id, type, name, size, text and the style object itself', () => {
    const text = evaluateElement(byId(project, 'b'), tracksByElement(project).get('b'), 250)
    const original = byId(project, 'b')
    expect(text).not.toBe(original)
    expect(text.id).toBe(original.id)
    expect(text.type).toBe(original.type)
    expect(text.name).toBe(original.name)
    expect(text.text).toBe(original.text)
    expect(text.style).toBe(original.style) // shared, not copied
    expect(Object.keys(text)).toEqual(Object.keys(original))
    expect(text.opacity).toBeCloseTo(0.25, 12)
  })

  it('returns the same object when the tracks give exactly the stored values', () => {
    const rest = { ...a, x: 100, rotation: 0 }
    expect(evaluateElement(rest, tracksOfA, 0)).toBe(rest) // at 0 ms both tracks are at 100 and 0, which is what is stored
    expect(evaluateElement(rest, tracksOfA, 500)).not.toBe(rest)
  })

  it('evaluates the properties independently of one another', () => {
    const at = (time: number) => evaluateElement(a, tracksOfA, time)
    expect(at(1000)).toMatchObject({ x: 300, rotation: 720 })
    expect(at(1500)).toMatchObject({ x: 250, rotation: 720 }) // rotation has ended and holds; x is still moving
    expect(at(2000)).toMatchObject({ x: 200, rotation: 720 })
    expect(at(-50)).toMatchObject({ x: 100, rotation: 0 }) // before everything: both hold their first values
  })

  it('handles all five properties at once, each on its own timeline', () => {
    let p = createEmptyProject({ id: 'five' })
    p = unwrap(addElementToProject(p, createElement(p, 'rectangle', 'r')))
    const tracks: AnimationTrack[] = (
      [
        ['x', [[0, -100], [1000, 100]]],
        ['y', [[500, 0], [1500, 1000]]],
        ['rotation', [[0, -720], [2000, 720]]],
        ['scale', [[0, 0.5], [1000, 1.5]]],
        ['opacity', [[1000, 1], [3000, 0]]],
      ] as [AnimatableProperty, [number, number][]][]
    ).map(([property, rows]) => ({ id: `t-${property}`, elementId: 'r', property, keyframes: keyframes(property, ...rows) }))
    p = unwrap(parseProject({ ...p, animation: { durationMs: 5000, tracks } }))
    const evaluated = evaluateElement(p.elements[0]!, tracksByElement(p).get('r'), 1000)
    // x: 100 (end of its track).  y: 500 ms -> 1500 ms, at 1000 it is half way: 500.  rotation: 1000 of 2000 ms: 0.
    // scale: end of its track, 1.5.  opacity: start of its track, 1.
    expect(evaluated).toMatchObject({ x: 100, y: 500, rotation: 0, scale: 1.5, opacity: 1 })
  })

  it('does not change the element or the tracks it is given (everything frozen would throw)', () => {
    const frozen = deepFreeze(threeElements())
    const before = JSON.stringify(frozen)
    const evaluated = evaluateElement(byId(frozen, 'a'), tracksByElement(frozen).get('a'), 750.5)
    expect(evaluated.x).toBeGreaterThan(100)
    expect(JSON.stringify(frozen)).toBe(before)
  })
})

describe('evaluateFrame', () => {
  const project = threeElements()

  it('has an entry for every element, in the project\'s element order', () => {
    const frame = evaluateFrame(project, 500)
    expect([...frame.keys()]).toEqual(['a', 'b', 'c'])
    expect([...frame.values()].map((element) => element.id)).toEqual(['a', 'b', 'c'])
    expect(frame.size).toBe(project.elements.length)
  })

  it('returns elements without tracks as their original objects, and animated ones as new objects', () => {
    const frame = evaluateFrame(project, 500)
    expect(frame.get('c')).toBe(byId(project, 'c'))
    expect(frame.get('a')).not.toBe(byId(project, 'a'))
    expect(frame.get('b')).not.toBe(byId(project, 'b'))
  })

  it('evaluates several animated elements at once, each from its own tracks (hand calculated)', () => {
    const frame = evaluateFrame(project, 500)
    expect(frame.get('a')).toMatchObject({ x: expect.closeTo(275, 10), rotation: expect.closeTo(360, 10) })
    expect(frame.get('b')!.opacity).toBeCloseTo(0.5, 12)
    expect(frame.get('c')!.x).toBe(byId(project, 'c').x)
  })

  it('at fractional times too: 16.667 ms is the first 60 fps frame', () => {
    const frame = evaluateFrame(project, 1000 / 60)
    expect(frame.get('b')!.opacity).toBeCloseTo(1 / 60, 12) // opacity rises 1 over 1000 ms
    expect(frame.get('a')!.rotation).toBeCloseTo(12, 10) // 720 over 1000 ms is 0.72 per ms
  })

  it('before the first and after the last keyframe, every track holds its end value', () => {
    expect(evaluateFrame(project, -100).get('a')).toMatchObject({ x: 100, rotation: 0 })
    expect(evaluateFrame(project, 99_999).get('a')).toMatchObject({ x: 200, rotation: 720 })
    expect(evaluateFrame(project, 99_999).get('b')!.opacity).toBe(1)
  })

  it('is the same as evaluating each element on its own', () => {
    const frame = evaluateFrame(project, 1234.5)
    for (const element of project.elements) expect(frame.get(element.id)).toEqual(evaluateElementAtTime(project, element.id, 1234.5))
  })

  it('a project with no tracks, or no elements, is handled', () => {
    const plain = createEmptyProject({ id: 'plain' })
    expect(evaluateFrame(plain, 100).size).toBe(0)
    const withElement = unwrap(addElementToProject(plain, createElement(plain, 'circle', 'only')))
    const frame = evaluateFrame(withElement, 100)
    expect(frame.get('only')).toBe(withElement.elements[0])
  })

  it('does not change the project or its animation (everything frozen would throw), and gives the same answer every time', () => {
    const frozen = deepFreeze(threeElements())
    const before = JSON.stringify(frozen)
    const first = evaluateFrame(frozen, 1111)
    const second = evaluateFrame(frozen, 1111)
    expect([...second.values()]).toEqual([...first.values()])
    expect(JSON.stringify(frozen)).toBe(before)
  })

  it('is deterministic whatever order the times are asked in', () => {
    const times = [0, 250, 500, 999.5, 1000, 1500, 2500, -20]
    const forward = times.map((time) => [...evaluateFrame(project, time).values()])
    const backward = [...times].reverse().map((time) => [...evaluateFrame(project, time).values()]).reverse()
    expect(backward).toEqual(forward)
  })

  it('does not change the stored base values of the project it reads', () => {
    const before = structuredClone(project)
    evaluateFrame(project, 700)
    expect(project).toEqual(before)
    expect(byId(project, 'a').x).toBe(380)
  })
})

describe('tracksByElement (the index and its cache)', () => {
  const project = threeElements()

  it('groups tracks by element, keeping the project\'s track order, and leaves unanimated elements out', () => {
    const index = tracksByElement(project)
    expect([...index.keys()]).toEqual(['a', 'b'])
    expect(index.get('a')!.map((track) => track.id)).toEqual(['ax', 'ar'])
    expect(index.get('b')!.map((track) => track.id)).toEqual(['bo'])
    expect(index.has('c')).toBe(false)
    expect(index.get('a')![0]).toBe(project.animation.tracks[0]) // the tracks themselves, not copies
  })

  it('returns the same index for the same animation, so it can be asked for every frame', () => {
    expect(tracksByElement(project)).toBe(tracksByElement(project))
    expect(tracksByElement({ animation: project.animation })).toBe(tracksByElement(project))
  })

  it('keeps the index when only an element\'s stored value or the duration changes, and rebuilds it when a track changes', () => {
    const index = tracksByElement(project)
    const edited = unwrap(updateElementInProject(project, 'a', { y: 5 }))
    expect(tracksByElement(edited)).toBe(index)
    const longer = unwrap(setDuration(project, 9000))
    expect(tracksByElement(longer)).toBe(index)
    const keyed = unwrap(addKeyframe(project, { elementId: 'c', property: 'scale', time: 0, value: 2 }))
    expect(tracksByElement(keyed)).not.toBe(index)
    expect(tracksByElement(keyed).has('c')).toBe(true)
  })

  it('builds a new index for a new project even if it looks the same (no stale answers)', () => {
    const copy = unwrap(parseProject(JSON.parse(JSON.stringify(project))))
    expect(tracksByElement(copy)).not.toBe(tracksByElement(project))
    expect([...tracksByElement(copy).keys()]).toEqual([...tracksByElement(project).keys()])
  })

  it('an empty animation has an empty index', () => {
    expect(tracksByElement(createEmptyProject()).size).toBe(0)
  })
})

describe('evaluateElementAtTime', () => {
  it('finds the element by id, and says so when there is none', () => {
    const project = threeElements()
    expect(evaluateElementAtTime(project, 'b', 500)!.opacity).toBeCloseTo(0.5, 12)
    expect(evaluateElementAtTime(project, 'c', 500)).toBe(byId(project, 'c'))
    expect(evaluateElementAtTime(project, 'ghost', 500)).toBeUndefined()
  })
})

describe('large projects', () => {
  /**
   * 1000 elements, each with an x track and a rotation track of 4 keyframes (so 8000 keyframes). Analytic rule: element i
   * has x = i + time (a linear ramp from i at 0 ms to i + 1000 at 1000 ms, then held), and rotation = 0.36 * time.
   */
  function big(): MotionProject {
    const base = createEmptyProject({ id: 'big' })
    const elements: CanvasElement[] = Array.from({ length: 1000 }, (_, i) => ({ ...createElement(base, 'rectangle', `e${i}`), name: `Rectangle ${i + 1}` }))
    const tracks: AnimationTrack[] = elements.flatMap((element, i) => [
      { id: `x${i}`, elementId: element.id, property: 'x' as const, keyframes: keyframes(`x${i}`, [0, i], [1000, i + 1000], [2000, i + 1000], [3000, i + 1000]) },
      { id: `r${i}`, elementId: element.id, property: 'rotation' as const, keyframes: keyframes(`r${i}`, [0, 0], [1000, 360], [2000, 720], [3000, 1080]) },
    ])
    return unwrap(parseProject({ ...base, elements, animation: { durationMs: 5000, tracks } }))
  }

  it('evaluates every one of 1000 animated elements correctly (x = i + time, rotation = 0.36 * time)', () => {
    const project = big()
    const frame = evaluateFrame(project, 250.5)
    const wrong: string[] = []
    project.elements.forEach((element, i) => {
      const evaluated = frame.get(element.id)!
      if (Math.abs(evaluated.x - (i + 250.5)) > 1e-9) wrong.push(`x of ${i}: ${evaluated.x}`)
      if (Math.abs(evaluated.rotation - 0.36 * 250.5) > 1e-9) wrong.push(`rotation of ${i}: ${evaluated.rotation}`)
    })
    expect(wrong).toEqual([])
    expect(frame.size).toBe(1000)
  })

  it('every value is finite at times across and far beyond the animation', () => {
    const project = big()
    for (const time of [-1e6, -1, 0, 0.001, 999.999, 1000, 1500.25, 2999, 3000, 3000.5, 1e6]) {
      for (const element of evaluateFrame(project, time).values()) {
        if (!Number.isFinite(element.x) || !Number.isFinite(element.rotation)) throw new Error(`not finite at ${time}: ${element.id}`)
      }
    }
  })

  it('with 1000 elements of which only every tenth is animated, the other 900 are the original objects', () => {
    const everything = big()
    const tracks = everything.animation.tracks.filter((track) => Number(track.elementId.slice(1)) % 10 === 0)
    const project = unwrap(parseProject({ ...everything, animation: { durationMs: 5000, tracks } }))
    const frame = evaluateFrame(project, 400)
    let same = 0
    let changed = 0
    for (const element of project.elements) {
      if (frame.get(element.id) === element) same++
      else changed++
    }
    expect(same).toBe(900)
    expect(changed).toBe(100)
  })

  it('stays correct at the legal maximum: 1000 elements, all five properties, 20 000 keyframes (x, y, rotation, scale, opacity)', () => {
    const base = createEmptyProject({ id: 'max' })
    const elements: CanvasElement[] = Array.from({ length: 1000 }, (_, i) => createElement(base, 'circle', `m${i}`))
    const properties: [AnimatableProperty, number, number][] = [['x', 0, 400], ['y', -400, 0], ['rotation', 0, 360], ['scale', 1, 2], ['opacity', 1, 0]]
    const tracks: AnimationTrack[] = elements.flatMap((element) =>
      properties.map(([property, from, to]) => ({
        id: `${element.id}-${property}`,
        elementId: element.id,
        property,
        // four keyframes: from -> to over the first 1000 ms, then back to `from` over the next 1000 ms, then held
        keyframes: keyframes(`${element.id}-${property}`, [0, from], [1000, to], [2000, from], [3000, from]),
      })),
    )
    const project = unwrap(parseProject({ ...base, elements, animation: { durationMs: 5000, tracks } }))
    expect(project.animation.tracks.reduce((total, track) => total + track.keyframes.length, 0)).toBe(20_000)
    const frame = evaluateFrame(project, 500)
    for (const element of frame.values()) {
      expect(element).toMatchObject({ x: 200, y: -200, rotation: 180, scale: 1.5, opacity: 0.5 })
    }
    const back = evaluateFrame(project, 1500).get('m500')!
    expect(back).toMatchObject({ x: 200, y: -200, rotation: 180, scale: 1.5, opacity: 0.5 }) // the way back passes the same middle
    expect(evaluateFrame(project, 4000).get('m999')).toMatchObject({ x: 0, y: -400, rotation: 0, scale: 1, opacity: 1 })
  })
})
