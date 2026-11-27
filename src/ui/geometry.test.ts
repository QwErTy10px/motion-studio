import { describe, expect, it } from 'vitest'
import { round2, roundGeometryPatch } from './geometry'

describe('round2', () => {
  it('rounds to two decimals', () => {
    expect(round2(380.4999999)).toBe(380.5)
    expect(round2(29.99999998)).toBe(30)
    expect(round2(1.234)).toBe(1.23)
    expect(round2(-12.3456)).toBe(-12.35)
  })

  it('leaves whole numbers and zero alone', () => {
    expect(round2(0)).toBe(0)
    expect(round2(42)).toBe(42)
  })
})

describe('roundGeometryPatch', () => {
  it('rounds every present value', () => {
    expect(roundGeometryPatch({ x: 1.005, y: 2.499, width: 100.0001, height: 50.555, rotation: 29.9999 })).toEqual({
      x: 1,
      y: 2.5,
      width: 100,
      height: 50.56,
      rotation: 30,
    })
  })

  it('does not add keys that were not in the patch', () => {
    const rounded = roundGeometryPatch({ rotation: 10.123 })
    expect(Object.keys(rounded)).toEqual(['rotation'])
  })

  it('does not modify its input', () => {
    const patch = { x: 1.2345 }
    roundGeometryPatch(patch)
    expect(patch).toEqual({ x: 1.2345 })
  })
})
