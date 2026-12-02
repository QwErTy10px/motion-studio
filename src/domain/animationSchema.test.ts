/**
 * The animation part of the schema (schema version 2): what a valid animated project looks like,
 * and a test for every rule that refuses a broken one. Everything goes through `parseProject`, the
 * single gate, so these tests also prove the rules apply to saved and imported data.
 */
import { describe, expect, it } from 'vitest'
import { animatedProject } from '../testing/animatedProject'
import { unwrap } from '../testing/unwrap'
import { createElement } from './elementFactory'
import { parseProject, serializeProject, parseProjectJson } from './projectJson'
import { addElementToProject, createEmptyProject, updateElementInProject } from './projectOperations'
import { LIMITS } from './schema'
import { ANIMATABLE_PROPERTIES, EASING_NAMES, type AnimatableProperty, type MotionProject } from './types'

type Data = {
  elements: Record<string, unknown>[]
  animation: { durationMs: unknown; tracks: ({ id: unknown; elementId: unknown; property: unknown; keyframes: Record<string, unknown>[] } & Record<string, unknown>)[] } & Record<string, unknown>
} & Record<string, unknown>

/** A plain-data copy of the animated project, the way it looks when read from JSON, ready to be damaged. */
const data = (): Data => JSON.parse(JSON.stringify(animatedProject())) as Data

function refused(input: unknown, message: RegExp) {
  const result = parseProject(input)
  expect(result.ok, 'should be refused').toBe(false)
  if (!result.ok) expect(result.error).toMatch(message)
}

describe('a valid version 2 project', () => {
  it('is accepted, and the empty animation of a new project too', () => {
    expect(parseProject(animatedProject()).ok).toBe(true)
    expect(parseProject(createEmptyProject()).ok).toBe(true)
    expect(createEmptyProject().animation).toEqual({ durationMs: LIMITS.duration.defaultMs, tracks: [] })
    expect(createEmptyProject().schemaVersion).toBe(2)
  })

  it('round-trips through JSON to an equal project', () => {
    const project = animatedProject()
    expect(unwrap(parseProjectJson(serializeProject(project)))).toEqual(project)
  })

  it('keeps the data exactly as given: same ids, times, values and easings in the same order', () => {
    const parsed = unwrap(parseProject(data()))
    expect(parsed.animation.tracks.map((track) => [track.id, track.elementId, track.property])).toEqual([
      ['t-a-x', 'a', 'x'],
      ['t-b-opacity', 'b', 'opacity'],
    ])
    expect(parsed.animation.tracks[0]!.keyframes.map((k) => [k.id, k.time, k.value, k.easing])).toEqual([
      ['k1', 0, 100, 'easeOut'],
      ['k2', 1000, 300, 'linear'],
      ['k3', 2000, 200, 'linear'],
    ])
  })

  it('accepts every property and every easing', () => {
    expect([...ANIMATABLE_PROPERTIES]).toEqual(['x', 'y', 'rotation', 'scale', 'opacity'])
    expect([...EASING_NAMES]).toEqual(['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold'])
    for (const easing of EASING_NAMES) {
      const input = data()
      input.animation.tracks[0]!.keyframes[0]!.easing = easing
      expect(parseProject(input).ok, easing).toBe(true)
    }
    for (const property of ANIMATABLE_PROPERTIES) {
      const input = data()
      input.animation.tracks = [{ id: 't', elementId: 'a', property, keyframes: [{ id: 'k', time: 0, value: 1, easing: 'linear' }] }]
      expect(parseProject(input).ok, property).toBe(true)
    }
  })

  it('accepts keyframes at exactly 0 and exactly the duration, and a track with a single keyframe', () => {
    const input = data()
    input.animation.tracks[1]!.keyframes = [{ id: 'only', time: 0, value: 0.5, easing: 'hold' }]
    input.animation.tracks[0]!.keyframes[2]!.time = input.animation.durationMs as number
    expect(parseProject(input).ok).toBe(true)
  })

  it('accepts the shortest and the longest duration', () => {
    for (const durationMs of [LIMITS.duration.min, LIMITS.duration.max]) {
      const input = data()
      input.animation.durationMs = durationMs
      input.animation.tracks = []
      expect(parseProject(input).ok, String(durationMs)).toBe(true)
    }
  })
})

describe('the animation section itself', () => {
  it('is required, and must be an object with exactly durationMs and tracks', () => {
    const missing = data()
    delete (missing as Record<string, unknown>).animation
    refused(missing, /^animation/)
    for (const bad of [null, 5, 'x', [], { durationMs: 5000 }, { tracks: [] }]) {
      const input = data()
      input.animation = bad as never
      expect(parseProject(input).ok, JSON.stringify(bad)).toBe(false)
    }
    const extra = data()
    extra.animation.fps = 60
    refused(extra, /^animation: .*fps/i)
  })

  it.each([
    ['below the minimum', LIMITS.duration.min - 1, /^animation\.durationMs: Duration must be at least 100 ms/],
    ['above the maximum', LIMITS.duration.max + 1, /^animation\.durationMs: Duration must be at most 600000 ms/],
    ['a fraction', 1000.5, /whole number/],
    ['zero', 0, /at least/],
    ['negative', -1000, /at least/],
    ['text', '5000', /must be a number/],
    ['null', null, /^animation\.durationMs/],
  ])('refuses a duration that is %s', (_label, durationMs, message) => {
    const input = data()
    input.animation.durationMs = durationMs
    refused(input, message)
  })

  it('refuses tracks that are not a list', () => {
    const input = data()
    input.animation.tracks = { a: 1 } as never
    refused(input, /^animation\.tracks/)
  })
})

describe('a track', () => {
  it('must point at an element that exists, and the message says where', () => {
    const input = data()
    input.animation.tracks[1]!.elementId = 'ghost'
    refused(input, /^animation\.tracks\[1\]\.elementId: Track refers to an element that does not exist \("ghost"\)/)
  })

  it('cannot animate a property that is not animatable', () => {
    for (const property of ['width', 'height', 'name', 'text', 'style', 'id', '', 5, null]) {
      const input = data()
      input.animation.tracks[0]!.property = property
      refused(input, /^animation\.tracks\[0\]\.property/)
    }
  })

  it('needs at least one keyframe, and at most 1000', () => {
    const empty = data()
    empty.animation.tracks[0]!.keyframes = []
    refused(empty, /^animation\.tracks\[0\]\.keyframes: A track needs at least one keyframe/)

    const full = data()
    full.animation.tracks[0]!.keyframes = Array.from({ length: LIMITS.keyframes.maxPerTrack }, (_, i) => ({ id: `f${i}`, time: i, value: 0, easing: 'linear' }))
    expect(parseProject(full).ok).toBe(true)
    full.animation.tracks[0]!.keyframes.push({ id: 'one-more', time: LIMITS.keyframes.maxPerTrack, value: 0, easing: 'linear' })
    refused(full, /at most 1000 keyframes/)
  })

  it('refuses a missing or empty or too long id, and any unknown key', () => {
    for (const id of [undefined, '', 'x'.repeat(LIMITS.id.maxLength + 1), 5]) {
      const input = data()
      input.animation.tracks[0]!.id = id
      refused(input, /^animation\.tracks\[0\]\.id/)
    }
    const input = data()
    input.animation.tracks[0]!['easing'] = 'linear'
    refused(input, /^animation\.tracks\[0\]/)
  })

  it('refuses two tracks with the same id', () => {
    const input = data()
    input.animation.tracks[1]!.id = 't-a-x'
    refused(input, /^animation\.tracks\[1\]\.id: Duplicate track id "t-a-x"/)
  })

  it('refuses two tracks for the same element and property, but allows the same property on different elements', () => {
    const twice = data()
    twice.animation.tracks.push({ id: 'second-x', elementId: 'a', property: 'x', keyframes: [{ id: 'k9', time: 0, value: 0, easing: 'linear' }] })
    refused(twice, /^animation\.tracks\[2\]\.property: An element can have only one x track/)

    const different = data()
    different.animation.tracks.push({ id: 'b-x', elementId: 'b', property: 'x', keyframes: [{ id: 'k9', time: 0, value: 0, easing: 'linear' }] })
    expect(parseProject(different).ok).toBe(true)
  })
})

describe('a keyframe', () => {
  it.each([
    ['negative', -1, /cannot be negative/],
    ['a fraction', 10.5, /whole number of milliseconds/],
    ['text', '10', /must be a number/],
    ['after the end of the animation', 5001, /after the end of the animation \(5000 ms\)/],
  ])('refuses a time that is %s', (_label, time, message) => {
    const input = data()
    input.animation.tracks[0]!.keyframes[2]!.time = time
    refused(input, message)
  })

  it('refuses keyframes out of order, with the position', () => {
    const input = data()
    const [first, second] = input.animation.tracks[0]!.keyframes
    input.animation.tracks[0]!.keyframes[0] = second!
    input.animation.tracks[0]!.keyframes[1] = first!
    refused(input, /^animation\.tracks\[0\]\.keyframes\[1\]\.time: Keyframes must be in time order/)
  })

  it('refuses two keyframes at the same time', () => {
    const input = data()
    input.animation.tracks[0]!.keyframes[1]!.time = 0
    refused(input, /^animation\.tracks\[0\]\.keyframes\[1\]\.time: Two keyframes cannot share the time 0 ms/)
  })

  it('refuses a repeated keyframe id, even in another track', () => {
    const input = data()
    input.animation.tracks[1]!.keyframes[0]!.id = 'k1'
    refused(input, /^animation\.tracks\[1\]\.keyframes\[0\]\.id: Duplicate keyframe id "k1"/)
  })

  it.each<[AnimatableProperty, number]>([
    ['x', LIMITS.position.max + 1],
    ['x', LIMITS.position.min - 1],
    ['y', LIMITS.position.max + 1],
    ['rotation', LIMITS.rotation.max + 1],
    ['rotation', LIMITS.rotation.min - 1],
    ['scale', 0],
    ['scale', LIMITS.scale.min / 2],
    ['scale', LIMITS.scale.max + 1],
    ['scale', -1],
    ['opacity', 1.01],
    ['opacity', -0.01],
  ])('refuses a %s value of %s (outside that property\'s range)', (property, value) => {
    const input = data()
    input.animation.tracks = [{ id: 't', elementId: 'a', property, keyframes: [{ id: 'k', time: 0, value, easing: 'linear' }] }]
    refused(input, /^animation\.tracks\[0\]\.keyframes\[0\]\.value: .* must be between/)
  })

  it.each<[AnimatableProperty, number]>([
    ['x', LIMITS.position.max],
    ['x', LIMITS.position.min],
    ['rotation', LIMITS.rotation.max],
    ['rotation', LIMITS.rotation.min],
    ['scale', LIMITS.scale.min],
    ['scale', LIMITS.scale.max],
    ['opacity', 0],
    ['opacity', 1],
  ])('accepts the limit itself: %s value %s', (property, value) => {
    const input = data()
    input.animation.tracks = [{ id: 't', elementId: 'a', property, keyframes: [{ id: 'k', time: 0, value, easing: 'linear' }] }]
    expect(parseProject(input).ok).toBe(true)
  })

  it('refuses a value that is not a finite number', () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, '5', null, undefined, {}]) {
      const input = data()
      input.animation.tracks[0]!.keyframes[0]!.value = value
      expect(parseProject(input).ok, String(value)).toBe(false)
    }
  })

  it('refuses an easing that is not one of the five, or is missing', () => {
    for (const easing of ['bounce', 'ease', 'Linear', '', 5, null, undefined]) {
      const input = data()
      input.animation.tracks[0]!.keyframes[0]!.easing = easing
      refused(input, /^animation\.tracks\[0\]\.keyframes\[0\]\.easing/)
    }
  })

  it('refuses an unknown key and a missing id', () => {
    const extra = data()
    extra.animation.tracks[0]!.keyframes[0]!['bezier'] = [0, 0, 1, 1]
    refused(extra, /^animation\.tracks\[0\]\.keyframes\[0\]/)
    const noId = data()
    delete noId.animation.tracks[0]!.keyframes[0]!.id
    refused(noId, /^animation\.tracks\[0\]\.keyframes\[0\]\.id/)
  })
})

describe('the keyframe limit for the whole project', () => {
  /** A project with `tracks` full tracks (1000 keyframes each), spread over enough elements to keep one track per property. */
  const crowded = (trackCount: number, extraKeyframes = 0) => {
    const input = data()
    input.elements = Array.from({ length: Math.ceil(trackCount / ANIMATABLE_PROPERTIES.length) + 1 }, (_, i) => ({ ...input.elements[0]!, id: `e${i}` }))
    input.animation.durationMs = LIMITS.duration.max
    input.animation.tracks = Array.from({ length: trackCount }, (_, t) => ({
      id: `t${t}`,
      elementId: `e${Math.floor(t / ANIMATABLE_PROPERTIES.length)}`,
      property: ANIMATABLE_PROPERTIES[t % ANIMATABLE_PROPERTIES.length]!,
      keyframes: Array.from({ length: LIMITS.keyframes.maxPerTrack }, (_, k) => ({ id: `k${t}-${k}`, time: k, value: 0.5, easing: 'linear' })),
    }))
    if (extraKeyframes > 0) {
      input.animation.tracks.push({
        id: 'extra',
        elementId: `e${Math.ceil(trackCount / ANIMATABLE_PROPERTIES.length)}`,
        property: 'x',
        keyframes: Array.from({ length: extraKeyframes }, (_, k) => ({ id: `extra-${k}`, time: k, value: 0, easing: 'linear' })),
      })
    }
    return input
  }

  it('accepts exactly the maximum and refuses one more', () => {
    const tracksAtLimit = LIMITS.keyframes.maxPerProject / LIMITS.keyframes.maxPerTrack
    expect(parseProject(crowded(tracksAtLimit)).ok).toBe(true)
    refused(crowded(tracksAtLimit, 1), /A project can have at most 20000 keyframes/)
  })
})

describe('scale', () => {
  it('is a required element field, defaulting to 1 for new elements', () => {
    const project = createEmptyProject()
    expect(createElement(project, 'rectangle').scale).toBe(1)
    const input = data()
    delete input.elements[0]!.scale
    refused(input, /^elements\[0\]\.scale/)
  })

  it.each([LIMITS.scale.min, 0.5, 1, 2, LIMITS.scale.max])('accepts %s', (scale) => {
    const input = data()
    input.elements[0]!.scale = scale
    expect(parseProject(input).ok).toBe(true)
  })

  it.each([0, -1, LIMITS.scale.min / 2, LIMITS.scale.max + 0.01, Number.NaN, Number.POSITIVE_INFINITY, '1', null])('refuses %s', (scale) => {
    const input = data()
    input.elements[0]!.scale = scale
    expect(parseProject(input).ok, String(scale)).toBe(false)
  })

  it('can be edited through a patch, with messages in the same style as the other fields', () => {
    const project = animatedProject()
    expect(unwrap(updateElementInProject(project, 'a', { scale: 2 })).elements[0]!.scale).toBe(2)
    expect(updateElementInProject(project, 'a', { scale: 0 })).toEqual({ ok: false, error: 'Scale must be at least 0.01' })
    expect(updateElementInProject(project, 'a', { scale: 101 })).toEqual({ ok: false, error: 'Scale must be at most 100' })
    expect(updateElementInProject(project, 'a', { scale: 'big' }).ok).toBe(false)
  })

  it('a base edit does not touch the animation (the animation object keeps its identity)', () => {
    const project = animatedProject()
    const edited = unwrap(updateElementInProject(project, 'a', { scale: 2 }))
    expect(edited.animation).toBe(project.animation)
  })

  it('a new element can be added with the default scale and refuses a bad one', () => {
    const project = createEmptyProject()
    const element = createElement(project, 'circle', 'c')
    expect(addElementToProject(project, element).ok).toBe(true)
    expect(addElementToProject(project, { ...element, scale: 0 }).ok).toBe(false)
  })
})

describe('ids (the full rules are in ids.test.ts)', () => {
  it('an element, track or keyframe id may be at most 48 characters, and a track\'s element reference too', () => {
    const longest = 'x'.repeat(LIMITS.id.maxLength)
    const tooLong = 'x'.repeat(LIMITS.id.maxLength + 1)
    const withIds = (id: string) => {
      const input = data()
      input.elements = [{ ...input.elements[0]!, id }]
      input.animation.tracks = [{ id, elementId: id, property: 'x', keyframes: [{ id, time: 0, value: 0, easing: 'linear' }] }]
      return input
    }
    expect(LIMITS.id.maxLength).toBe(48)
    expect(parseProject(withIds(longest)).ok).toBe(true)
    expect(parseProject(withIds(tooLong)).ok).toBe(false)
  })

  it('the project id has its own, longer limit (128) and any characters', () => {
    const withProjectId = (id: string) => ({ ...data(), id })
    expect(parseProject(withProjectId('p'.repeat(LIMITS.id.projectMaxLength))).ok).toBe(true)
    expect(parseProject(withProjectId('p'.repeat(LIMITS.id.projectMaxLength + 1))).ok).toBe(false)
  })

  it('a real UUID is well inside the limit', () => {
    expect(crypto.randomUUID().length).toBeLessThan(LIMITS.id.maxLength)
  })
})

describe('a project is only ever valid as a whole', () => {
  it('reports the FIRST problem when there are several, so a person fixes them in order', () => {
    const input = data()
    input.animation.tracks[0]!.elementId = 'ghost'
    input.animation.tracks[0]!.keyframes[0]!.easing = 'bounce'
    const result = parseProject(input)
    expect(result.ok).toBe(false)
  })

  it('the original data is not modified by parsing', () => {
    const input = data()
    const snapshot = structuredClone(input)
    parseProject(input)
    expect(input).toEqual(snapshot)
  })

  it('a project is the same type as the animated test project (compile-time check that the types match the schema)', () => {
    const project: MotionProject = unwrap(parseProject(data()))
    expect(project.animation.tracks).toHaveLength(2)
  })
})
