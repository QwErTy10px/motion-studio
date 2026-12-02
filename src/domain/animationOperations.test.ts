/**
 * The operations that change a project's animation. Every one has tests for success and for each way it
 * can fail, and every result is run through the real schema (`expectValid`), so an operation can never
 * produce a project that loading would refuse.
 */
import { describe, expect, it } from 'vitest'
import { animatedProject } from '../testing/animatedProject'
import { unwrap } from '../testing/unwrap'
import {
  addKeyframe,
  applyElementEditAtTime,
  deleteKeyframe,
  deleteTrack,
  findKeyframeAt,
  findTrack,
  findTrackById,
  moveKeyframe,
  setDuration,
  setKeyframeEasing,
  setKeyframeValue,
  toggleKeyframeAt,
  DEFAULT_EASING,
} from './animationOperations'
import { parseProject } from './projectJson'
import { removeElementFromProject, updateElementInProject } from './projectOperations'
import { LIMITS } from './schema'
import type { AnimatableProperty, MotionProject } from './types'

/** The project must pass the real gate, and come out equal. */
function expectValid(project: MotionProject): MotionProject {
  const parsed = parseProject(JSON.parse(JSON.stringify(project)))
  expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true)
  expect(unwrap(parsed)).toEqual(project)
  return project
}

const times = (project: MotionProject, trackId: string) => findTrackById(project, trackId)!.keyframes.map((k) => k.time)
const ids = (project: MotionProject, trackId: string) => findTrackById(project, trackId)!.keyframes.map((k) => k.id)

/** A project made of `trackCount` full tracks, built as data (adding thousands of keyframes one by one would be slow and pointless). */
function crowded(trackCount: number, keyframesPerTrack: number): MotionProject {
  const base = animatedProject()
  const properties = ['x', 'y', 'rotation', 'scale', 'opacity'] as const
  const elements = Array.from({ length: Math.ceil(trackCount / properties.length) }, (_, i) => ({ ...base.elements[0]!, id: `e${i}` }))
  return unwrap(
    parseProject({
      ...base,
      elements,
      animation: {
        durationMs: LIMITS.duration.max,
        tracks: Array.from({ length: trackCount }, (_, t) => ({
          id: `t${t}`,
          elementId: `e${Math.floor(t / properties.length)}`,
          property: properties[t % properties.length],
          keyframes: Array.from({ length: keyframesPerTrack }, (_, k) => ({ id: `k${t}-${k}`, time: k * 2, value: 0.5, easing: 'linear' })),
        })),
      },
    }),
  )
}

describe('lookups', () => {
  const project = animatedProject()
  it('find a track by element and property, or by id, and a keyframe by time', () => {
    expect(findTrack(project, 'a', 'x')?.id).toBe('t-a-x')
    expect(findTrack(project, 'a', 'opacity')).toBeUndefined()
    expect(findTrack(project, 'ghost', 'x')).toBeUndefined()
    expect(findTrackById(project, 't-b-opacity')?.elementId).toBe('b')
    expect(findTrackById(project, 'nope')).toBeUndefined()
    expect(findKeyframeAt(findTrack(project, 'a', 'x')!, 1000)?.id).toBe('k2')
    expect(findKeyframeAt(findTrack(project, 'a', 'x')!, 1001)).toBeUndefined()
  })
})

describe('addKeyframe', () => {
  const project = animatedProject()

  it('creates a track when the property is not animated yet, with a linear keyframe by default', () => {
    const next = unwrap(addKeyframe(project, { elementId: 'a', property: 'rotation', time: 250, value: 45, trackId: 'new-track', keyframeId: 'new-key' }))
    expect(findTrackById(next, 'new-track')).toEqual({
      id: 'new-track',
      elementId: 'a',
      property: 'rotation',
      keyframes: [{ id: 'new-key', time: 250, value: 45, easing: DEFAULT_EASING }],
    })
    expect(DEFAULT_EASING).toBe('linear')
    expect(next.animation.tracks).toHaveLength(3)
    expectValid(next)
  })

  it('makes ids itself when none are given, and they are unique', () => {
    const one = unwrap(addKeyframe(project, { elementId: 'b', property: 'scale', time: 0, value: 2 }))
    const two = unwrap(addKeyframe(one, { elementId: 'b', property: 'scale', time: 10, value: 3 }))
    const track = findTrack(two, 'b', 'scale')!
    expect(track.id.length).toBeGreaterThan(0)
    expect(new Set(track.keyframes.map((k) => k.id)).size).toBe(2)
    expectValid(two)
  })

  it('uses the easing it is given', () => {
    const next = unwrap(addKeyframe(project, { elementId: 'b', property: 'x', time: 5, value: 1, easing: 'hold' }))
    expect(findTrack(next, 'b', 'x')!.keyframes[0]!.easing).toBe('hold')
  })

  it.each([
    ['at the start (after the first keyframe is removed)', 0, 'k0', ['k0', 'k2', 'k3']],
    ['in the middle', 1500, 'km', ['k1', 'k2', 'km', 'k3']],
    ['at the end', 4000, 'ke', ['k1', 'k2', 'k3', 'ke']],
  ])('inserts a keyframe %s in time order', (_label, time, keyframeId, expectedIds) => {
    const base = time === 0 ? unwrap(deleteKeyframe(project, 't-a-x', 'k1')) : project
    const next = unwrap(addKeyframe(base, { elementId: 'a', property: 'x', time, value: 50, keyframeId }))
    expect(ids(next, 't-a-x')).toEqual(expectedIds)
    const t = times(next, 't-a-x')
    expect([...t].sort((a, b) => a - b)).toEqual(t)
    expectValid(next)
  })

  it('UPDATES the keyframe when one is already at that time (never a duplicate), keeping its id and easing', () => {
    const next = unwrap(addKeyframe(project, { elementId: 'a', property: 'x', time: 1000, value: 999 }))
    const track = findTrackById(next, 't-a-x')!
    expect(track.keyframes).toHaveLength(3)
    expect(track.keyframes[1]).toEqual({ id: 'k2', time: 1000, value: 999, easing: 'linear' })
    const withEasing = unwrap(addKeyframe(project, { elementId: 'a', property: 'x', time: 0, value: 100, easing: 'hold' }))
    expect(findTrackById(withEasing, 't-a-x')!.keyframes[0]).toEqual({ id: 'k1', time: 0, value: 100, easing: 'hold' })
    expectValid(next)
  })

  it('setting a keyframe to what it already is is not a change (the same project comes back)', () => {
    expect(unwrap(addKeyframe(project, { elementId: 'a', property: 'x', time: 1000, value: 300 }))).toBe(project)
    expect(unwrap(addKeyframe(project, { elementId: 'a', property: 'x', time: 0, value: 100, easing: 'easeOut' }))).toBe(project)
  })

  it('accepts time 0 and exactly the duration', () => {
    const d = project.animation.durationMs
    expect(addKeyframe(project, { elementId: 'b', property: 'y', time: 0, value: 1 }).ok).toBe(true)
    expect(addKeyframe(project, { elementId: 'b', property: 'y', time: d, value: 1 }).ok).toBe(true)
  })

  it.each([
    ['after the end', 5001, /Time must be between 0 and 5000 ms/],
    ['negative', -1, /cannot be negative/],
    ['a fraction', 12.5, /whole number of milliseconds/],
    ['text', '100', /must be a number/],
    ['NaN', Number.NaN, /number/],
    ['missing', undefined, /number/],
  ])('refuses a time that is %s', (_label, time, message) => {
    const result = addKeyframe(project, { elementId: 'a', property: 'y', time, value: 1 })
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(message) })
  })

  it.each([
    ['x', 10_001], ['y', -10_001], ['rotation', 3_601], ['scale', 0], ['scale', 101], ['opacity', 1.5], ['opacity', -0.1],
  ])('refuses a %s value of %s', (property, value) => {
    expect(addKeyframe(project, { elementId: 'a', property, time: 0, value }).ok).toBe(false)
  })

  it('names the property in the message, like the panel does', () => {
    expect(addKeyframe(project, { elementId: 'a', property: 'scale', time: 0, value: 0 })).toEqual({ ok: false, error: 'Scale must be at least 0.01' })
    expect(addKeyframe(project, { elementId: 'a', property: 'opacity', time: 0, value: 2 })).toEqual({ ok: false, error: 'Opacity must be at most 1' })
  })

  it('refuses a value that is not a number', () => {
    for (const value of ['1', null, undefined, Number.NaN, Number.POSITIVE_INFINITY, {}]) {
      expect(addKeyframe(project, { elementId: 'a', property: 'y', time: 0, value }).ok, String(value)).toBe(false)
    }
  })

  it('refuses an element that does not exist, a property that cannot be animated and an unknown easing', () => {
    expect(addKeyframe(project, { elementId: 'ghost', property: 'x', time: 0, value: 1 })).toEqual({ ok: false, error: 'Element "ghost" not found' })
    for (const property of ['width', 'name', 'style', '', 7, undefined]) {
      expect(addKeyframe(project, { elementId: 'a', property, time: 0, value: 1 }).ok, String(property)).toBe(false)
    }
    expect(addKeyframe(project, { elementId: 'a', property: 'y', time: 0, value: 1, easing: 'bounce' })).toMatchObject({ ok: false, error: expect.stringMatching(/Easing must be one of/) })
  })

  it('refuses an id that is already used (the schema rule is checked on the result)', () => {
    expect(addKeyframe(project, { elementId: 'b', property: 'y', time: 0, value: 1, keyframeId: 'k1' })).toMatchObject({ ok: false, error: expect.stringMatching(/Duplicate keyframe id "k1"/) })
    expect(addKeyframe(project, { elementId: 'b', property: 'y', time: 0, value: 1, trackId: 't-a-x' })).toMatchObject({ ok: false, error: expect.stringMatching(/Duplicate track id/) })
  })

  it('refuses the 1001st keyframe of a track, but can still update one in a full track', () => {
    const full = crowded(1, LIMITS.keyframes.maxPerTrack)
    expect(addKeyframe(full, { elementId: 'e0', property: 'x', time: 1, value: 0 })).toEqual({ ok: false, error: 'A track can have at most 1000 keyframes' })
    expect(addKeyframe(full, { elementId: 'e0', property: 'x', time: 0, value: 0.25 }).ok).toBe(true)
  })

  it('refuses a keyframe (and a new track) beyond 20000 in the project', () => {
    const full = crowded(20, LIMITS.keyframes.maxPerTrack)
    expect(addKeyframe(full, { elementId: 'e0', property: 'x', time: 1, value: 0 }).ok).toBe(false)
    const fullWithRoom = unwrap(parseProject({ ...full, elements: [...full.elements, { ...full.elements[0]!, id: 'spare' }] }))
    expect(addKeyframe(fullWithRoom, { elementId: 'spare', property: 'x', time: 0, value: 0 })).toEqual({ ok: false, error: 'A project can have at most 20000 keyframes' })
    // An update does not add a keyframe, so it is still allowed at the limit.
    expect(addKeyframe(full, { elementId: 'e0', property: 'x', time: 0, value: 0.25 }).ok).toBe(true)
  })

  it('does not modify the project it was given, and leaves other tracks untouched (same objects)', () => {
    const snapshot = structuredClone(project)
    const next = unwrap(addKeyframe(project, { elementId: 'a', property: 'x', time: 1500, value: 1 }))
    expect(project).toEqual(snapshot)
    expect(findTrackById(next, 't-b-opacity')).toBe(findTrackById(project, 't-b-opacity'))
    expect(next.elements).toBe(project.elements)
  })

  it('a failure leaves the project exactly as it was (nothing partial)', () => {
    const snapshot = structuredClone(project)
    addKeyframe(project, { elementId: 'a', property: 'x', time: 0, value: 99_999 })
    expect(project).toEqual(snapshot)
  })
})

describe('moveKeyframe', () => {
  const project = animatedProject()

  it('moves a keyframe, keeping its id, value and easing', () => {
    const next = unwrap(moveKeyframe(project, 't-a-x', 'k2', 1500))
    expect(findKeyframeAt(findTrackById(next, 't-a-x')!, 1500)).toEqual({ id: 'k2', time: 1500, value: 300, easing: 'linear' })
    expectValid(next)
  })

  it('re-orders the track when the keyframe passes others', () => {
    const forward = unwrap(moveKeyframe(project, 't-a-x', 'k1', 1500))
    expect(ids(forward, 't-a-x')).toEqual(['k2', 'k1', 'k3'])
    const toEnd = unwrap(moveKeyframe(project, 't-a-x', 'k1', 5000))
    expect(ids(toEnd, 't-a-x')).toEqual(['k2', 'k3', 'k1'])
    const back = unwrap(moveKeyframe(project, 't-a-x', 'k3', 1))
    expect(ids(back, 't-a-x')).toEqual(['k1', 'k3', 'k2'])
    expectValid(back)
    expectValid(forward)
    expectValid(toEnd)
  })

  it('moving to the time it is already at is not a change', () => {
    expect(unwrap(moveKeyframe(project, 't-a-x', 'k2', 1000))).toBe(project)
  })

  it('refuses to move onto another keyframe, so none is lost', () => {
    expect(moveKeyframe(project, 't-a-x', 'k2', 2000)).toEqual({ ok: false, error: 'There is already a keyframe at 2000 ms' })
    expect(moveKeyframe(project, 't-a-x', 'k3', 0)).toEqual({ ok: false, error: 'There is already a keyframe at 0 ms' })
  })

  it('allows time 0 and the exact duration, refuses outside', () => {
    expect(moveKeyframe(project, 't-b-opacity', 'k4', 0).ok).toBe(true)
    expect(moveKeyframe(project, 't-b-opacity', 'k4', 5000).ok).toBe(true)
    for (const time of [5001, -1, 1.5, '10', Number.NaN, undefined]) {
      expect(moveKeyframe(project, 't-b-opacity', 'k4', time).ok, String(time)).toBe(false)
    }
  })

  it('refuses an unknown track or keyframe', () => {
    expect(moveKeyframe(project, 'nope', 'k1', 5)).toEqual({ ok: false, error: 'Track "nope" not found' })
    expect(moveKeyframe(project, 't-a-x', 'nope', 5)).toEqual({ ok: false, error: 'Keyframe "nope" not found' })
    expect(moveKeyframe(project, 't-b-opacity', 'k1', 5).ok).toBe(false) // k1 is in another track
  })

  it('does not modify its input and leaves other tracks alone', () => {
    const snapshot = structuredClone(project)
    const next = unwrap(moveKeyframe(project, 't-a-x', 'k2', 1500))
    expect(project).toEqual(snapshot)
    expect(findTrackById(next, 't-b-opacity')).toBe(findTrackById(project, 't-b-opacity'))
  })
})

describe('setKeyframeValue and setKeyframeEasing', () => {
  const project = animatedProject()

  it('change the value or the easing of one keyframe and nothing else', () => {
    const value = unwrap(setKeyframeValue(project, 't-a-x', 'k2', 777))
    expect(findTrackById(value, 't-a-x')!.keyframes[1]).toEqual({ id: 'k2', time: 1000, value: 777, easing: 'linear' })
    const easing = unwrap(setKeyframeEasing(project, 't-a-x', 'k2', 'hold'))
    expect(findTrackById(easing, 't-a-x')!.keyframes[1]).toEqual({ id: 'k2', time: 1000, value: 300, easing: 'hold' })
    expectValid(value)
    expectValid(easing)
  })

  it('accept every easing name, including on the last keyframe (stored, though unused)', () => {
    for (const name of ['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold']) {
      expect(findTrackById(unwrap(setKeyframeEasing(project, 't-a-x', 'k3', name)), 't-a-x')!.keyframes[2]!.easing).toBe(name)
    }
  })

  it('setting what is already there is not a change', () => {
    expect(unwrap(setKeyframeValue(project, 't-a-x', 'k2', 300))).toBe(project)
    expect(unwrap(setKeyframeEasing(project, 't-a-x', 'k2', 'linear'))).toBe(project)
  })

  it('check the value against the property of THIS track', () => {
    expect(setKeyframeValue(project, 't-b-opacity', 'k4', 2)).toEqual({ ok: false, error: 'Opacity must be at most 1' })
    expect(setKeyframeValue(project, 't-a-x', 'k2', 2)).toMatchObject({ ok: true }) // 2 is fine for x
    expect(setKeyframeValue(project, 't-a-x', 'k2', 20_000).ok).toBe(false)
    expect(setKeyframeValue(project, 't-a-x', 'k2', 'abc').ok).toBe(false)
  })

  it('refuse an unknown easing, track or keyframe', () => {
    expect(setKeyframeEasing(project, 't-a-x', 'k2', 'bounce').ok).toBe(false)
    expect(setKeyframeEasing(project, 't-a-x', 'k2', undefined).ok).toBe(false)
    expect(setKeyframeEasing(project, 'nope', 'k2', 'hold')).toEqual({ ok: false, error: 'Track "nope" not found' })
    expect(setKeyframeValue(project, 't-a-x', 'nope', 1)).toEqual({ ok: false, error: 'Keyframe "nope" not found' })
  })
})

describe('deleteKeyframe', () => {
  const project = animatedProject()

  it('removes one keyframe of several and keeps the track', () => {
    const next = unwrap(deleteKeyframe(project, 't-a-x', 'k2'))
    expect(ids(next, 't-a-x')).toEqual(['k1', 'k3'])
    expect(next.elements).toBe(project.elements) // a track with keyframes left changes no element
    expectValid(next)
  })

  it('deleting the LAST keyframe deletes the track and keeps the value, so the element does not jump', () => {
    // Element b is stored with opacity 1; give the keyframe a different value so the baking is visible.
    const tweaked = unwrap(setKeyframeValue(project, 't-b-opacity', 'k4', 0.25))
    const next = unwrap(deleteKeyframe(tweaked, 't-b-opacity', 'k4'))
    expect(findTrackById(next, 't-b-opacity')).toBeUndefined()
    expect(next.elements.find((e) => e.id === 'b')!.opacity).toBe(0.25)
    expect(next.elements.find((e) => e.id === 'a')).toBe(tweaked.elements.find((e) => e.id === 'a'))
    expect(next.animation.tracks.map((t) => t.id)).toEqual(['t-a-x'])
    expectValid(next)
  })

  it('refuses an unknown track or keyframe', () => {
    expect(deleteKeyframe(project, 'nope', 'k1')).toEqual({ ok: false, error: 'Track "nope" not found' })
    expect(deleteKeyframe(project, 't-a-x', 'k4')).toEqual({ ok: false, error: 'Keyframe "k4" not found' })
  })

  it('can delete every keyframe one by one without ever leaving an empty track', () => {
    let current = project
    for (const id of ['k1', 'k2', 'k3']) {
      current = unwrap(deleteKeyframe(current, 't-a-x', id))
      expectValid(current)
    }
    expect(findTrackById(current, 't-a-x')).toBeUndefined()
    expect(current.elements.find((e) => e.id === 'a')!.x).toBe(200) // the last keyframe's value
  })
})

describe('deleteTrack', () => {
  const project = animatedProject()

  it('removes the track and leaves the element value as it is stored', () => {
    const next = unwrap(deleteTrack(project, 't-a-x'))
    expect(next.animation.tracks.map((t) => t.id)).toEqual(['t-b-opacity'])
    expect(next.elements).toBe(project.elements)
    expectValid(next)
  })

  it('writes the value it is asked to keep (bakeValue) into the element', () => {
    const next = unwrap(deleteTrack(project, 't-a-x', { bakeValue: 123.5 }))
    expect(next.elements.find((e) => e.id === 'a')!.x).toBe(123.5)
    expectValid(next)
  })

  it('refuses a bad bakeValue and changes nothing', () => {
    expect(deleteTrack(project, 't-b-opacity', { bakeValue: 5 })).toEqual({ ok: false, error: 'Opacity must be at most 1' })
    expect(deleteTrack(project, 't-a-x', { bakeValue: 'x' }).ok).toBe(false)
  })

  it('refuses an unknown track', () => {
    expect(deleteTrack(project, 'nope')).toEqual({ ok: false, error: 'Track "nope" not found' })
  })
})

describe('toggleKeyframeAt', () => {
  const project = animatedProject()

  it('adds a keyframe where there is none (in a track that exists)', () => {
    const next = unwrap(toggleKeyframeAt(project, 'a', 'x', 1500, 250))
    expect(findKeyframeAt(findTrackById(next, 't-a-x')!, 1500)?.value).toBe(250)
    expectValid(next)
  })

  it('creates the track when the property is not animated yet', () => {
    const next = unwrap(toggleKeyframeAt(project, 'a', 'scale', 800, 2))
    expect(findTrack(next, 'a', 'scale')!.keyframes).toMatchObject([{ time: 800, value: 2 }])
    expectValid(next)
  })

  it('removes the keyframe that is at that time', () => {
    const next = unwrap(toggleKeyframeAt(project, 'a', 'x', 1000, 0))
    expect(ids(next, 't-a-x')).toEqual(['k1', 'k3'])
  })

  it('toggling twice at a time with a single-keyframe track returns to "not animated"', () => {
    const on = unwrap(toggleKeyframeAt(project, 'a', 'y', 300, 7))
    const off = unwrap(toggleKeyframeAt(on, 'a', 'y', 300, 7))
    expect(findTrack(off, 'a', 'y')).toBeUndefined()
    expect(off.elements.find((e) => e.id === 'a')!.y).toBe(7)
  })

  it('refuses a bad property, time, value or element', () => {
    expect(toggleKeyframeAt(project, 'a', 'width', 0, 1).ok).toBe(false)
    expect(toggleKeyframeAt(project, 'a', 'x', 9999, 1).ok).toBe(false)
    expect(toggleKeyframeAt(project, 'a', 'opacity', 0, 5).ok).toBe(false)
    expect(toggleKeyframeAt(project, 'ghost', 'x', 0, 1).ok).toBe(false)
  })
})

describe('setDuration', () => {
  const project = animatedProject() // keyframes at 0, 1000, 2000 (track a.x) and 500 (b.opacity); duration 5000

  it('lengthening changes only the duration (tracks keep their identity)', () => {
    const next = unwrap(setDuration(project, 10_000))
    expect(next.animation.durationMs).toBe(10_000)
    expect(next.animation.tracks).toBe(project.animation.tracks)
    expectValid(next)
  })

  it('shortening to a length that still holds every keyframe needs no confirmation', () => {
    const next = unwrap(setDuration(project, 2000)) // the last keyframe is AT 2000: it stays
    expect(next.animation.durationMs).toBe(2000)
    expect(next.animation.tracks).toBe(project.animation.tracks)
    expectValid(next)
  })

  it('shortening past keyframes is refused with a count, unless deleting them is allowed', () => {
    expect(setDuration(project, 1500)).toEqual({ ok: false, error: 'Shortening the animation to 1500 ms would delete 1 keyframe' })
    expect(setDuration(project, 400)).toEqual({ ok: false, error: 'Shortening the animation to 400 ms would delete 3 keyframes' })
  })

  it('with deleteKeyframesAfter it deletes exactly the keyframes after the new end, in one change', () => {
    const next = unwrap(setDuration(project, 1500, { deleteKeyframesAfter: true }))
    expect(next.animation.durationMs).toBe(1500)
    expect(ids(next, 't-a-x')).toEqual(['k1', 'k2'])
    expect(findTrackById(next, 't-b-opacity')).toBe(findTrackById(project, 't-b-opacity')) // untouched track keeps identity
    expectValid(next)
  })

  it('a keyframe exactly at the new end is kept', () => {
    const next = unwrap(setDuration(project, 1000, { deleteKeyframesAfter: true }))
    expect(ids(next, 't-a-x')).toEqual(['k1', 'k2'])
  })

  it('a track that loses ALL its keyframes is removed and its value is kept in the element', () => {
    const next = unwrap(setDuration(project, 400, { deleteKeyframesAfter: true }))
    expect(findTrackById(next, 't-b-opacity')).toBeUndefined() // its only keyframe was at 500
    expect(next.elements.find((e) => e.id === 'b')!.opacity).toBe(1) // that keyframe's value
    expect(ids(next, 't-a-x')).toEqual(['k1'])
    expectValid(next)
    // A track whose first keyframe is beyond the new end held that first value across the whole visible animation.
    const moved = unwrap(moveKeyframe(unwrap(setKeyframeValue(project, 't-b-opacity', 'k4', 0.3)), 't-b-opacity', 'k4', 4000))
    const cut = unwrap(setDuration(moved, 1000, { deleteKeyframesAfter: true }))
    expect(cut.elements.find((e) => e.id === 'b')!.opacity).toBe(0.3)
  })

  it('lengthening with the flag does not delete anything', () => {
    expect(unwrap(setDuration(project, 6000, { deleteKeyframesAfter: true })).animation.tracks).toBe(project.animation.tracks)
  })

  it('the same duration is not a change', () => {
    expect(unwrap(setDuration(project, 5000))).toBe(project)
  })

  it('accepts the shortest and the longest duration', () => {
    const empty = unwrap(setDuration(unwrap(setDuration(project, LIMITS.duration.max)), LIMITS.duration.min, { deleteKeyframesAfter: true }))
    expect(empty.animation.durationMs).toBe(100)
    expectValid(empty)
    expect(setDuration(project, LIMITS.duration.max).ok).toBe(true)
  })

  it.each([
    ['below the minimum', 99],
    ['above the maximum', 600_001],
    ['a fraction', 1000.5],
    ['zero', 0],
    ['negative', -5],
    ['text', '5000'],
    ['NaN', Number.NaN],
    ['missing', undefined],
  ])('refuses a duration that is %s', (_label, value) => {
    expect(setDuration(project, value).ok).toBe(false)
  })

  it('does not modify its input', () => {
    const snapshot = structuredClone(project)
    setDuration(project, 400, { deleteKeyframesAfter: true })
    expect(project).toEqual(snapshot)
  })
})

describe('setDuration keeps what the user sees (regression)', () => {
  /**
   * A test-local reference for the approved semantics, so this test can say what "the value does not change"
   * means before the real engine exists (Checkpoint 2): a property WITHOUT a track shows the element's own
   * stored value; a property WITH a track shows the first keyframe's value before the first keyframe, the last
   * keyframe's value after the last one, and a straight line between two keyframes (these tests use linear
   * easing only). Checkpoint 2 can swap this for the real `evaluateTrack`.
   */
  function valueAt(project: MotionProject, elementId: string, property: AnimatableProperty, time: number): number {
    const track = findTrack(project, elementId, property)
    if (!track) return project.elements.find((element) => element.id === elementId)![property]
    const keyframes = track.keyframes
    const first = keyframes[0]!
    const last = keyframes[keyframes.length - 1]!
    if (time <= first.time) return first.value
    if (time >= last.time) return last.value
    const after = keyframes.findIndex((keyframe) => keyframe.time >= time)
    const a = keyframes[after - 1]!
    const b = keyframes[after]!
    return a.value + ((b.value - a.value) * (time - a.time)) / (b.time - a.time)
  }

  const properties: AnimatableProperty[] = ['x', 'y', 'rotation', 'scale', 'opacity']
  /** Element "a" has a track on every property, each starting AFTER 2000 ms, and a stored value unlike any keyframe value. */
  function lateStart(): MotionProject {
    let project = animatedProject()
    project = unwrap(deleteTrack(project, 't-a-x')) // start from a clean element a
    project = unwrap(updateElementInProject(project, 'a', { x: 11, y: 22, rotation: 33, scale: 4, opacity: 0.5 }))
    const first: Record<AnimatableProperty, number> = { x: 700, y: -250, rotation: 90, scale: 2.5, opacity: 0.2 }
    for (const property of properties) {
      project = unwrap(addKeyframe(project, { elementId: 'a', property, time: 3000, value: first[property], easing: 'linear' }))
      project = unwrap(addKeyframe(project, { elementId: 'a', property, time: 4000, value: first[property] === 700 ? 800 : first[property] / 2, easing: 'linear' }))
    }
    return project
  }

  it('a track that loses ALL its keyframes shows exactly the same value at every moment of the remaining timeline', () => {
    const before = lateStart()
    const after = unwrap(setDuration(before, 2000, { deleteKeyframesAfter: true }))
    expect(after.animation.tracks.filter((track) => track.elementId === 'a')).toEqual([]) // the tracks really are gone
    for (const property of properties) {
      for (let time = 0; time <= 2000; time += 25) {
        expect(valueAt(after, 'a', property, time), `${property} at ${time} ms`).toBe(valueAt(before, 'a', property, time))
      }
    }
    // ...and what it shows is the first keyframe's value, not the element's old stored value (the failure this guards against).
    expect(after.elements.find((e) => e.id === 'a')).toMatchObject({ x: 700, y: -250, rotation: 90, scale: 2.5, opacity: 0.2 })
    expectValid(after)
  })

  it('does the same when the first keyframe is just past the new end, and for the hold easing', () => {
    let before = lateStart()
    before = unwrap(setKeyframeEasing(before, findTrack(before, 'a', 'x')!.id, findTrack(before, 'a', 'x')!.keyframes[0]!.id, 'hold'))
    const after = unwrap(setDuration(before, 2999, { deleteKeyframesAfter: true })) // 3000 is the first keyframe: just past the end
    for (let time = 0; time <= 2999; time += 37) {
      for (const property of properties) expect(valueAt(after, 'a', property, time), `${property} at ${time} ms`).toBe(valueAt(before, 'a', property, time))
    }
  })

  it('a keyframe exactly AT the new end keeps the whole visible timeline identical', () => {
    const before = animatedProject() // a.x: 0 -> 100, 1000 -> 300, 2000 -> 200
    const after = unwrap(setDuration(before, 2000, { deleteKeyframesAfter: true }))
    expect(after.animation.tracks).toBe(before.animation.tracks) // nothing was deleted
    for (let time = 0; time <= 2000; time += 20) expect(valueAt(after, 'a', 'x', time)).toBe(valueAt(before, 'a', 'x', time))
  })

  it("a track that keeps some keyframes is unchanged up to its last kept keyframe, and holds that keyframe's value after it", () => {
    const before = animatedProject() // a.x: 0 -> 100, 1000 -> 300, 2000 -> 200
    const after = unwrap(setDuration(before, 1500, { deleteKeyframesAfter: true }))
    for (let time = 0; time <= 1000; time += 20) expect(valueAt(after, 'a', 'x', time), `x at ${time} ms`).toBe(valueAt(before, 'a', 'x', time))
    // The documented consequence: the segment from 1000 to 2000 crossed the new end, and its far end was deleted,
    // so inside the remaining part of it the value is held at 300 instead of travelling on towards 200.
    expect(valueAt(before, 'a', 'x', 1500)).toBe(250)
    expect(valueAt(after, 'a', 'x', 1500)).toBe(300)
    expect(valueAt(after, 'a', 'x', 1000)).toBe(300)
  })

  it('other elements and properties are untouched by a duration change', () => {
    const before = lateStart()
    const after = unwrap(setDuration(before, 2000, { deleteKeyframesAfter: true }))
    expect(findTrack(after, 'b', 'opacity')).toBe(findTrack(before, 'b', 'opacity'))
    expect(after.elements.find((e) => e.id === 'b')).toBe(before.elements.find((e) => e.id === 'b'))
  })
})

describe('applyElementEditAtTime (auto-key)', () => {
  const project = animatedProject() // a.x is animated; a.y, a.rotation, a.width... are not

  it('turns an edit of an ANIMATED property into a keyframe at that time and leaves the base value alone', () => {
    const next = unwrap(applyElementEditAtTime(project, 'a', { x: 640 }, 1500))
    expect(findKeyframeAt(findTrackById(next, 't-a-x')!, 1500)?.value).toBe(640)
    expect(next.elements.find((e) => e.id === 'a')!.x).toBe(project.elements.find((e) => e.id === 'a')!.x)
    expectValid(next)
  })

  it('updates the keyframe when one is already at that time', () => {
    const next = unwrap(applyElementEditAtTime(project, 'a', { x: 1 }, 1000))
    expect(ids(next, 't-a-x')).toEqual(['k1', 'k2', 'k3'])
    expect(findTrackById(next, 't-a-x')!.keyframes[1]!.value).toBe(1)
  })

  it('edits properties WITHOUT a track as ordinary base edits', () => {
    const next = unwrap(applyElementEditAtTime(project, 'a', { y: 5, width: 77, name: '  Hero ', style: { fontSize: 20 } }, 1500))
    const a = next.elements.find((e) => e.id === 'a')!
    expect([a.y, a.width, a.name, a.style.fontSize]).toEqual([5, 77, 'Hero', 20])
    expect(next.animation).toBe(project.animation)
  })

  it('splits a mixed patch: animated keys become keyframes, the rest are base edits', () => {
    const next = unwrap(applyElementEditAtTime(project, 'a', { x: 10, y: 20, width: 30 }, 0))
    const a = next.elements.find((e) => e.id === 'a')!
    expect([a.y, a.width]).toEqual([20, 30])
    expect(findTrackById(next, 't-a-x')!.keyframes[0]!.value).toBe(10)
    expect(a.x).toBe(project.elements.find((e) => e.id === 'a')!.x)
    expectValid(next)
  })

  it('creates NO track: an unanimated property stays a base value (the editing model: animated properties only)', () => {
    const next = unwrap(applyElementEditAtTime(project, 'a', { rotation: 90 }, 1500))
    expect(findTrack(next, 'a', 'rotation')).toBeUndefined()
    expect(next.elements.find((e) => e.id === 'a')!.rotation).toBe(90)
  })

  it('is all or nothing: if the keyframe part fails, the base part is not applied either', () => {
    const result = applyElementEditAtTime(project, 'a', { width: 300, x: 5 }, 9999) // 9999 ms is past the end
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/Time must be between 0 and 5000 ms/) })
  })

  it('refuses unknown keys, bad values, a missing element and a keyframe time out of range', () => {
    expect(applyElementEditAtTime(project, 'a', { id: 'z' }, 0).ok).toBe(false)
    expect(applyElementEditAtTime(project, 'a', { banana: 1 }, 0).ok).toBe(false)
    expect(applyElementEditAtTime(project, 'a', { x: 99_999 }, 0).ok).toBe(false)
    expect(applyElementEditAtTime(project, 'a', { scale: 0 }, 0).ok).toBe(false)
    expect(applyElementEditAtTime(project, 'ghost', { x: 1 }, 0)).toEqual({ ok: false, error: 'Element "ghost" not found' })
    expect(applyElementEditAtTime(project, 'a', { x: 1 }, -5).ok).toBe(false)
    expect(applyElementEditAtTime(project, 'a', { x: 1 }, 'soon').ok).toBe(false)
  })

  it('an empty patch, or one with only undefined values, is not a change', () => {
    expect(unwrap(applyElementEditAtTime(project, 'a', {}, 0))).toBe(project)
    expect(unwrap(applyElementEditAtTime(project, 'a', { x: undefined }, 0))).toBe(project)
  })

  it('the time only matters when a keyframe is made (a pure base edit works with any time)', () => {
    expect(applyElementEditAtTime(project, 'a', { y: 3 }, 99_999).ok).toBe(true)
  })

  it('an edit that changes nothing is not a change', () => {
    expect(unwrap(applyElementEditAtTime(project, 'a', { x: 300 }, 1000))).toBe(project) // k2 already holds 300
  })

  it('does not modify its input', () => {
    const snapshot = structuredClone(project)
    applyElementEditAtTime(project, 'a', { x: 10, y: 20 }, 1234)
    expect(project).toEqual(snapshot)
  })
})

describe('deleting an element removes its tracks (in the same step)', () => {
  const project = animatedProject()

  it('removes the element and only its tracks', () => {
    const next = unwrap(removeElementFromProject(project, 'a'))
    expect(next.elements.map((e) => e.id)).toEqual(['b'])
    expect(next.animation.tracks.map((t) => t.id)).toEqual(['t-b-opacity'])
    expect(findTrackById(next, 't-b-opacity')).toBe(findTrackById(project, 't-b-opacity'))
    expectValid(next)
  })

  it('removes every track of an element that has several', () => {
    const many = unwrap(addKeyframe(unwrap(addKeyframe(project, { elementId: 'a', property: 'y', time: 0, value: 1 })), { elementId: 'a', property: 'scale', time: 0, value: 2 }))
    expect(many.animation.tracks).toHaveLength(4)
    const next = unwrap(removeElementFromProject(many, 'a'))
    expect(next.animation.tracks.map((t) => t.elementId)).toEqual(['b'])
    expectValid(next)
  })

  it('an element with no tracks leaves the animation object untouched', () => {
    const plain = unwrap(removeElementFromProject(unwrap(addKeyframe(project, { elementId: 'a', property: 'y', time: 0, value: 1 })), 'b'))
    expect(plain.animation.tracks.map((t) => t.elementId)).toEqual(['a', 'a'])
    const noTracks = animatedProject()
    const bare = unwrap(removeElementFromProject(unwrap(deleteTrack(noTracks, 't-b-opacity')), 'b'))
    expect(bare.animation.tracks.map((t) => t.id)).toEqual(['t-a-x'])
  })

  it('refuses a missing element and changes nothing', () => {
    expect(removeElementFromProject(project, 'ghost')).toEqual({ ok: false, error: 'Element "ghost" not found' })
  })

  it('the original project still holds both the element and its tracks (so undo restores both together)', () => {
    unwrap(removeElementFromProject(project, 'a'))
    expect(project.elements).toHaveLength(2)
    expect(project.animation.tracks).toHaveLength(2)
  })
})
