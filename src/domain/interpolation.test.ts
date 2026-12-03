/**
 * Evaluating a track at a time. Expected values come from arithmetic done by hand on the formulas in
 * interpolation.ts and easing.ts (each such calculation is written next to its test), from analytic shapes (a
 * ramp, a parabola) whose answer is known without running anything, and from invariants (exact at keyframes,
 * never outside the two keyframe values). The tests never re-implement the evaluator to get an expected value.
 */
import { describe, expect, it } from 'vitest'
import { EASINGS } from './easing'
import { evaluateTrack, findSegmentStart } from './interpolation'
import { ANIMATABLE_PROPERTIES, EASING_NAMES, type AnimatableProperty, type AnimationTrack, type EasingName } from './types'

/** A track from `[time, value, easing]` triples. Ids are not used by the evaluator. */
function track(keyframes: [number, number, EasingName?][], property: AnimatableProperty = 'x'): AnimationTrack {
  return { id: 't', elementId: 'e', property, keyframes: keyframes.map(([time, value, easing], index) => ({ id: `k${index}`, time, value, easing: easing ?? 'linear' })) }
}

/** The worked example from the header of interpolation.ts. */
const WORKED = track([
  [0, 100, 'easeOut'],
  [1000, 300, 'linear'],
  [2000, 200, 'linear'],
])

describe('the worked example (hand calculated)', () => {
  it.each([
    // easeOut segment 0 -> 1000, values 100 -> 300: value = 100 + 200 * easeOut(progress)
    [250, 215.625], //  progress 0.25, easeOut = 0.578125   -> 100 + 200 * 0.578125
    [500, 275], //      progress 0.5,  easeOut = 0.875      -> 100 + 200 * 0.875
    [750, 296.875], //  progress 0.75, easeOut = 0.984375   -> 100 + 200 * 0.984375
    [900, 299.8], //    progress 0.9,  easeOut = 0.999      -> 100 + 200 * 0.999
    // linear segment 1000 -> 2000, values 300 -> 200
    [1250, 275], //     progress 0.25 -> 300 - 100 * 0.25
    [1500, 250],
    [1750, 225],
  ])('at %s ms the value is %s', (time, expected) => {
    expect(evaluateTrack(WORKED, time)).toBeCloseTo(expected, 10)
  })

  it('is exactly the stored value at each keyframe time', () => {
    expect(evaluateTrack(WORKED, 0)).toBe(100)
    expect(evaluateTrack(WORKED, 1000)).toBe(300)
    expect(evaluateTrack(WORKED, 2000)).toBe(200)
  })

  it('holds the first value before the start and the last value after the end', () => {
    expect(evaluateTrack(WORKED, -1)).toBe(100)
    expect(evaluateTrack(WORKED, -1e9)).toBe(100)
    expect(evaluateTrack(WORKED, 2001)).toBe(200)
    expect(evaluateTrack(WORKED, 1e9)).toBe(200)
  })
})

describe('before the first and after the last keyframe', () => {
  const t = track([
    [500, -40],
    [1500, 60],
  ])
  it('holds the first value for every earlier time, including 0, negative times and -Infinity', () => {
    for (const time of [499.999, 250, 0, -0, -1, -1e12, Number.NEGATIVE_INFINITY]) expect(evaluateTrack(t, time), String(time)).toBe(-40)
  })
  it('holds the last value for every later time, including huge times and +Infinity', () => {
    for (const time of [1500.001, 1e6, 1e15, Number.MAX_VALUE, Number.POSITIVE_INFINITY]) expect(evaluateTrack(t, time), String(time)).toBe(60)
  })
  it('does not extrapolate: the slope of the nearest segment is not continued', () => {
    expect(evaluateTrack(t, 0)).toBe(-40) // a straight-line continuation would give -90
    expect(evaluateTrack(t, 2500)).toBe(60) // and would give 160
  })
  it('treats NaN as "before the first keyframe" and returns a real number', () => {
    expect(evaluateTrack(t, Number.NaN)).toBe(-40)
  })
})

describe('a track with a single keyframe', () => {
  it.each([-1e9, -1, 0, 499, 500, 501, 1e9, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, Number.NaN])('has its one value at %s ms', (time) => {
    expect(evaluateTrack(track([[500, 42, 'easeInOut']]), time)).toBe(42)
  })
  it('works for a keyframe at time 0 and one at the very end of the longest animation', () => {
    expect(evaluateTrack(track([[0, 7]]), 0)).toBe(7)
    expect(evaluateTrack(track([[600_000, 7]]), 599_999)).toBe(7)
  })
})

describe('each easing shapes the segment that STARTS at its keyframe (values 0 -> 100 over 1000 ms)', () => {
  // progress 0.5: linear 0.5, easeIn 0.125, easeOut 0.875, easeInOut 0.5, hold 0, times 100  (hand calculated)
  it.each<[EasingName, number, number, number]>([
    ['linear', 250, 25, 0.25],
    ['linear', 500, 50, 0.5],
    ['easeIn', 500, 12.5, 0.125], //    0.5³ = 0.125
    ['easeIn', 250, 1.5625, 0.015625], // 0.25³ = 0.015625
    ['easeOut', 500, 87.5, 0.875], //   1 - 0.5³
    ['easeOut', 250, 57.8125, 0.578125], // 1 - 0.75³
    ['easeInOut', 250, 6.25, 0.0625], //  4 * 0.25³
    ['easeInOut', 500, 50, 0.5],
    ['easeInOut', 750, 93.75, 0.9375], // 1 - (2 - 1.5)³ / 2
    ['hold', 250, 0, 0],
    ['hold', 500, 0, 0],
    ['hold', 999, 0, 0],
  ])('%s at %s ms is %s (eased progress %s)', (easing, time, expected) => {
    expect(evaluateTrack(track([[0, 0, easing], [1000, 100]]), time)).toBeCloseTo(expected, 10)
  })

  it('mirrors for a falling value: 100 -> 0', () => {
    // value = 100 - 100 * eased
    expect(evaluateTrack(track([[0, 100, 'easeIn'], [1000, 0]]), 500)).toBeCloseTo(87.5, 10)
    expect(evaluateTrack(track([[0, 100, 'easeOut'], [1000, 0]]), 500)).toBeCloseTo(12.5, 10)
  })

  it('uses the EARLIER keyframe\'s easing for each segment, and ignores the LAST keyframe\'s easing', () => {
    const t = track([
      [0, 0, 'easeIn'], //     segment 0 -> 1000 is shaped by easeIn
      [1000, 100, 'easeOut'], // segment 1000 -> 2000 is shaped by easeOut
      [2000, 0, 'hold'], //    the last keyframe's easing has no next keyframe: it is stored but unused
    ])
    expect(evaluateTrack(t, 500)).toBeCloseTo(12.5, 10) //  easeIn(0.5) = 0.125 of the way from 0 to 100
    expect(evaluateTrack(t, 1500)).toBeCloseTo(100 - 87.5, 10) // easeOut(0.5) = 0.875 of the way from 100 to 0
    for (const easing of EASING_NAMES) {
      const same = track([[0, 0, 'easeIn'], [1000, 100, 'easeOut'], [2000, 0, easing]])
      for (const time of [0, 250, 500, 1000, 1500, 1999, 2000, 3000]) expect(evaluateTrack(same, time), `${easing} at ${time}`).toBe(evaluateTrack(t, time))
    }
  })
})

describe('hold easing', () => {
  const t = track([
    [0, 10, 'hold'],
    [1000, 20, 'hold'],
    [2000, 5, 'linear'],
    [3000, 15],
  ])
  it('keeps the earlier value for the whole segment, however close to the next keyframe', () => {
    for (const time of [0, 1, 500, 999, 999.5, 999.999999, 999.9999999999999]) expect(evaluateTrack(t, time), String(time)).toBe(10)
    for (const time of [1000, 1000.0000000001, 1500, 1999.9999999999998]) expect(evaluateTrack(t, time), String(time)).toBe(20)
  })
  it('jumps exactly AT the next keyframe, not before', () => {
    expect(evaluateTrack(t, 999.9999999999999)).toBe(10) // the largest number below 1000
    expect(evaluateTrack(t, 1000)).toBe(20)
    expect(evaluateTrack(t, 1999.9999999999998)).toBe(20)
    expect(evaluateTrack(t, 2000)).toBe(5)
  })
  it('does not jump early at the very edge of a segment, for any segment length, down to the closest number below the next keyframe', () => {
    for (const span of [1, 2, 3, 7, 10, 1000, 4096, 599_999, 600_000]) {
      const t = track([[0, 1, 'hold'], [span, 9]])
      // The closest numbers below `span`: step down by one unit in the last place, a few times.
      const unit = span * Number.EPSILON
      for (const steps of [1, 2, 3, 5, 17]) {
        const time = span - unit * steps
        expect(time, `span ${span}`).toBeLessThan(span)
        expect(evaluateTrack(t, time), `span ${span}, ${steps} steps below`).toBe(1)
      }
      expect(evaluateTrack(t, span)).toBe(9)
    }
  })
  it('a hold segment followed by a continuous one starts the next segment from its own keyframe value', () => {
    expect(evaluateTrack(t, 2500)).toBe(10) // linear 5 -> 15 at the middle
  })
})

describe('fractional times (stored times are whole milliseconds, asked-for times need not be)', () => {
  it('interpolates at 16.667 ms steps, the way 60 fps playback asks', () => {
    const ramp = track([[0, 0], [1000, 100]])
    for (let frame = 0; frame <= 60; frame++) {
      const time = (frame * 1000) / 60
      expect(evaluateTrack(ramp, time), `frame ${frame}`).toBeCloseTo(time / 10, 9) // 100 over 1000 ms is 0.1 per ms
    }
  })
  it('works inside a one-millisecond segment', () => {
    const t = track([[10, 0], [11, 8]])
    expect(evaluateTrack(t, 10.25)).toBeCloseTo(2, 12)
    expect(evaluateTrack(t, 10.5)).toBeCloseTo(4, 12)
    expect(evaluateTrack(t, 10.999)).toBeCloseTo(7.992, 9)
  })
  it('a fractional time before, between and after keyframes behaves like a whole one', () => {
    expect(evaluateTrack(WORKED, -0.5)).toBe(100)
    expect(evaluateTrack(WORKED, 0.5)).toBeGreaterThan(100)
    expect(evaluateTrack(WORKED, 1000.5)).toBeCloseTo(300 - 0.05, 10) // 100 over 1000 ms: 0.1 per ms
    expect(evaluateTrack(WORKED, 2000.5)).toBe(200)
  })
  it('is exact on a keyframe even when the time is the same number written differently', () => {
    expect(evaluateTrack(WORKED, 1000.0)).toBe(300)
    expect(evaluateTrack(WORKED, 10_000 / 10)).toBe(300)
    expect(evaluateTrack(WORKED, 0.1 * 10_000)).toBe(300) // 1000 exactly
  })
})

describe('negative values and rotation beyond one turn (rotation is never wrapped)', () => {
  it('interpolates between negative positions', () => {
    const t = track([[0, -500], [1000, -100]])
    expect(evaluateTrack(t, 500)).toBeCloseTo(-300, 12)
    expect(evaluateTrack(t, 250)).toBeCloseTo(-400, 12)
  })
  it('crosses zero correctly', () => {
    const t = track([[0, -100], [1000, 100]])
    expect(evaluateTrack(t, 500)).toBeCloseTo(0, 12)
    expect(evaluateTrack(t, 750)).toBeCloseTo(50, 12)
  })
  it('0 to 720 degrees is two full turns, not 0: the value passes 360 and keeps going', () => {
    const t = track([[0, 0], [1000, 720]], 'rotation')
    expect(evaluateTrack(t, 250)).toBeCloseTo(180, 10)
    expect(evaluateTrack(t, 500)).toBeCloseTo(360, 10)
    expect(evaluateTrack(t, 750)).toBeCloseTo(540, 10) // not 180: it is not wrapped
    expect(evaluateTrack(t, 1000)).toBe(720)
  })
  it('the same for the largest legal rotations, both ways (-3600 to 3600 is ten turns each way)', () => {
    const t = track([[0, -3600], [1000, 3600]], 'rotation')
    expect(evaluateTrack(t, 250)).toBeCloseTo(-1800, 9)
    expect(evaluateTrack(t, 500)).toBeCloseTo(0, 9)
    expect(evaluateTrack(t, 750)).toBeCloseTo(1800, 9)
  })
  it('a negative spin is a negative spin: 0 to -450', () => {
    expect(evaluateTrack(track([[0, 0], [1000, -450]], 'rotation'), 500)).toBeCloseTo(-225, 10)
  })
  it('rotation reversing direction through several keyframes', () => {
    const t = track([[0, 0], [1000, 720], [2000, -360]], 'rotation')
    expect(evaluateTrack(t, 500)).toBeCloseTo(360, 10)
    expect(evaluateTrack(t, 1500)).toBeCloseTo(180, 10) // halfway from 720 down to -360
  })
})

describe('every property, at the smallest and largest legal values', () => {
  const RANGES: Record<AnimatableProperty, [number, number]> = {
    x: [-10_000, 10_000],
    y: [-10_000, 10_000],
    rotation: [-3_600, 3_600],
    scale: [0.01, 100],
    opacity: [0, 1],
  }
  it('covers all five animatable properties', () => {
    expect(Object.keys(RANGES).sort()).toEqual([...ANIMATABLE_PROPERTIES].sort())
  })
  it.each(ANIMATABLE_PROPERTIES)('%s: exact at both ends, and the middle is the average, over the whole legal range', (property) => {
    const [min, max] = RANGES[property]
    const t = track([[0, min], [1000, max]], property)
    expect(evaluateTrack(t, 0)).toBe(min)
    expect(evaluateTrack(t, 1000)).toBe(max)
    expect(evaluateTrack(t, 500)).toBeCloseTo((min + max) / 2, 9)
    const reversed = track([[0, max], [1000, min]], property)
    expect(evaluateTrack(reversed, 500)).toBeCloseTo((min + max) / 2, 9)
  })
  it.each(ANIMATABLE_PROPERTIES)('%s: no value between the keyframes leaves the legal range, for every easing', (property) => {
    const [min, max] = RANGES[property]
    const outside: string[] = []
    for (const easing of EASING_NAMES) {
      for (const [from, to] of [[min, max], [max, min]] as const) {
        const t = track([[0, from, easing], [777, to]], property)
        for (let time = 0; time <= 777; time += 0.37) {
          const value = evaluateTrack(t, time)
          if (!(value >= min && value <= max)) outside.push(`${easing} ${from}->${to} at ${time}: ${value}`)
        }
      }
    }
    expect(outside).toEqual([])
  })
})

describe('numerical stability', () => {
  /** A small deterministic generator, so a failure can be reproduced. */
  function generator(seed: number) {
    let state = seed
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      return state / 0x100000000
    }
  }

  it('equal keyframe values give exactly that value at every time and for every easing (no rounding drift)', () => {
    for (const value of [0.1 + 0.2, 1 / 3, 0.7, -123.456789, 99.99999999999999, 1e-300, 0]) {
      for (const easing of EASING_NAMES) {
        const t = track([[0, value, easing], [777, value], [1000, value, easing], [4000, value]])
        const wrong: number[] = []
        for (let time = -10; time <= 4010; time += 3.7) if (evaluateTrack(t, time) !== value) wrong.push(time)
        expect(wrong, `${value} ${easing}`).toEqual([])
      }
    }
  })

  it('stays finite and between the two keyframe values for 200 000 random tracks, times and easings', () => {
    const random = generator(12345)
    const problems: string[] = []
    for (let run = 0; run < 200_000; run++) {
      const a = (random() - 0.5) * 20_000
      const b = random() < 0.1 ? a : (random() - 0.5) * 20_000
      const start = Math.floor(random() * 1000)
      const span = 1 + Math.floor(random() * 600_000)
      const easing = EASING_NAMES[Math.floor(random() * EASING_NAMES.length)]!
      const t = track([[start, a, easing], [start + span, b]])
      const time = start + random() * span
      const value = evaluateTrack(t, time)
      const low = Math.min(a, b)
      const high = Math.max(a, b)
      if (!Number.isFinite(value) || value < low || value > high) problems.push(`${easing} ${a}->${b} over ${span} at ${time}: ${value}`)
      if (problems.length > 5) break
    }
    expect(problems).toEqual([])
  })

  it('a time a hair before the next keyframe gives a value at or just short of it, never past it', () => {
    for (const easing of EASING_NAMES) {
      for (const [a, b] of [[0, 100], [100, 0], [-3600, 3600], [0.01, 100]] as const) {
        const t = track([[0, a, easing], [1000, b]])
        for (const time of [999, 999.9, 999.999999, 999.9999999999999]) {
          const value = evaluateTrack(t, time)
          const low = Math.min(a, b)
          const high = Math.max(a, b)
          expect(value >= low && value <= high, `${easing} ${a}->${b} at ${time}: ${value}`).toBe(true)
        }
      }
    }
  })

  it('a segment of one millisecond with a huge change, and a segment of ten minutes with a tiny one', () => {
    expect(evaluateTrack(track([[0, -10_000], [1, 10_000]]), 0.5)).toBeCloseTo(0, 9)
    const tiny = track([[0, 0], [600_000, 1e-300]])
    const value = evaluateTrack(tiny, 300_000)
    expect(value).toBeGreaterThan(0)
    expect(value).toBeLessThanOrEqual(1e-300)
    expect(Number.isFinite(value)).toBe(true)
    expect(evaluateTrack(track([[0, 0], [600_000, 1]]), 599_999.9999999999)).toBeLessThanOrEqual(1)
  })

  it('adjacent keyframes one millisecond apart at the far end of the longest animation', () => {
    const t = track([[599_998, 0.25], [599_999, 0.5], [600_000, 0.75]], 'opacity')
    expect(evaluateTrack(t, 599_998.5)).toBeCloseTo(0.375, 12)
    expect(evaluateTrack(t, 599_999.5)).toBeCloseTo(0.625, 12)
  })
})

describe('many keyframes (binary search)', () => {
  it('a 1000-keyframe ramp (value = 0.5 * time) is evaluated exactly right everywhere', () => {
    const ramp = track(Array.from({ length: 1000 }, (_, k) => [k * 10, k * 5] as [number, number]))
    const wrong: string[] = []
    for (let time = 0; time <= 9990; time += 7.3) {
      const value = evaluateTrack(ramp, time)
      if (Math.abs(value - time * 0.5) > 1e-9) wrong.push(`${time}: ${value}`)
    }
    expect(wrong).toEqual([])
    for (let k = 0; k < 1000; k++) expect(evaluateTrack(ramp, k * 10), `keyframe ${k}`).toBe(k * 5)
  })

  it('finds the right segment for every track length from 1 to 40 (the binary search edges): value = index squared', () => {
    for (let length = 1; length <= 40; length++) {
      const parabola = track(Array.from({ length }, (_, k) => [k * 100, k * k] as [number, number]))
      for (let k = 0; k < length; k++) {
        expect(evaluateTrack(parabola, k * 100), `length ${length}, keyframe ${k}`).toBe(k * k)
        if (k < length - 1) {
          // linear between k*k and (k+1)²: the middle is their average, worked out by hand as k² + k + 0.5
          expect(evaluateTrack(parabola, k * 100 + 50), `length ${length}, middle of ${k}`).toBeCloseTo(k * k + k + 0.5, 10)
        }
      }
    }
  })

  it('with easeIn everywhere, the middle of segment i is i*5 + 5 * 0.125 (hand calculated: 0.5³ = 0.125)', () => {
    const t = track(Array.from({ length: 1000 }, (_, k) => [k * 10, k * 5, 'easeIn'] as [number, number, EasingName]))
    for (const i of [0, 1, 2, 499, 500, 997, 998]) expect(evaluateTrack(t, i * 10 + 5), `segment ${i}`).toBeCloseTo(i * 5 + 0.625, 10)
  })

  it('the largest legal track (1000 keyframes) over the longest animation', () => {
    const t = track(Array.from({ length: 1000 }, (_, k) => [k * 600, k % 2 === 0 ? 0 : 1] as [number, number]), 'opacity')
    expect(evaluateTrack(t, 300)).toBeCloseTo(0.5, 12)
    expect(evaluateTrack(t, 599_400)).toBe(1) // keyframe 999 sits at 599 400
    expect(evaluateTrack(t, 700_000)).toBe(1)
  })
})

describe('findSegmentStart', () => {
  const keyframes = track([[100, 0], [200, 0], [300, 0], [400, 0]]).keyframes
  it.each([
    [-1, -1],
    [99.9, -1],
    [100, 0],
    [150, 0],
    [200, 1],
    [399.99, 2],
    [400, 3],
    [5000, 3],
    [Number.POSITIVE_INFINITY, 3],
    [Number.NEGATIVE_INFINITY, -1],
    [Number.NaN, -1],
  ])('time %s is in the segment starting at index %s', (time, expected) => {
    expect(findSegmentStart(keyframes, time)).toBe(expected)
  })
})

describe('the evaluator reads, and never changes, what it is given', () => {
  function deepFreeze<T>(value: T): T {
    if (typeof value === 'object' && value !== null) {
      for (const inner of Object.values(value)) deepFreeze(inner)
      Object.freeze(value)
    }
    return value
  }

  it('works on a deeply frozen track (any write would throw in strict mode) and leaves it equal to a copy made before', () => {
    const t = deepFreeze(track([[0, 100, 'easeOut'], [1000, 300], [2000, 200]]))
    const before = JSON.stringify(t)
    for (const time of [-5, 0, 0.5, 500, 1000, 1500.5, 2000, 9999]) expect(Number.isFinite(evaluateTrack(t, time))).toBe(true)
    expect(JSON.stringify(t)).toBe(before)
  })

  it('does not sort: a track that is out of order is read as given (it would throw if it tried to sort a frozen array)', () => {
    const unordered = deepFreeze(track([[1000, 1], [0, 2], [500, 3]]))
    expect(() => evaluateTrack(unordered, 250)).not.toThrow()
    expect(unordered.keyframes.map((k) => k.time)).toEqual([1000, 0, 500])
  })

  it('is deterministic: the same time gives the same value whatever was asked before, in any order', () => {
    const t = track([[0, 0, 'easeIn'], [400, 90, 'easeInOut'], [1300, -20, 'hold'], [2000, 55, 'easeOut'], [2600, 5]])
    const times = [0, 17, 400, 401.5, 1299.9, 1300, 1999, 2000, 2310, 2600, 5000, -3]
    const forward = times.map((time) => evaluateTrack(t, time))
    const backward = [...times].reverse().map((time) => evaluateTrack(t, time)).reverse()
    const again = times.map((time) => evaluateTrack(t, time))
    expect(backward).toEqual(forward)
    expect(again).toEqual(forward)
  })

  it('every easing function it uses is the one in the easing table (so a custom curve added later only has to be added there)', () => {
    for (const easing of EASING_NAMES) {
      const t = track([[0, 0, easing], [1000, 1]], 'opacity')
      for (const progress of [0.1, 0.3, 0.5, 0.8]) expect(evaluateTrack(t, progress * 1000)).toBeCloseTo(EASINGS[easing](progress), 12)
    }
  })
})
