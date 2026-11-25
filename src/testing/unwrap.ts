import type { Result } from '../domain/result'

/** Test helper: returns the value of a successful Result, or fails the test with the error message. */
export function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`Expected success but got failure: ${result.error}`)
  return result.value
}
