/**
 * Keeps docs/DATA_MODEL.md honest: the JSON example in the document must be accepted by the real
 * schema, and every limit the document states must match the code.
 */
import { describe, expect, it } from 'vitest'
import dataModelDoc from '../../docs/DATA_MODEL.md?raw'
import { CURRENT_SCHEMA_VERSION } from './migrations'
import { MAX_IMPORT_CHARACTERS } from './projectJson'
import { LIMITS, motionProjectSchema } from './schema'

const exampleJson = (() => {
  // `\r?\n`, not `\n`: on Windows, Git (autocrlf) checks text files out with CRLF line endings, and this
  // test used to fail to find the example there. JSON.parse ignores the extra `\r`.
  const match = /```json\r?\n([\s\S]*?)\r?\n```/.exec(dataModelDoc)
  if (!match?.[1]) throw new Error('docs/DATA_MODEL.md has no ```json example')
  return JSON.parse(match[1]) as unknown
})()

describe('docs/DATA_MODEL.md', () => {
  it('has an example that the real project schema accepts', () => {
    const result = motionProjectSchema.safeParse(exampleJson)
    expect(result.success, result.success ? '' : result.error.message).toBe(true)
  })

  it('states the current limits', () => {
    // Each line is a range as written in the document's tables, e.g. "−10 000 – 10 000".
    const spaced = (n: number) => n.toLocaleString('en-US').replace(',', ' ')
    expect(dataModelDoc).toContain(`${LIMITS.position.min.toLocaleString('en-US').replace('-', '−').replace(',', ' ')} – ${spaced(LIMITS.position.max)}`)
    expect(dataModelDoc).toContain(`${LIMITS.size.min} – ${spaced(LIMITS.size.max)}`)
    expect(dataModelDoc).toContain(`${LIMITS.rotation.min.toLocaleString('en-US').replace('-', '−').replace(',', ' ')} – ${spaced(LIMITS.rotation.max)}`)
    expect(dataModelDoc).toContain(`${LIMITS.opacity.min} – ${LIMITS.opacity.max}`)
    expect(dataModelDoc).toContain(`${LIMITS.fontWeight.min} – ${LIMITS.fontWeight.max}`)
  })

  it('states the animation limits', () => {
    const spaced = (n: number) => n.toLocaleString('en-US').replaceAll(',', ' ')
    expect(dataModelDoc).toContain(`${LIMITS.scale.min} – ${LIMITS.scale.max}`)
    expect(dataModelDoc).toContain(`${LIMITS.duration.min} – ${spaced(LIMITS.duration.max)}`)
    expect(dataModelDoc).toContain(`A new project: ${spaced(LIMITS.duration.defaultMs)}`)
    expect(dataModelDoc).toContain(`at most ${spaced(LIMITS.keyframes.maxPerTrack)}`)
    expect(dataModelDoc).toContain(`At most **${spaced(LIMITS.keyframes.maxPerProject)} keyframes in the whole project**`)
    expect(dataModelDoc).toContain(`1 – ${LIMITS.id.maxLength} characters`)
    expect(dataModelDoc).toContain(`1 – ${LIMITS.id.projectMaxLength} characters`)
    expect(dataModelDoc).toContain(`must be at most ${spaced(MAX_IMPORT_CHARACTERS)} characters`)
  })

  it('states the name and text length limits', () => {
    expect(dataModelDoc).toContain(`1 – ${LIMITS.name.maxLength} characters`)
    expect(dataModelDoc).toContain(`0 – ${LIMITS.text.maxLength} characters`)
  })

  it('states the schema version the code writes', () => {
    // The doc says `schemaVersion` is the literal `2`; keep it true when the version is bumped.
    expect(dataModelDoc).toContain(`schemaVersion\` is the literal \`${CURRENT_SCHEMA_VERSION}\``)
  })
})
