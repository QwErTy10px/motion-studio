/**
 * Keeps docs/DATA_MODEL.md honest: the JSON example in the document must be accepted by the real
 * schema, and every limit the document states must match the code.
 */
import { describe, expect, it } from 'vitest'
import dataModelDoc from '../../docs/DATA_MODEL.md?raw'
import { LIMITS, motionProjectSchema } from './schema'

const exampleJson = (() => {
  const match = /```json\n([\s\S]*?)\n```/.exec(dataModelDoc)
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
})
