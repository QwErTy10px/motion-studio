/**
 * The Projects dialog: every saved project, and what can be done with them.
 *
 * It only SHOWS the list and CALLS commands (`state/persistenceCommands.ts`, `state/editorCommands.ts`).
 * It does not decide anything: which project may be left, whether a file is acceptable, what an export
 * contains and how a delete stays safe are all decided by `src/state` and `src/domain`. When a command
 * refuses because the open project has changes that could not be saved (`unsaved`), this dialog asks the
 * user, in words that say what will be lost, and repeats the command with `discardUnsaved`.
 *
 * It is a native `<dialog>` opened with `showModal()`: the editor behind it is inert, Tab stays inside,
 * Escape closes it, and focus returns to the button that opened it.
 */
import { Copy, Download, FilePlus2, Pencil, Trash2, Upload, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react'
import { exportProject } from '../state/editorCommands'
import {
  MAX_IMPORT_CHARACTERS,
  createProject,
  deleteProject,
  duplicateProject,
  importProjectFile,
  listProjects,
  openProject,
  readStoredRecord,
  renameProjectById,
  type ManageResult,
  type ProjectListEntry,
  type SwitchOptions,
} from '../state/persistenceCommands'
import { ConfirmDialog, type ConfirmRequest } from './ConfirmDialog'
import { downloadTextFile, readTextFile } from './fileTransfer'

interface Props {
  open: boolean
  onClose: () => void
}

type Notice = { kind: 'info' | 'error'; text: string }

const SMALL_BUTTON =
  'flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[11px] font-medium text-ink transition-colors hover:border-faint aria-disabled:cursor-not-allowed aria-disabled:text-faint'

export function ProjectsDialog({ open, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [entries, setEntries] = useState<ProjectListEntry[] | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState(false)
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null)
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null)
  /** True once the current rename has been submitted or cancelled, so the field's blur (which follows Enter) cannot submit it twice. */
  const renameHandled = useRef(false)
  /**
   * Where keyboard focus should go once the list has re-rendered. When the focused control disappears (a rename
   * field closes, a deleted row is removed) the browser drops focus to the page, and a keyboard user would have to
   * Tab from the top of the dialog again. A CSS selector inside the dialog, or null.
   */
  const refocus = useRef<string | null>(null)

  useEffect(() => {
    if (refocus.current === null || renaming !== null || busy) return
    dialogRef.current?.querySelector<HTMLElement>(refocus.current)?.focus()
    refocus.current = null
  })

  const refresh = useCallback(async () => {
    const listed = await listProjects()
    if (listed.ok) setEntries(listed.value)
    else setNotice({ kind: 'error', text: listed.error })
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
      setNotice(null)
      setRenaming(null)
      void refresh()
    }
    if (!open && dialog.open) dialog.close()
  }, [open, refresh])

  /**
   * Runs one project operation and shows what happened. If the command was refused only because the open
   * project has changes that could not be saved, asks whether to discard them and runs it again.
   */
  const perform = async (
    run: (options?: SwitchOptions) => Promise<ManageResult>,
    options: { closeOnSuccess?: boolean; discardWording?: string } = {},
  ) => {
    // Buttons are marked aria-disabled, not disabled, while busy: a disabled button loses keyboard focus.
    if (busy) return
    setBusy(true)
    setNotice(null)
    const result = await run()
    if (!result.ok && result.unsaved) {
      setConfirm({
        title: 'Discard unsaved changes?',
        message: `${result.error}. ${options.discardWording ?? 'Continuing'} will discard those changes. Cancel, then use "Export JSON" if you want a backup of the open project first.`,
        confirmLabel: 'Discard changes and continue',
        onConfirm: () => {
          setConfirm(null)
          void perform((again) => run({ ...again, discardUnsaved: true }), options)
        },
      })
    } else if (!result.ok) {
      setNotice({ kind: 'error', text: result.error })
    } else {
      if (result.message) setNotice({ kind: 'info', text: result.message })
      if (options.closeOnSuccess) onClose()
    }
    await refresh()
    setBusy(false)
  }

  const handleExport = () => {
    const exported = exportProject()
    if (!exported.ok) {
      setNotice({ kind: 'error', text: exported.error })
      return
    }
    downloadTextFile(exported.value.fileName, exported.value.json)
    setNotice({ kind: 'info', text: `Exported ${exported.value.fileName}` })
  }

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = '' // so choosing the same file again fires another change
    if (!file) return
    const read = await readTextFile(file, MAX_IMPORT_CHARACTERS)
    if (!read.ok) {
      setNotice({ kind: 'error', text: read.error })
      return
    }
    await perform((options) => importProjectFile(read.text, options), { closeOnSuccess: true, discardWording: 'Importing' })
  }

  const handleDownloadDamaged = async (entry: ProjectListEntry) => {
    const record = await readStoredRecord(entry.id)
    if (!record.ok) {
      setNotice({ kind: 'error', text: record.error })
      return
    }
    downloadTextFile(`recovered-${entry.id.slice(0, 8)}.json`, JSON.stringify(record.value, null, 2))
    setNotice({ kind: 'info', text: 'Downloaded the stored data of the unreadable project. It is not valid project data, but nothing in it was changed.' })
  }

  const askDelete = (entry: ProjectListEntry) => {
    const name = entry.name ?? 'this unreadable project'
    const consequence = entry.current
      ? 'It is the project that is open: any changes not saved yet are lost with it, and another project will open instead.'
      : entry.damaged !== null
        ? 'Its data cannot be opened, so it cannot be recovered afterwards. Use "Download data" first if you may want it.'
        : 'It will be removed from this browser.'
    setConfirm({
      title: `Delete "${name}"?`,
      message: `${consequence} This cannot be undone.`,
      confirmLabel: 'Delete project',
      onConfirm: () => {
        setConfirm(null)
        refocus.current = '[data-testid="project-new"]' // the row (and its Delete button) is about to disappear
        void perform(() => deleteProject(entry.id))
      },
    })
  }

  const startRename = (entry: ProjectListEntry) => {
    renameHandled.current = false
    setRenaming({ id: entry.id, value: entry.name ?? '' })
  }

  const submitRename = () => {
    if (!renaming || renameHandled.current) return
    renameHandled.current = true
    const { id, value } = renaming
    refocus.current = `[data-project-id="${id}"] [data-testid="project-rename"]`
    setRenaming(null)
    void perform(() => renameProjectById(id, value))
  }

  const onRenameKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') submitRename()
    if (event.key === 'Escape') {
      event.stopPropagation() // closes the rename field, not the whole dialog
      event.preventDefault()
      renameHandled.current = true
      refocus.current = `[data-project-id="${renaming?.id}"] [data-testid="project-rename"]`
      setRenaming(null)
    }
  }

  return (
    <>
      <dialog
        ref={dialogRef}
        data-testid="projects-dialog"
        aria-labelledby="projects-title"
        onClose={onClose}
        className="m-auto w-[min(680px,calc(100vw-32px))] rounded-lg border border-line bg-panel p-0 text-ink backdrop:bg-black/60"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 id="projects-title" className="m-0 text-[15px] font-semibold">
            Projects
          </h2>
          <button type="button" data-testid="projects-close" aria-label="Close" onClick={onClose} className="flex size-7 items-center justify-center rounded-md text-muted hover:text-ink">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
          <button type="button" data-testid="project-new" aria-disabled={busy} onClick={() => void perform((o) => createProject(o), { closeOnSuccess: true, discardWording: 'Creating a new project' })} className={SMALL_BUTTON}>
            <FilePlus2 size={13} aria-hidden="true" />
            New project
          </button>
          <button type="button" data-testid="project-import" aria-disabled={busy} onClick={() => fileRef.current?.click()} className={SMALL_BUTTON}>
            <Upload size={13} aria-hidden="true" />
            Import JSON
          </button>
          <input ref={fileRef} type="file" accept=".json,application/json" data-testid="project-import-file" aria-label="Choose a project JSON file" className="sr-only" tabIndex={-1} onChange={(event) => void handleImport(event)} />
          <button type="button" data-testid="project-export" onClick={handleExport} className={SMALL_BUTTON} title="Download the open project as a JSON file (a backup you can import again)">
            <Download size={13} aria-hidden="true" />
            Export JSON
          </button>
        </div>

        {notice ? (
          <p
            role={notice.kind === 'error' ? 'alert' : 'status'}
            data-testid="projects-notice"
            data-kind={notice.kind}
            className={`m-0 border-b border-line px-5 py-2 text-[12px] ${notice.kind === 'error' ? 'text-danger' : 'text-muted'}`}
          >
            {notice.text}
          </p>
        ) : null}

        <ul data-testid="project-list" aria-label="Saved projects" className="m-0 max-h-[55vh] list-none overflow-y-auto p-2">
          {entries === null ? <li className="px-3 py-4 text-[12px] text-muted">Loading…</li> : null}
          {entries?.map((entry) => (
            <li
              key={entry.id}
              data-testid="project-row"
              data-project-id={entry.id}
              data-current={entry.current}
              data-damaged={entry.damaged !== null}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md px-3 py-2 hover:bg-raised"
            >
              <div className="min-w-0 flex-1">
                {renaming?.id === entry.id ? (
                  <input
                    autoFocus
                    type="text"
                    data-testid="project-rename-input"
                    aria-label="Project name"
                    value={renaming.value}
                    onChange={(event) => setRenaming({ id: entry.id, value: event.target.value })}
                    onKeyDown={onRenameKey}
                    onBlur={submitRename}
                    className="h-7 w-full rounded-md border border-accent bg-app px-2 text-[13px] text-ink"
                  />
                ) : (
                  <div className="flex items-center gap-2">
                    <span data-testid="project-row-name" className="truncate text-[13px] font-medium">
                      {entry.name ?? 'Unreadable project'}
                    </span>
                    {entry.current ? (
                      <span data-testid="project-open-badge" className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-ink">
                        Open
                      </span>
                    ) : null}
                    {entry.damaged !== null ? (
                      <span className="rounded border border-danger px-1.5 py-0.5 text-[10px] font-semibold text-danger">Cannot be opened</span>
                    ) : null}
                  </div>
                )}
                <div className="mt-0.5 truncate text-[11px] text-muted" title={entry.damaged ?? undefined}>
                  {entry.damaged !== null ? entry.damaged : `Saved ${new Date(entry.updatedAt).toLocaleString()}`}
                  <span className="sr-only"> id {entry.id}</span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {entry.damaged === null && !entry.current ? (
                  <button type="button" data-testid="project-open" aria-disabled={busy} onClick={() => void perform((o) => openProject(entry.id, o), { closeOnSuccess: true, discardWording: 'Opening another project' })} className={SMALL_BUTTON}>
                    Open
                  </button>
                ) : null}
                {entry.damaged === null ? (
                  <>
                    <button type="button" data-testid="project-rename" aria-disabled={busy} aria-label={`Rename ${entry.name}`} onClick={() => startRename(entry)} className={SMALL_BUTTON}>
                      <Pencil size={12} aria-hidden="true" />
                      Rename
                    </button>
                    <button type="button" data-testid="project-duplicate" aria-disabled={busy} aria-label={`Duplicate ${entry.name}`} onClick={() => void perform(() => duplicateProject(entry.id))} className={SMALL_BUTTON}>
                      <Copy size={12} aria-hidden="true" />
                      Duplicate
                    </button>
                  </>
                ) : (
                  <button type="button" data-testid="project-download-damaged" aria-disabled={busy} onClick={() => void handleDownloadDamaged(entry)} className={SMALL_BUTTON}>
                    <Download size={12} aria-hidden="true" />
                    Download data
                  </button>
                )}
                <button type="button" data-testid="project-delete" aria-disabled={busy} aria-label={`Delete ${entry.name ?? 'unreadable project'}`} onClick={() => askDelete(entry)} className={`${SMALL_BUTTON} hover:border-danger hover:text-danger`}>
                  <Trash2 size={12} aria-hidden="true" />
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      </dialog>
      <ConfirmDialog request={confirm} onCancel={() => setConfirm(null)} />
    </>
  )
}
