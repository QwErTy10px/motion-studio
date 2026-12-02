/**
 * The rules for ids, in one place so the schema (schema.ts) and the version 1 to 2 migration (migrations.ts)
 * can never disagree about what a valid id is.
 *
 * TWO KINDS OF ID
 *   - An element, track or keyframe id (and a track's reference to an element) is written MANY times: in the
 *     worst legal project an id appears about 31 000 times. So it is restricted to a small safe alphabet and a
 *     short length. The alphabet is ASCII letters and digits plus `.` `_` `:` `-` (a UUID fits). None of these
 *     characters is ever escaped in JSON, and each is exactly 1 byte in UTF-8, so the size of the largest legal
 *     project is a known number and a project that exists can always be exported and imported again.
 *   - A project id is written ONCE and is also the key of the stored record, so it cannot be rewritten. It keeps
 *     any characters (as it always could) with a length limit generous enough for any id the app ever made.
 *
 * Names and text are NOT ids. Layer names, project names and element text stay free Unicode: only the id, the
 * invisible handle the program uses to find an element, is restricted.
 */

/** Longest element, track or keyframe id, in characters. (A UUID is 36.) */
export const ID_MAX_LENGTH = 48

/** Longest project id, in characters. Any characters are allowed. */
export const PROJECT_ID_MAX_LENGTH = 128

/** One allowed id character: A-Z a-z 0-9 . _ : - */
const ID_CHARACTER = /[A-Za-z0-9._:-]/

/** A whole id made of those characters. (The length is checked separately, so the schema can say which rule was broken.) */
export const ID_PATTERN = /^[A-Za-z0-9._:-]+$/

export function isValidId(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= ID_MAX_LENGTH && ID_PATTERN.test(value)
}

/** FNV-1a (32 bit) of a string's UTF-16 code units, as 8 hex digits. Fast, stable, and good enough to tell ids apart. */
function hash(text: string): string {
  let value = 0x811c9dc5
  for (let index = 0; index < text.length; index++) {
    value ^= text.charCodeAt(index)
    value = Math.imul(value, 0x01000193)
  }
  return (value >>> 0).toString(16).padStart(8, '0')
}

/**
 * A valid id to use instead of `original`, which is not valid (too long, or with characters outside the
 * alphabet). Used only when a version 1 project is migrated, where an element id may be anything.
 *
 *   - DETERMINISTIC: the same `original` and the same `taken` set always give the same id, so migrating the
 *     same file twice gives the same result.
 *   - RECOGNISABLE: it keeps as much of the original as fits (characters outside the alphabet become `-`) and ends
 *     with `-` and a hash of the WHOLE original, so two long ids that differ only at the end still differ.
 *   - UNIQUE: it is never a member of `taken` (the caller puts every already valid id in it first, and every id
 *     it has generated so far). On a clash it appends a counter, `-<hash>-1`, `-<hash>-2`, and so on.
 */
export function replacementId(original: string, taken: ReadonlySet<string>): string {
  const cleaned = Array.from(original, (character) => (ID_CHARACTER.test(character) ? character : '-')).join('')
  const digest = hash(original)
  for (let attempt = 0; ; attempt++) {
    const suffix = attempt === 0 ? `-${digest}` : `-${digest}-${attempt}`
    const candidate = cleaned.slice(0, ID_MAX_LENGTH - suffix.length) + suffix
    if (!taken.has(candidate)) return candidate
  }
}
