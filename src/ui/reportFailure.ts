import type { Result } from '../domain/result'

/**
 * Commands return a `Result` instead of throwing. Buttons and clicks have nowhere to
 * show an error yet (a notification system is not part of this phase), so failures are
 * logged rather than silently dropped. Today none of the UI's calls can fail in normal use.
 */
export function reportFailure(result: Result<unknown>): void {
  if (!result.ok) console.error(`[editor] ${result.error}`)
}
