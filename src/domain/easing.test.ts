/**
 * The easing functions. Expected values are worked out by hand from the formulas (for example easeOut(0.5) is
 * 1 - (1 - 0.5)³ = 1 - 0.125 = 0.875), never by calling the function under test, and the shape guarantees (ends,
 * order, range, symmetry) are checked as properties over thousands of inputs.
 */
import { describe, expect, it } from 'vitest'
import { EASINGS } from './easing'
import { EASING_NAMES, type EasingName } from './types'

const CONTINUOUS: EasingName[] = ['linear', 'easeIn', 'easeOut', 'easeInOut']

/** t, then the hand-calculated results for each easing. (Every number below was worked out on paper.) */
const TABLE: [number, Record<EasingName, number>][] = [
  [0, { linear: 0, easeIn: 0, easeOut: 0, easeInOut: 0, hold: 0 }],
  // 0.1: 0.1³ = 0.001; 1 - 0.9³ = 1 - 0.729 = 0.271; 4 * 0.1³ = 0.004
  [0.1, { linear: 0.1, easeIn: 0.001, easeOut: 0.271, easeInOut: 0.004, hold: 0 }],
  // 0.25: 0.25³ = 0.015625; 1 - 0.75³ = 1 - 0.421875 = 0.578125; 4 * 0.25³ = 0.0625
  [0.25, { linear: 0.25, easeIn: 0.015625, easeOut: 0.578125, easeInOut: 0.0625, hold: 0 }],
  // 0.5: 0.5³ = 0.125; 1 - 0.5³ = 0.875; the middle of easeInOut is exactly half
  [0.5, { linear: 0.5, easeIn: 0.125, easeOut: 0.875, easeInOut: 0.5, hold: 0 }],
  // 0.75: 0.75³ = 0.421875; 1 - 0.25³ = 0.984375; 1 - (2 - 1.5)³ / 2 = 1 - 0.125 / 2 = 0.9375
  [0.75, { linear: 0.75, easeIn: 0.421875, easeOut: 0.984375, easeInOut: 0.9375, hold: 0 }],
  // 0.9: 0.9³ = 0.729; 1 - 0.1³ = 0.999; 1 - (2 - 1.8)³ / 2 = 1 - 0.008 / 2 = 0.996
  [0.9, { linear: 0.9, easeIn: 0.729, easeOut: 0.999, easeInOut: 0.996, hold: 0 }],
  [1, { linear: 1, easeIn: 1, easeOut: 1, easeInOut: 1, hold: 1 }],
]

describe('the easing table', () => {
  it('has exactly one function for each easing name the schema allows', () => {
    expect(Object.keys(EASINGS).sort()).toEqual([...EASING_NAMES].sort())
    for (const name of EASING_NAMES) expect(typeof EASINGS[name]).toBe('function')
  })
})

describe.each(EASING_NAMES)('%s', (name) => {
  const ease = EASINGS[name]

  it.each(TABLE)('at t = %s gives the hand-calculated value', (t, expected) => {
    expect(ease(t)).toBeCloseTo(expected[name], 12)
  })

  it('is exactly 0 at the start and exactly 1 at the end (no rounding error)', () => {
    expect(ease(0)).toBe(0)
    expect(ease(1)).toBe(1)
  })

  it('never goes down as t goes up (checked over 10 001 steps)', () => {
    let previous = ease(0)
    const wrong: number[] = []
    for (let step = 1; step <= 10_000; step++) {
      const value = ease(step / 10_000)
      if (value < previous) wrong.push(step / 10_000)
      previous = value
    }
    expect(wrong).toEqual([])
  })

  it('never leaves the range 0 to 1, so it cannot overshoot (checked over 10 001 steps)', () => {
    const outside: number[] = []
    for (let step = 0; step <= 10_000; step++) {
      const value = ease(step / 10_000)
      if (!(value >= 0 && value <= 1)) outside.push(step / 10_000)
    }
    expect(outside).toEqual([])
  })

  it('treats out-of-range input as the nearest end, so a rounding error cannot make a wild value', () => {
    for (const t of [-1, -0.0001, -1e9, -Number.MAX_VALUE, Number.NEGATIVE_INFINITY, -0]) expect(ease(t), String(t)).toBe(0)
    for (const t of [1.0001, 2, 1e9, Number.MAX_VALUE, Number.POSITIVE_INFINITY]) expect(ease(t), String(t)).toBe(1)
  })

  it('treats NaN as the start (0), and never returns NaN or Infinity for any number at all', () => {
    expect(ease(Number.NaN)).toBe(0)
    const inputs = [Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, Number.MAX_VALUE, -Number.MAX_VALUE, Number.MIN_VALUE, -Number.MIN_VALUE, Number.EPSILON, 1 - Number.EPSILON, 1 + Number.EPSILON, 0.5, -0]
    for (const t of inputs) expect(Number.isFinite(ease(t)), String(t)).toBe(true)
  })

  it('is pure: the same input always gives the same output, whatever was asked before', () => {
    const first = [0.2, 0.9, 0.2, 0.55].map(ease)
    const second = [0.55, 0.2, 0.9, 0.2].map(ease).reverse()
    expect(first).toEqual([first[0], first[1], first[0], first[3]])
    expect(second).toEqual(first)
  })
})

describe('the shapes', () => {
  it('linear is the identity', () => {
    for (let step = 0; step <= 100; step++) expect(EASINGS.linear(step / 100)).toBe(step / 100)
  })

  it('easeIn starts slower than linear and easeOut starts faster (and the reverse at the end)', () => {
    for (const t of [0.05, 0.2, 0.5, 0.8, 0.95]) {
      expect(EASINGS.easeIn(t), `easeIn ${t}`).toBeLessThan(t)
      expect(EASINGS.easeOut(t), `easeOut ${t}`).toBeGreaterThan(t)
    }
  })

  it('easeInOut is below linear in the first half and above it in the second, and is exactly 0.5 in the middle', () => {
    for (const t of [0.05, 0.2, 0.45]) expect(EASINGS.easeInOut(t), String(t)).toBeLessThan(t)
    for (const t of [0.55, 0.8, 0.95]) expect(EASINGS.easeInOut(t), String(t)).toBeGreaterThan(t)
    expect(EASINGS.easeInOut(0.5)).toBe(0.5)
  })

  it('easeOut is easeIn turned around: easeOut(t) = 1 - easeIn(1 - t)', () => {
    for (let step = 0; step <= 200; step++) {
      const t = step / 200
      expect(EASINGS.easeOut(t)).toBeCloseTo(1 - EASINGS.easeIn(1 - t), 12)
    }
  })

  it('easeInOut is symmetric about the middle: easeInOut(t) + easeInOut(1 - t) = 1', () => {
    for (let step = 0; step <= 200; step++) {
      const t = step / 200
      expect(EASINGS.easeInOut(t) + EASINGS.easeInOut(1 - t)).toBeCloseTo(1, 12)
    }
  })

  it('easeInOut has no jump where its two halves join (just below and just above the middle agree)', () => {
    expect(EASINGS.easeInOut(0.5 - 1e-9)).toBeCloseTo(0.5, 6)
    expect(EASINGS.easeInOut(0.5 + 1e-9)).toBeCloseTo(0.5, 6)
  })

  it('every continuous easing moves strictly between the ends (it is not a step in disguise)', () => {
    for (const name of CONTINUOUS) {
      const value = EASINGS[name](0.5)
      expect(value, name).toBeGreaterThan(0)
      expect(value, name).toBeLessThan(1)
    }
  })

  it('hold stays at 0 for every t below 1, however close, and is 1 only at 1', () => {
    for (const t of [0, 0.001, 0.5, 0.999, 0.9999999, 1 - Number.EPSILON, 1 - Number.EPSILON / 2]) expect(EASINGS.hold(t), String(t)).toBe(0)
    expect(EASINGS.hold(1)).toBe(1)
  })
})
