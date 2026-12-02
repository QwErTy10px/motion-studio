/**
 * The id rules: what an element, track, keyframe or project id may be, and the replacement ids the version 1 to 2
 * migration invents for ids that version 2 would refuse. (How migration USES them is in migrations.test.ts.)
 */
import { describe, expect, it } from 'vitest'
import { animatedProject } from '../testing/animatedProject'
import { unwrap } from '../testing/unwrap'
import { ID_MAX_LENGTH, PROJECT_ID_MAX_LENGTH, isValidId, replacementId } from './ids'
import { parseProject, parseProjectJson, serializeProject } from './projectJson'
import { addElementToProject, createEmptyProject } from './projectOperations'
import { createElement } from './elementFactory'
import { LIMITS } from './schema'

const ALPHABET = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._:-']

type Data = {
  id: unknown
  name: unknown
  elements: Record<string, unknown>[]
  animation: { tracks: { id: unknown; elementId: unknown; keyframes: Record<string, unknown>[] }[] } & Record<string, unknown>
} & Record<string, unknown>
const data = (): Data => JSON.parse(JSON.stringify(animatedProject())) as Data

describe('isValidId', () => {
  it('accepts every character of the alphabet, alone and mixed', () => {
    for (const character of ALPHABET) expect(isValidId(character), character).toBe(true)
    expect(isValidId(ALPHABET.join('').slice(0, 48))).toBe(true) // the whole alphabet is 66 characters: more than an id may hold, so in two parts
    expect(isValidId(ALPHABET.join('').slice(18))).toBe(true)
    expect(isValidId('a.b_c:d-e')).toBe(true)
  })

  it('accepts a UUID, a short id, and ids that only look odd', () => {
    expect(isValidId(crypto.randomUUID())).toBe(true)
    expect(isValidId('a')).toBe(true)
    expect(isValidId('.')).toBe(true)
    expect(isValidId('-')).toBe(true)
    expect(isValidId('0')).toBe(true)
    expect(isValidId('hero:title.v2_final')).toBe(true)
  })

  it('has the length limits right at the edges: 1 to 48 characters', () => {
    expect(ID_MAX_LENGTH).toBe(48)
    expect(isValidId('')).toBe(false)
    expect(isValidId('x'.repeat(48))).toBe(true)
    expect(isValidId('x'.repeat(49))).toBe(false)
  })

  it.each([
    ['a space', 'a b'],
    ['a slash', 'a/b'],
    ['a backslash', 'a\\b'],
    ['a double quote', 'a"b'],
    ['an apostrophe', "a'b"],
    ['a control character', 'a\u0001b'],
    ['a newline', 'a\nb'],
    ['a tab', 'a\tb'],
    ['a NUL character', 'a\u0000b'],
    ['an accented letter', 'café'],
    ['a CJK character', '图层1'],
    ['an emoji', 'a😀'],
    ['a lone surrogate', 'a\ud800b'],
    ['a non-breaking space', 'a b'],
    ['a line separator', 'a b'],
    ['a full-width letter', 'Ａ'],
    ['a plus sign', 'a+b'],
    ['an at sign', 'a@b'],
    ['a hash', 'a#b'],
    ['an equals sign', 'a=b'],
    ['a comma', 'a,b'],
    ['a bracket', 'a[0]'],
  ])('refuses %s', (_label, id) => {
    expect(isValidId(id)).toBe(false)
  })

  it('refuses things that are not text', () => {
    for (const value of [undefined, null, 5, {}, [], true, ['a']]) expect(isValidId(value)).toBe(false)
  })
})

describe('the id rule in the schema (element, track and keyframe ids, and element references)', () => {
  /** Puts `id` in the place being tested, keeping the project consistent. */
  const where: [string, (id: string) => Data][] = [
    [
      'an element id (and the track references that follow it)',
      (id) => {
        const input = data()
        input.elements[0]!.id = id
        input.animation.tracks[0]!.elementId = id
        return input
      },
    ],
    [
      'a track id',
      (id) => {
        const input = data()
        input.animation.tracks[0]!.id = id
        return input
      },
    ],
    [
      'a keyframe id',
      (id) => {
        const input = data()
        input.animation.tracks[0]!.keyframes[0]!.id = id
        return input
      },
    ],
  ]

  it.each(where)('%s accepts the longest legal id and the whole alphabet', (_label, put) => {
    expect(parseProject(put('x'.repeat(ID_MAX_LENGTH))).ok).toBe(true)
    expect(parseProject(put(ALPHABET.join('').slice(0, ID_MAX_LENGTH))).ok).toBe(true)
    expect(parseProject(put(crypto.randomUUID())).ok).toBe(true)
  })

  it.each(where)('%s refuses an id that is too long, empty, or outside the alphabet, with a message that says which rule', (_label, put) => {
    expect(parseProject(put('x'.repeat(ID_MAX_LENGTH + 1)))).toMatchObject({ ok: false, error: expect.stringMatching(/An id must be at most 48 characters/) })
    expect(parseProject(put(''))).toMatchObject({ ok: false, error: expect.stringMatching(/An id must not be empty/) })
    for (const bad of ['a b', 'a/b', 'é', '😀', 'a\u0001b', 'a"b', 'a\\b', 'a\nb']) {
      expect(parseProject(put(bad)), JSON.stringify(bad)).toMatchObject({ ok: false, error: expect.stringMatching(/An id may contain only letters, digits and the characters \. _ : -/) })
    }
  })

  it('a track\'s element reference follows the same rule, so it cannot point at an id the schema would refuse', () => {
    const input = data()
    input.animation.tracks[0]!.elementId = 'a b'
    expect(parseProject(input)).toMatchObject({ ok: false, error: expect.stringMatching(/^animation\.tracks\[0\]\.elementId: An id may contain only/) })
    const long = data()
    long.animation.tracks[0]!.elementId = 'x'.repeat(49)
    expect(parseProject(long)).toMatchObject({ ok: false, error: expect.stringMatching(/^animation\.tracks\[0\]\.elementId: An id must be at most 48/) })
  })

  it('the error points at where the bad id is', () => {
    const input = data()
    input.elements[1]!.id = 'bad id'
    expect(parseProject(input)).toMatchObject({ ok: false, error: expect.stringMatching(/^elements\[1\]\.id: An id may contain only/) })
  })

  it('adding an element with a refused id is refused too', () => {
    const project = createEmptyProject()
    const element = createElement(project, 'circle', 'ok')
    expect(addElementToProject(project, element).ok).toBe(true)
    expect(addElementToProject(project, { ...element, id: 'not ok' }).ok).toBe(false)
    expect(addElementToProject(project, { ...element, id: 'x'.repeat(49) }).ok).toBe(false)
  })
})

describe('the project id rule: 1 to 128 characters, any characters', () => {
  const withProjectId = (id: unknown) => ({ ...data(), id })

  it('accepts ids a project always could have, including characters an element id may not use', () => {
    expect(PROJECT_ID_MAX_LENGTH).toBe(128)
    for (const id of [crypto.randomUUID(), 'a', 'x'.repeat(128), 'my project/1', 'café 图层 😀', '\u0001'.repeat(128), 'a"b\\c\nd']) {
      expect(parseProject(withProjectId(id)).ok, JSON.stringify(id).slice(0, 30)).toBe(true)
    }
  })

  it('refuses an empty id and one longer than 128 characters, with a message that names the project id', () => {
    expect(parseProject(withProjectId('x'.repeat(129)))).toMatchObject({ ok: false, error: 'id: A project id must be at most 128 characters' })
    expect(parseProject(withProjectId(''))).toMatchObject({ ok: false, error: 'id: A project id must not be empty' })
    for (const bad of [5, null, undefined, {}]) expect(parseProject(withProjectId(bad)).ok).toBe(false)
  })

  it('is a separate rule from the element id rule', () => {
    expect(LIMITS.id.maxLength).toBe(48)
    expect(LIMITS.id.projectMaxLength).toBe(128)
    expect(parseProject(withProjectId('x'.repeat(100))).ok).toBe(true)
  })
})

describe('Unicode names and text are not restricted by the id rules', () => {
  it('layer names, text and the project name accept any characters, whatever the (ASCII) ids are', () => {
    const odd = ['图层 1', '😀 Emoji', 'café / ünï — “quotes” \\ slash', 'مرحبا', 'a b', 'with.dots_and:colons-too', 'a b/c#d@e+f']
    for (const name of odd) {
      let project = createEmptyProject({ id: 'p', name })
      project = unwrap(addElementToProject(project, { ...createElement(project, 'button', 'b1'), name, text: name }))
      expect(parseProject(project).ok, name).toBe(true)
      const back = unwrap(parseProjectJson(serializeProject(project)))
      expect(back.name).toBe(name.trim())
      expect(back.elements[0]!.name).toBe(name.trim())
      expect(back.elements[0]!.text).toBe(name)
      expect(back.elements[0]!.id).toBe('b1')
    }
  })

  it('a name that would be an invalid id is still a valid name, and an id never has to look like the name', () => {
    const input = data()
    input.elements[0]!.name = 'Hero / title: "main" 😀'
    expect(parseProject(input).ok).toBe(true)
  })
})

describe('replacementId (used when a version 1 project is migrated)', () => {
  const none = new Set<string>()

  it('always gives a valid id, for any kind of invalid original', () => {
    for (const original of ['a b', 'x'.repeat(100), 'x'.repeat(49), '图层 1', '😀😀😀', '\u0001\u0002', '', '   ', '///', 'my element / 1 (copy)', 'é'.repeat(60), '\ud800']) {
      const replacement = replacementId(original, none)
      expect(isValidId(replacement), JSON.stringify(original)).toBe(true)
      expect(replacement.length).toBeLessThanOrEqual(ID_MAX_LENGTH)
    }
  })

  it('is deterministic: the same original and the same taken set always give the same id', () => {
    const taken = new Set(['a', 'b'])
    expect(replacementId('hello world', taken)).toBe(replacementId('hello world', taken))
    expect(replacementId('hello world', none)).toBe(replacementId('hello world', new Set()))
  })

  it('keeps what it can of the original, and ends with a hash of the WHOLE original', () => {
    expect(replacementId('hero title', none)).toMatch(/^hero-title-[0-9a-f]{8}$/)
    expect(replacementId('a/b', none)).toMatch(/^a-b-[0-9a-f]{8}$/)
    expect(replacementId('x'.repeat(100), none)).toMatch(/^x{39}-[0-9a-f]{8}$/)
    expect(replacementId('x'.repeat(100), none)).toHaveLength(48)
  })

  it('tells apart long ids that differ only after the part that is kept', () => {
    const a = replacementId('x'.repeat(60) + 'A', none)
    const b = replacementId('x'.repeat(60) + 'B', none)
    expect(a).not.toBe(b)
    expect(replacementId('é', none)).not.toBe(replacementId('è', none)) // both clean to "-"
    expect(replacementId('a b', none)).not.toBe(replacementId('a/b', none)) // both clean to "a-b"
  })

  it('writes one dash per character, not per UTF-16 unit (an emoji is one character)', () => {
    expect(replacementId('😀', none)).toMatch(/^--[0-9a-f]{8}$/) // "-" + "-" + hash: one dash for the emoji, one before the hash
    expect(replacementId('😀a', none)).toMatch(/^-a-[0-9a-f]{8}$/)
  })

  it('never returns an id that is already taken: it appends a counter', () => {
    const first = replacementId('a b', none)
    expect(replacementId('a b', new Set([first]))).toBe(`${first}-1`)
    expect(replacementId('a b', new Set([first, `${first}-1`]))).toBe(`${first}-2`)
    expect(replacementId('a b', new Set([first, `${first}-1`, `${first}-2`]))).toBe(`${first}-3`)
  })

  it('stays within 48 characters even with a counter', () => {
    const original = 'x '.repeat(60)
    const taken = new Set<string>()
    const seen = new Set<string>()
    for (let index = 0; index < 120; index++) {
      const replacement = replacementId(original, taken)
      expect(replacement.length).toBeLessThanOrEqual(ID_MAX_LENGTH)
      expect(isValidId(replacement)).toBe(true)
      expect(seen.has(replacement)).toBe(false)
      seen.add(replacement)
      taken.add(replacement)
    }
  })

  it('does not modify the set it is given', () => {
    const taken = new Set(['a'])
    replacementId('a b', taken)
    expect([...taken]).toEqual(['a'])
  })
})
