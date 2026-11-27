/**
 * Cross-field rules ("invariants") that a single-field schema cannot express.
 *
 * A schema can say "width is a number between 1 and 10 000". It cannot say "no two elements
 * share an id" (that compares different elements) or "only text and button elements have text"
 * (that compares two fields). Those rules live here as small pure functions that return a
 * readable problem, or nothing when everything is fine.
 *
 * They are kept apart from `schema.ts` for two reasons:
 *   1. They need no Zod, so they are trivial to test and reuse (for example a future tool that
 *      wants to list EVERY problem in a file instead of stopping at the first).
 *   2. `schema.ts` wires them into the project and element schemas, so there is still exactly
 *      one gate for untrusted data. Nothing else needs to remember to call them.
 */
import type { CanvasElement, ElementType } from './types'

/** Only these element types draw a label. Every other type must not carry `text`. */
const TYPES_WITH_TEXT: ReadonlySet<ElementType> = new Set<ElementType>(['text', 'button'])

export function elementHasText(type: ElementType): boolean {
  return TYPES_WITH_TEXT.has(type)
}

/**
 * Checks that `text` is present exactly where it belongs.
 * Returns a one-sentence problem, or `null` when the element is fine.
 */
export function elementTextProblem(element: Pick<CanvasElement, 'type' | 'text'>): string | null {
  const hasText = element.text !== undefined
  if (elementHasText(element.type)) {
    return hasText ? null : `A ${element.type} element needs text`
  }
  return hasText ? `A ${element.type} element cannot have text` : null
}

export interface DuplicateId {
  id: string
  /** Index (in the elements array) of the SECOND and later uses of the id. */
  index: number
}

/**
 * Finds every element whose id was already used by an earlier element.
 * The first use is fine; each repeat is reported, so an error can point at the exact entry.
 */
export function findDuplicateIds(elements: readonly Pick<CanvasElement, 'id'>[]): DuplicateId[] {
  const seen = new Set<string>()
  const duplicates: DuplicateId[] = []
  elements.forEach((element, index) => {
    if (seen.has(element.id)) duplicates.push({ id: element.id, index })
    else seen.add(element.id)
  })
  return duplicates
}
