/**
 * Undo and Redo buttons for the toolbar.
 *
 * They only READ the history (to know whether to be enabled, and what the tooltip should name)
 * and call the same `undo` / `redo` commands the keyboard shortcuts use.
 */
import { Redo2, Undo2 } from 'lucide-react'
import { redo, undo } from '../state/editorCommands'
import { reportFailure } from './reportFailure'
import { useHistoryStore } from './useStores'

const BUTTON_CLASS =
  'flex size-8 items-center justify-center rounded-md border border-line text-muted transition-colors hover:border-faint hover:text-ink disabled:cursor-not-allowed disabled:text-faint disabled:hover:border-line'

export function HistoryButtons() {
  // Select plain values (not the arrays), so the toolbar re-renders only when the labels change.
  const undoLabel = useHistoryStore((state) => state.past[state.past.length - 1]?.label ?? null)
  const redoLabel = useHistoryStore((state) => state.future[state.future.length - 1]?.label ?? null)

  return (
    <fieldset className="m-0 flex min-w-0 items-center gap-1 border-0 p-0" aria-label="History">
      <button
        type="button"
        data-testid="undo-button"
        aria-label="Undo"
        aria-keyshortcuts="Control+Z Meta+Z"
        title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Nothing to undo'}
        disabled={undoLabel === null}
        onClick={() => reportFailure(undo())}
        className={BUTTON_CLASS}
      >
        <Undo2 size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        data-testid="redo-button"
        aria-label="Redo"
        aria-keyshortcuts="Control+Shift+Z Control+Y Meta+Shift+Z"
        title={redoLabel ? `Redo: ${redoLabel} (Ctrl+Shift+Z)` : 'Nothing to redo'}
        disabled={redoLabel === null}
        onClick={() => reportFailure(redo())}
        className={BUTTON_CLASS}
      >
        <Redo2 size={15} aria-hidden="true" />
      </button>
    </fieldset>
  )
}
