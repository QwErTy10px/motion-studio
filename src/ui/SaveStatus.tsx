/**
 * The save indicator in the toolbar: is what is on screen safely stored?
 *
 * It only READS the save status (`usePersistenceStore`) and calls the persistence commands for the
 * three actions a person can take: retry a failed save, and, after another tab changed the same
 * project, load the latest version or keep their own as a copy. All the deciding happens in
 * `src/state/projectPersistence.ts`.
 *
 * The text sits in a polite live region, so a screen reader hears "Saved" or "Save failed" without
 * the focus moving. The buttons are outside it, so they are not re-announced on every change.
 */
import { useState } from 'react'
import { keepLocalCopy, loadLatestVersion, retrySave } from '../state/persistenceCommands'
import type { SaveStatus as Status } from '../state/persistenceStore'
import { usePersistenceStore } from './useStores'

const LABELS: Record<Status, string | null> = {
  idle: null,
  loading: 'Loading…',
  saved: 'Saved',
  unsaved: 'Unsaved changes',
  saving: 'Saving…',
  error: 'Save failed',
  conflict: 'Changed in another tab',
}

const BUTTON_CLASS =
  'h-7 rounded-md border border-line px-2 text-[11px] font-medium text-ink transition-colors hover:border-faint disabled:cursor-not-allowed disabled:text-faint'

export function SaveStatus() {
  const status = usePersistenceStore((state) => state.status)
  const message = usePersistenceStore((state) => state.message)
  const notice = usePersistenceStore((state) => state.notice)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const label = LABELS[status]
  if (label === null) return null

  const problem = status === 'error' || status === 'conflict'

  /** Runs a recovery action; a refusal (for example "the stored project no longer exists") is shown, not logged. */
  const run = async (action: () => Promise<{ ok: boolean; error?: string } | void>) => {
    setBusy(true)
    setActionError(null)
    const result = await action()
    if (result && !result.ok) setActionError(result.error ?? 'That did not work')
    setBusy(false)
  }

  return (
    <div className="flex min-w-0 items-center gap-2" data-testid="save-status" data-status={status}>
      <span
        role="status"
        title={message ?? undefined}
        className={`flex items-center gap-1.5 text-[12px] ${problem ? 'text-danger' : 'text-muted'}`}
      >
        <span
          aria-hidden="true"
          className={`size-1.5 rounded-full ${problem ? 'bg-danger' : status === 'saved' ? 'bg-accent' : 'bg-faint'}`}
        />
        <span data-testid="save-status-label">{label}</span>
        {message ? <span className="sr-only">: {message}</span> : null}
      </span>

      {status === 'error' ? (
        <button type="button" data-testid="save-retry" disabled={busy} onClick={() => void run(retrySave)} className={BUTTON_CLASS}>
          Retry
        </button>
      ) : null}

      {status === 'conflict' ? (
        <>
          <button
            type="button"
            data-testid="conflict-load-latest"
            disabled={busy}
            title="Replace this project with the version saved in the other tab. Your changes here are discarded."
            onClick={() => void run(loadLatestVersion)}
            className={BUTTON_CLASS}
          >
            Load latest (discard mine)
          </button>
          <button
            type="button"
            data-testid="conflict-keep-copy"
            disabled={busy}
            title="Save your version as a new project and keep working on it. The other tab's version is not touched."
            onClick={() => void run(keepLocalCopy)}
            className={BUTTON_CLASS}
          >
            Keep mine as a copy
          </button>
        </>
      ) : null}

      {actionError ? (
        <span role="alert" data-testid="save-action-error" className="text-[11px] text-danger">
          {actionError}
        </span>
      ) : null}
      {notice ? (
        <span data-testid="save-notice" title={notice} className="max-w-64 truncate text-[11px] text-faint">
          {notice}
        </span>
      ) : null}
    </div>
  )
}
