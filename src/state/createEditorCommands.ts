/**
 * Editor commands: the one way to change the editor.
 *
 * A "command" is a plain function that does one user-level action, such as
 * "add a rectangle" or "delete the selected element". Commands coordinate
 * the stores, so the stores stay simple and the rules live in one place.
 *
 * Buttons, keyboard shortcuts, drag gestures and (later) AI/MCP tools all
 * call these functions rather than touching the stores directly.
 *
 * Commands never throw for expected problems. They return a `Result` so the
 * caller can show the message to the user.
 *
 * `createEditorCommands(stores)` builds the commands for ONE set of stores. The app has exactly one
 * such set (see `appSession.ts`) and the UI imports its commands from `editorCommands.ts`. Tests,
 * and later a headless server, build their own, so nothing here is shared by accident.
 *
 * UNDO/REDO. Commands are also where history is recorded, because every change goes through them.
 * The pure rules are in `history.ts`; the section marked "History" below applies them to the stores.
 */
import { createElement } from '../domain/elementFactory'
import { exportFileName, parseProject, serializeProject } from '../domain/projectJson'
import { findElement } from '../domain/projectOperations'
import { fail, ok, type Result } from '../domain/result'
import type { ElementType } from '../domain/types'
import type { EditorStore } from './editorStore'
import * as history from './history'
import type { HistoryStore } from './historyStore'
import type { ProjectStore } from './projectStore'

export interface EditorStores {
  project: ProjectStore
  editor: EditorStore
  history: HistoryStore
}

export interface EditorCommandOptions {
  /** How many undo steps to keep (default 100). Mainly useful to test the limit. */
  historyLimit?: number
}

export interface EditorCommands {
  /** Creates a new element of `type`, adds it to the front, and selects it. Returns its id. Undoable. */
  addElement: (type: ElementType) => Result<string>
  /**
   * Changes properties of one element. The patch is validated; bad values are rejected. Undoable
   * (one step per call, or part of the open transaction if there is one).
   */
  updateElement: (id: string, patch: unknown) => Result<void>
  /** Selects an element, or clears the selection with `null`. Not undoable: selecting is not a document change. */
  selectElement: (id: string | null) => Result<void>
  /** Deletes an element. If it was selected, the selection is cleared too. Undoable. */
  deleteElement: (id: string) => Result<void>
  deleteSelectedElement: () => Result<void>
  /**
   * Replaces the whole project with one that came from outside (a saved record, a file). The input
   * is validated by `parseProject` first, and a failure changes nothing. If the selected element
   * is not in the new project, the selection is cleared so it never points at a missing element.
   * It is a different document, so the undo and redo history is cleared.
   */
  loadProject: (input: unknown) => Result<void>

  /** Renames the open project (1 to 100 characters, trimmed). Undoable, and saved like any other change. */
  renameProject: (name: unknown) => Result<void>
  /**
   * The open project as a downloadable JSON file: `{ fileName, json }`. It is the project as of the last
   * COMPLETED edit (the same one autosave writes), so an unfinished drag or half-typed value is not in
   * it, and it does not wait for autosave. It holds only the project itself: no history, no selection,
   * and none of the storage metadata (revision, save time).
   */
  exportProject: () => Result<{ fileName: string; json: string }>

  /** Goes back one step, restoring the project and the selection. Fails if there is nothing to undo or a transaction is open. */
  undo: () => Result<void>
  /** Goes forward one step. Fails if there is nothing to redo or a transaction is open. */
  redo: () => Result<void>
  /**
   * Starts a group of edits that will be ONE undo step (a drag, a typed value). Edits made until
   * `endTransaction` are applied immediately but not recorded one by one. If a transaction is
   * already open it is ended first, so one can never be stranded.
   */
  beginTransaction: (label: string) => void
  /** Ends the open transaction and records it as one step, if the project really changed. Does nothing if none is open. */
  endTransaction: () => void
  /** Ends the open transaction and puts back the state from when it began. Records nothing. Does nothing if none is open. */
  cancelTransaction: () => void
  /**
   * Runs `run` as one undo step (a transaction). If it returns a failure, or throws, everything it
   * did is rolled back. This is how a future batch of AI edits or an animation action becomes one
   * undoable operation. Commands that normally close a transaction first (add, delete) join it
   * instead. If a transaction is already open, `run` simply joins it.
   */
  runInTransaction: <T>(label: string, run: () => Result<T>) => Result<T>
}

export function createEditorCommands(stores: EditorStores, options: EditorCommandOptions = {}): EditorCommands {
  const { project: projectStore, editor: editorStore, history: historyStore } = stores
  const limit = options.historyLimit ?? history.DEFAULT_HISTORY_LIMIT

  // ---- History: applying the rules in history.ts to the stores ----

  const snapshot = (): history.Snapshot => ({
    project: projectStore.getState().project,
    selectedElementId: editorStore.getState().selectedElementId,
  })

  const isTransactionOpen = () => historyStore.getState().open !== null

  /** True while `runInTransaction` is running its batch. */
  let batching = false

  /** Puts a snapshot back. A selection that does not exist in that project is dropped, never kept dangling. */
  const restore = (target: history.Snapshot) => {
    projectStore.getState().replaceProject(target.project)
    const id = target.selectedElementId
    editorStore.getState().setSelectedElementId(id !== null && findElement(target.project, id) ? id : null)
  }

  const endOpenTransaction = () => {
    if (!isTransactionOpen()) return
    historyStore.setState(history.endTransaction(historyStore.getState(), projectStore.getState().project, limit))
  }

  /**
   * Runs one change and records it as one undo step. Any open transaction is closed first, so a
   * command that is not part of a gesture can never be swallowed into one. Failed commands and
   * commands that change nothing record nothing.
   */
  const recorded = <T>(label: string, run: () => Result<T>): Result<T> => {
    // Inside `runInTransaction` the batch is the one step, so its commands must not close it.
    if (batching) return run()
    endOpenTransaction()
    const before = snapshot()
    const result = run()
    if (result.ok) {
      historyStore.setState(history.recordChange(historyStore.getState(), label, before, projectStore.getState().project, limit))
    }
    return result
  }

  const beginTransaction = (label: string) => {
    endOpenTransaction()
    historyStore.setState(history.beginTransaction(historyStore.getState(), label, snapshot()))
  }

  const endTransaction = endOpenTransaction

  const cancelTransaction = () => {
    const cancelled = history.cancelTransaction(historyStore.getState())
    if (!cancelled.restore) return
    historyStore.setState(cancelled.state)
    restore(cancelled.restore)
  }

  const runInTransaction = <T>(label: string, run: () => Result<T>): Result<T> => {
    const joined = isTransactionOpen() // join a transaction that is already open instead of replacing it
    const wasBatching = batching
    if (!joined) beginTransaction(label)
    batching = true
    try {
      const result = run()
      if (!joined) {
        if (result.ok) endTransaction()
        else cancelTransaction()
      }
      return result
    } catch (error) {
      if (!joined) cancelTransaction()
      throw error
    } finally {
      batching = wasBatching
    }
  }

  const undo = (): Result<void> => {
    // Undoing in the middle of a drag would split the drag in two. Callers wait for the gesture to end.
    if (isTransactionOpen()) return fail('Finish the current edit before undoing')
    const step = history.undoStep(historyStore.getState(), snapshot())
    if (!step) return fail('Nothing to undo')
    historyStore.setState(step.state)
    restore(step.restore)
    return ok(undefined)
  }

  const redo = (): Result<void> => {
    if (isTransactionOpen()) return fail('Finish the current edit before redoing')
    const step = history.redoStep(historyStore.getState(), snapshot(), limit)
    if (!step) return fail('Nothing to redo')
    historyStore.setState(step.state)
    restore(step.restore)
    return ok(undefined)
  }

  // ---- Document and selection commands ----

  const addElement = (type: ElementType): Result<string> =>
    recorded(`Add ${type}`, () => {
      const projectState = projectStore.getState()
      const element = createElement(projectState.project, type)

      const added = projectState.addElement(element)
      if (!added.ok) return added

      editorStore.getState().setSelectedElementId(element.id)
      return ok(element.id)
    })

  const updateElement = (id: string, patch: unknown): Result<void> => {
    // Inside a transaction (a drag, a field being edited) the transaction records the one step.
    if (isTransactionOpen()) return projectStore.getState().updateElement(id, patch)
    return recorded('Edit element', () => projectStore.getState().updateElement(id, patch))
  }

  const selectElement = (id: string | null): Result<void> => {
    if (id !== null && !findElement(projectStore.getState().project, id)) {
      return fail(`Element "${id}" not found`)
    }
    editorStore.getState().setSelectedElementId(id)
    return ok(undefined)
  }

  const deleteElement = (id: string): Result<void> =>
    recorded('Delete element', () => {
      const removed = projectStore.getState().removeElement(id)
      if (!removed.ok) return removed

      const editor = editorStore.getState()
      if (editor.selectedElementId === id) editor.setSelectedElementId(null)
      return ok(undefined)
    })

  const deleteSelectedElement = (): Result<void> => {
    const { selectedElementId } = editorStore.getState()
    if (selectedElementId === null) return fail('No element is selected')
    return deleteElement(selectedElementId)
  }

  const renameProject = (name: unknown): Result<void> =>
    recorded('Rename project', () => projectStore.getState().renameProject(name))

  const exportProject = (): Result<{ fileName: string; json: string }> => {
    const project = historyStore.getState().open?.before.project ?? projectStore.getState().project
    return ok({ fileName: exportFileName(project.name), json: serializeProject(project) })
  }

  const loadProject = (input: unknown): Result<void> => {
    const parsed = parseProject(input)
    if (!parsed.ok) return parsed

    projectStore.getState().replaceProject(parsed.value)

    const { selectedElementId, setSelectedElementId } = editorStore.getState()
    if (selectedElementId !== null && !findElement(parsed.value, selectedElementId)) {
      setSelectedElementId(null)
    }
    // A different document: its history would lead back into the old one.
    historyStore.setState(history.emptyHistory())
    return ok(undefined)
  }

  return {
    addElement,
    updateElement,
    selectElement,
    deleteElement,
    deleteSelectedElement,
    loadProject,
    renameProject,
    exportProject,
    undo,
    redo,
    beginTransaction,
    endTransaction,
    cancelTransaction,
    runInTransaction,
  }
}
