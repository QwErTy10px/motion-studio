/**
 * How big can a legal project be, and does it always fit the import limit?
 *
 * Why it matters: a project the editor can hold must always be exportable AND importable again. If a legal
 * project could be larger than `MAX_IMPORT_CHARACTERS`, the schema's limits and the import limit would
 * contradict each other, and a person could lose the ability to move their own work.
 *
 * THIS FILE SEPARATES TWO KINDS OF EVIDENCE, because they prove different things.
 *
 *   1. MEASURED FIXTURES. Real projects built to be as large as we can make them (every limit at its maximum, the most
 *      expensive characters and the longest number forms), run through the real parser and the real serializer, and
 *      measured. A measurement shows that THESE projects fit. It does not prove that nothing bigger exists: someone
 *      could have missed a more expensive character or a bigger shape.
 *
 *   2. A COMPUTED UPPER BOUND. The same project shape with every value replaced by the LARGEST token the format can
 *      ever write for that field, serialized by the same serializer. Every legal project is, field for field, no
 *      larger than that, so its size is at most the bound. The facts the argument rests on are checked below (the
 *      longest number JSON can write, the most bytes one character can cost, the id alphabet). The bound is not a
 *      legal project (its numbers are out of range); it only has to be at least as large as any legal one.
 *
 * Both are measured in UTF-8 BYTES (what a file on disk and the browser's size check count) as well as in
 * characters (what the domain's check counts).
 */
import { describe, expect, it } from 'vitest'
import { unwrap } from '../testing/unwrap'
import { ID_MAX_LENGTH, isValidId, PROJECT_ID_MAX_LENGTH } from './ids'
import { MAX_IMPORT_CHARACTERS, importProjectJson, parseProject, parseProjectJson, serializeProject } from './projectJson'
import { createEmptyProject } from './projectOperations'
import { ANIMATABLE_PROPERTY_LIMITS, canvasElementSchema, LIMITS } from './schema'
import { ANIMATABLE_PROPERTIES, type AnimatableProperty, type EasingName } from './types'

const utf8Bytes = (text: string) => new TextEncoder().encode(text).length

/** A control character is written as "\u0001": six bytes for one character, the most expensive thing JSON does to a character. */
const CONTROL = '\u0001'

/** The longest text a JavaScript number can be written as, and the number that has it. */
const LONGEST_NUMBER = -Number.MAX_VALUE
const LONGEST_NUMBER_LENGTH = 24 // "-1.7976931348623157e+308"

/**
 * The number inside [min, max] whose JSON text is longest. A deterministic search (a golden-ratio sweep) plus the
 * tiny-exponent forms such as 1.2345678901234567e-300, which are legal values for any range that includes them.
 */
function longestNumberIn(min: number, max: number): number {
  let best = min
  const consider = (value: number) => {
    if (value >= min && value <= max && JSON.stringify(value).length > JSON.stringify(best).length) best = value
  }
  // Built from text: a literal with 17 digits trips the precision lint rule, and the digits are the point.
  consider(Number('-1.2345678901234567e-300'))
  consider(Number('1.2345678901234567e-300'))
  for (let step = 1; step <= 4000; step++) consider(min + (max - min) * ((step * 0.6180339887498949) % 1))
  return best
}

/** An id of the most expensive legal length. Every id character is 1 byte, so the alphabet has no worse choice. */
const longId = (prefix: string) => prefix.padEnd(ID_MAX_LENGTH, 'x')

interface Fixture {
  /** What the name and text of every element are made of. */
  text: (units: number) => string
  projectName: string
  projectId: string
}

const worstCaseNumbers = {
  position: longestNumberIn(LIMITS.position.min, LIMITS.position.max),
  size: longestNumberIn(LIMITS.size.min, LIMITS.size.max),
  rotation: longestNumberIn(LIMITS.rotation.min, LIMITS.rotation.max),
  opacity: longestNumberIn(LIMITS.opacity.min, LIMITS.opacity.max),
  scale: longestNumberIn(LIMITS.scale.min, LIMITS.scale.max),
  borderRadius: longestNumberIn(LIMITS.borderRadius.min, LIMITS.borderRadius.max),
  fontSize: longestNumberIn(LIMITS.fontSize.min, LIMITS.fontSize.max),
}

/** The longest-to-write value for a keyframe of each property (found once: the search is slow). */
const worstKeyframeValue = Object.fromEntries(
  ANIMATABLE_PROPERTIES.map((property) => [property, longestNumberIn(ANIMATABLE_PROPERTY_LIMITS[property].min, ANIMATABLE_PROPERTY_LIMITS[property].max)]),
) as Record<AnimatableProperty, number>

/** Builds the largest project we can make for the given kind of text. Not proof of a maximum: see the header. */
function fixture({ text, projectName, projectId }: Fixture) {
  const n = worstCaseNumbers
  const elements = Array.from({ length: LIMITS.elements.maxCount }, (_, i) => ({
    id: longId(`e${String(i).padStart(4, '0')}-`),
    type: 'text' as const,
    name: text(LIMITS.name.maxLength),
    x: n.position,
    y: n.position,
    width: n.size,
    height: n.size,
    rotation: n.rotation,
    opacity: n.opacity,
    scale: n.scale,
    text: text(LIMITS.text.maxLength),
    // `transparent` is the longest colour value, and both colour fields accept it.
    style: { backgroundColor: 'transparent', color: 'transparent', borderRadius: n.borderRadius, fontSize: n.fontSize, fontWeight: 900 },
  }))

  // Every element has a track for all 5 properties (5000 tracks, the most there can be), sharing the 20 000 keyframes
  // (4 each). Many short tracks cost more than a few long ones, because each track repeats its two ids and property.
  const keyframesPerTrack = LIMITS.keyframes.maxPerProject / (LIMITS.elements.maxCount * ANIMATABLE_PROPERTIES.length)
  const valueFor = (property: AnimatableProperty) => worstKeyframeValue[property]
  const tracks = elements.flatMap((element, e) =>
    ANIMATABLE_PROPERTIES.map((property, p) => ({
      id: longId(`t${e}-${p}-`),
      elementId: element.id,
      property,
      keyframes: Array.from({ length: keyframesPerTrack }, (_, k) => ({
        id: longId(`k${e}-${p}-${k}-`),
        time: LIMITS.duration.max - keyframesPerTrack + 1 + k,
        value: valueFor(property),
        easing: 'easeInOut' as EasingName,
      })),
    })),
  )

  return {
    schemaVersion: 2,
    id: projectId,
    name: projectName,
    canvas: { width: n.size, height: n.size, backgroundColor: 'transparent' },
    elements,
    animation: { durationMs: LIMITS.duration.max, tracks },
  }
}

/** Parses a fixture with the real gate, serializes it with the real serializer and measures the result. */
function measure(input: unknown) {
  const project = unwrap(parseProject(input))
  const json = serializeProject(project)
  return { project, json, characters: json.length, bytes: utf8Bytes(json) }
}

// ── 1. Measured fixtures ──────────────────────────────────────────────────────────────────

const ASCII_WORST = fixture({ text: (units) => CONTROL.repeat(units), projectName: CONTROL.repeat(LIMITS.name.maxLength), projectId: CONTROL.repeat(PROJECT_ID_MAX_LENGTH) })
/** Emoji (4 bytes per 2 units), CJK (3 bytes per unit), accented and Arabic letters (2 bytes per unit): realistic Unicode, written as it is. */
const UNICODE_WORST = fixture({
  text: (units) => '😀字ñ؏'.repeat(Math.ceil(units / 5)).slice(0, units),
  projectName: '项目😀Бig'.repeat(20).slice(0, LIMITS.name.maxLength),
  projectId: '项目😀'.repeat(PROJECT_ID_MAX_LENGTH).slice(0, PROJECT_ID_MAX_LENGTH),
})

describe('measured worst-case fixtures (they show these projects fit; they are not a proof of a maximum)', () => {
  it('the fixtures are really at every limit: elements, tracks, keyframes, id length, name and text length, duration', () => {
    const { project } = measure(ASCII_WORST)
    expect(project.elements).toHaveLength(LIMITS.elements.maxCount)
    expect(project.animation.tracks).toHaveLength(LIMITS.elements.maxCount * ANIMATABLE_PROPERTIES.length)
    expect(project.animation.tracks.reduce((total, track) => total + track.keyframes.length, 0)).toBe(LIMITS.keyframes.maxPerProject)
    expect(project.animation.durationMs).toBe(LIMITS.duration.max)
    expect(project.id).toHaveLength(PROJECT_ID_MAX_LENGTH)
    expect(project.elements[0]!.id).toHaveLength(ID_MAX_LENGTH)
    expect(project.animation.tracks[0]!.id).toHaveLength(ID_MAX_LENGTH)
    expect(project.animation.tracks[0]!.keyframes[0]!.id).toHaveLength(ID_MAX_LENGTH)
    expect(project.elements[0]!.name).toHaveLength(LIMITS.name.maxLength)
    expect(project.elements[0]!.text).toHaveLength(LIMITS.text.maxLength)
    // One more of anything is refused, so the fixture cannot be extended.
    const oneMoreKeyframe = structuredClone(ASCII_WORST)
    oneMoreKeyframe.animation.tracks[0]!.keyframes.push({ id: 'extra', time: 1, value: 0, easing: 'linear' })
    expect(parseProject(oneMoreKeyframe).ok).toBe(false)
    const oneMoreElement = structuredClone(ASCII_WORST)
    oneMoreElement.elements.push({ ...oneMoreElement.elements[0]!, id: 'one-more' })
    expect(parseProject(oneMoreElement).ok).toBe(false)
  })

  it('uses the longest number forms: a tiny exponent for positions, rotation and opacity, and the longest decimals for the rest', () => {
    const n = worstCaseNumbers
    expect(JSON.stringify(n.position)).toHaveLength(24) // -1.2345678901234568e-300
    expect(JSON.stringify(n.rotation)).toHaveLength(24)
    expect(JSON.stringify(n.opacity)).toHaveLength(23) // 1.2345678901234568e-300
    expect(JSON.stringify(n.borderRadius)).toHaveLength(23)
    for (const value of [n.size, n.scale, n.fontSize]) expect(JSON.stringify(value).length).toBeGreaterThanOrEqual(17)
  })

  it('every element, track and keyframe id is 48 characters of the allowed alphabet, so it is written as exactly 50 bytes with its quotes', () => {
    const { json } = measure(ASCII_WORST)
    const ids = [...json.matchAll(/"(?:id|elementId)": "([^"]*)"/g)].map((match) => match[1]!)
    const [projectId, ...others] = ids // the project id is the first one written
    // 1000 element ids + 5000 track ids + 5000 element references + 20000 keyframe ids
    expect(others).toHaveLength(1000 + 5000 + 5000 + 20_000)
    for (const id of others) expect(id).toHaveLength(ID_MAX_LENGTH)
    expect(projectId).toHaveLength(PROJECT_ID_MAX_LENGTH * 6) // 128 control characters, each written as \u0001
  })

  it('ASCII worst case (control characters, longest numbers, 128-unit project id): fits in characters AND in UTF-8 bytes, and imports back unchanged', () => {
    const { project, json, characters, bytes } = measure(ASCII_WORST)
    expect(json).toBe(JSON.stringify(project, null, 2)) // the serializer is plain indented JSON: nothing else is added
    expect(characters, `characters: ${characters}`).toBeLessThan(MAX_IMPORT_CHARACTERS)
    expect(bytes, `bytes: ${bytes}`).toBeLessThan(MAX_IMPORT_CHARACTERS)
    expect(bytes).toBe(characters) // all ASCII once escaped: bytes and characters agree
    const imported = unwrap(importProjectJson(json))
    expect({ ...imported, id: project.id }).toEqual(project)
    expect(unwrap(parseProjectJson(json))).toEqual(project)
  })

  it('Unicode worst case (emoji, CJK, accented and Arabic letters in every name, text and the project name and id): fits in UTF-8 bytes, and the text survives', () => {
    const { project, json, characters, bytes } = measure(UNICODE_WORST)
    expect(bytes, `bytes: ${bytes}`).toBeLessThan(MAX_IMPORT_CHARACTERS)
    expect(bytes, 'UTF-8 uses more bytes than characters here').toBeGreaterThan(characters)
    const imported = unwrap(importProjectJson(json))
    expect(imported.elements[999]!.text).toBe(project.elements[999]!.text)
    expect(imported.elements[999]!.name).toBe(project.elements[999]!.name)
    expect(imported.name).toBe(project.name)
  })

  it('a typical large project (1000 ordinary elements, 5 seconds of animation) is far below the limit', () => {
    const typical = { ...createEmptyProject({ id: 'typical' }), elements: ASCII_WORST.elements.map((element) => ({ ...element, name: 'Rectangle', text: 'Text', x: 100, y: 100, width: 200, height: 100, rotation: 0, opacity: 1, scale: 1, style: { ...element.style, backgroundColor: '#6366f1' } })) }
    expect(measure(typical).bytes).toBeLessThan(MAX_IMPORT_CHARACTERS / 10)
  })
})

// ── 2. The computed upper bound ───────────────────────────────────────────────────────────

/**
 * The project shape with every value replaced by the largest token the format can write for it:
 *   - a string of N UTF-16 units: at most N times 6 bytes (see the exhaustive check below), so name, text and the
 *     project name and id are N control characters;
 *   - an id (element, track, keyframe, element reference): `ID_MAX_LENGTH` characters of 1 byte each;
 *   - a word from a fixed list: the longest word of the list (`rectangle`, `rotation`, `easeInOut`, `transparent`);
 *   - a number that can have decimals: 24 characters, the longest a JavaScript number is ever written;
 *   - a whole number: its largest legal value (600000 for times, 900 for a font weight, 2 for the version).
 * The shape is the largest one: 1000 elements, 5000 tracks, 20 000 keyframes, text on every element.
 */
function upperBoundJson(): string {
  const control = (units: number) => CONTROL.repeat(units)
  const id = 'x'.repeat(ID_MAX_LENGTH)
  const element = {
    id,
    type: 'rectangle',
    name: control(LIMITS.name.maxLength),
    x: LONGEST_NUMBER,
    y: LONGEST_NUMBER,
    width: LONGEST_NUMBER,
    height: LONGEST_NUMBER,
    rotation: LONGEST_NUMBER,
    opacity: LONGEST_NUMBER,
    scale: LONGEST_NUMBER,
    text: control(LIMITS.text.maxLength),
    style: { backgroundColor: 'transparent', color: 'transparent', borderRadius: LONGEST_NUMBER, fontSize: LONGEST_NUMBER, fontWeight: 900 },
  }
  const keyframe = { id, time: LIMITS.duration.max, value: LONGEST_NUMBER, easing: 'easeInOut' }
  const track = {
    id,
    elementId: id,
    property: 'rotation',
    keyframes: Array.from({ length: LIMITS.keyframes.maxPerProject / (LIMITS.elements.maxCount * ANIMATABLE_PROPERTIES.length) }, () => keyframe),
  }
  return JSON.stringify(
    {
      schemaVersion: 2,
      id: control(PROJECT_ID_MAX_LENGTH),
      name: control(LIMITS.name.maxLength),
      canvas: { width: LONGEST_NUMBER, height: LONGEST_NUMBER, backgroundColor: 'transparent' },
      elements: Array.from({ length: LIMITS.elements.maxCount }, () => element),
      animation: { durationMs: LIMITS.duration.max, tracks: Array.from({ length: LIMITS.elements.maxCount * ANIMATABLE_PROPERTIES.length }, () => track) },
    },
    null,
    2,
  )
}

describe('the computed upper bound (every legal project is at most this big)', () => {
  it('the facts it rests on: no number is written longer than 24 characters', () => {
    expect(JSON.stringify(LONGEST_NUMBER)).toHaveLength(LONGEST_NUMBER_LENGTH)
    for (const value of [Number.MAX_VALUE, -Number.MAX_VALUE, Number.MIN_VALUE, -Number.MIN_VALUE, Number.EPSILON, 0.1 + 0.2, -(0.1 + 0.2), 1 / 3, -1 / 3, 1e21, -1e21, 1e-7, Number('-1.2345678901234567e-300'), Number('123456789.12345678'), Number('-9999.123456789012')]) {
      expect(JSON.stringify(value).length, String(value)).toBeLessThanOrEqual(LONGEST_NUMBER_LENGTH)
    }
    for (const value of Object.values(worstCaseNumbers)) expect(JSON.stringify(value).length).toBeLessThanOrEqual(LONGEST_NUMBER_LENGTH)
  })

  it('the facts it rests on: no single character costs more than 6 bytes once written as JSON (checked for every UTF-16 unit)', () => {
    let most = 0
    for (let unit = 0; unit <= 0xffff; unit++) {
      const written = JSON.stringify(String.fromCharCode(unit)).slice(1, -1) // without the quotes
      most = Math.max(most, utf8Bytes(written))
    }
    expect(most).toBe(6) // a control character, or a lone surrogate, written as \uXXXX
    // A valid pair of units (an emoji) is written as it is: 4 bytes for 2 units, 2 per unit. Always below 6.
    expect(utf8Bytes(JSON.stringify('😀').slice(1, -1)) / 2).toBeLessThan(6)
  })

  it('the facts it rests on: an id character is exactly 1 byte, written as it is, and nothing outside the alphabet is allowed', () => {
    const alphabet = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._:-']
    for (const character of alphabet) {
      expect(JSON.stringify(character)).toBe(`"${character}"`)
      expect(utf8Bytes(character)).toBe(1)
    }
    // Every UTF-16 unit that is not in the alphabet is refused as part of an id (the fast rule, for all 65 536 units)...
    const wrong: string[] = [] // collected, then asserted once: 65 536 separate assertions would take half a minute
    for (let unit = 0; unit <= 0xffff; unit++) {
      const character = String.fromCharCode(unit)
      if (isValidId(`a${character}b`) !== alphabet.includes(character)) wrong.push(`U+${unit.toString(16)}`)
    }
    expect(wrong).toEqual([])
    // ...and the real schema agrees with that rule for all of ASCII and for representative characters beyond it
    // (checked one by one: the schema builds a long error message for each refusal, which is too slow for all 65 536).
    const element = fixture({ text: (units) => 'a'.repeat(units), projectName: 'p', projectId: 'p' }).elements[0]!
    expect(canvasElementSchema.safeParse(element).success).toBe(true)
    const sample = [...Array.from({ length: 128 }, (_, code) => String.fromCharCode(code)), 'é', '字', '😀', '\u2028', '\u00a0', '\ud800', '\uffff', 'Ａ']
    for (const character of sample) {
      expect(canvasElementSchema.safeParse({ ...element, id: `a${character}b` }).success, `U+${character.charCodeAt(0).toString(16)}`).toBe(alphabet.includes(character))
    }
  })

  it('every legal project is at most this big, and the bound is below the import limit, in characters and in bytes', () => {
    const json = upperBoundJson()
    const characters = json.length
    const bytes = utf8Bytes(json)
    expect(characters, `bound in characters: ${characters}`).toBeLessThan(MAX_IMPORT_CHARACTERS)
    expect(bytes, `bound in bytes: ${bytes}`).toBeLessThan(MAX_IMPORT_CHARACTERS)
  })

  it('the bound is not below any measured fixture (a check that the bound really is the larger)', () => {
    const bound = utf8Bytes(upperBoundJson())
    expect(measure(ASCII_WORST).bytes).toBeLessThanOrEqual(bound)
    expect(measure(UNICODE_WORST).bytes).toBeLessThanOrEqual(bound)
  })

  it('reports the sizes (so a change that moves them is visible in the test output)', () => {
    const ascii = measure(ASCII_WORST)
    const unicode = measure(UNICODE_WORST)
    const bound = utf8Bytes(upperBoundJson())
    const megabytes = (value: number) => `${(value / 1_000_000).toFixed(3)} MB`
    // Not an assertion about the numbers themselves: the assertions are the limits above.
    console.info(`PROJECT SIZE | measured ASCII worst case ${ascii.bytes} bytes (${megabytes(ascii.bytes)}) | measured Unicode worst case ${unicode.bytes} bytes (${megabytes(unicode.bytes)}) | computed upper bound ${bound} bytes (${megabytes(bound)}) | import limit ${MAX_IMPORT_CHARACTERS}`)
    expect(bound).toBeGreaterThan(ascii.bytes - 1)
  })
})

// ── 3. The limit itself ───────────────────────────────────────────────────────────────────

describe('the import limit itself', () => {
  const small = serializeProject(createEmptyProject({ id: 'small', name: 'Small' }))

  it('a file of exactly the limit is accepted, and one character more is refused before it is read', () => {
    const exactly = small + ' '.repeat(MAX_IMPORT_CHARACTERS - small.length) // trailing spaces are valid JSON
    expect(exactly).toHaveLength(MAX_IMPORT_CHARACTERS)
    expect(importProjectJson(exactly).ok).toBe(true)
    expect(importProjectJson(exactly + ' ')).toMatchObject({ ok: false, error: 'The file is too large (the limit is 10 MB)' })
  })

  it('the limit is 10 MB, as approved', () => {
    expect(MAX_IMPORT_CHARACTERS).toBe(10_000_000)
  })
})
