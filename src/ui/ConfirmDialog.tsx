/**
 * A confirmation before something that cannot be undone: deleting a project, or leaving a project whose
 * latest changes could not be saved.
 *
 * It is the browser's own `<dialog>` opened with `showModal()`, which gives, with no code of ours:
 * the page behind becomes inert, Tab stays inside, and Escape closes it. The safe choice (Cancel) is
 * focused first, so pressing Enter by reflex does not destroy anything. The text must say what will
 * be lost, because that is the whole point of asking.
 */
import { useEffect, useRef } from 'react'

export interface ConfirmRequest {
  title: string
  /** What will happen, and what will be lost. */
  message: string
  confirmLabel: string
  onConfirm: () => void
}

interface Props {
  request: ConfirmRequest | null
  onCancel: () => void
}

export function ConfirmDialog({ request, onCancel }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (request && !dialog.open) {
      dialog.showModal()
      cancelRef.current?.focus()
    }
    if (!request && dialog.open) dialog.close()
  }, [request])

  return (
    <dialog
      ref={dialogRef}
      data-testid="confirm-dialog"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-message"
      // Escape (and any other way the browser closes it) is a Cancel.
      onClose={() => request && onCancel()}
      className="m-auto w-[min(440px,calc(100vw-32px))] rounded-lg border border-line bg-panel p-0 text-ink backdrop:bg-black/60"
    >
      {request ? (
        <div className="p-5">
          <h2 id="confirm-title" className="m-0 text-[15px] font-semibold">
            {request.title}
          </h2>
          <p id="confirm-message" data-testid="confirm-message" className="mt-2 mb-0 text-[13px] leading-relaxed text-muted">
            {request.message}
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button
              ref={cancelRef}
              type="button"
              data-testid="confirm-cancel"
              onClick={onCancel}
              className="h-8 rounded-md border border-line px-3 text-[12px] font-medium text-ink hover:border-faint"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="confirm-ok"
              onClick={request.onConfirm}
              className="h-8 rounded-md border border-danger px-3 text-[12px] font-medium text-danger hover:bg-raised"
            >
              {request.confirmLabel}
            </button>
          </div>
        </div>
      ) : null}
    </dialog>
  )
}
