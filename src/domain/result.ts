/**
 * A tiny success-or-failure type.
 *
 * Operations that can legitimately fail (bad user input, unknown id) return a
 * `Result` instead of throwing. That makes the failure part of the function's
 * type, so callers must handle it. The UI shows `error` to the user; a future
 * MCP tool can send it back to the AI.
 */
export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

export function ok<T>(value: T): Result<T> {
  return { ok: true, value }
}

export function fail(error: string): Result<never> {
  return { ok: false, error }
}
