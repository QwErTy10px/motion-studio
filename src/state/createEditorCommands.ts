/**
 * Editor commands: the one way to change the editor.
 *
 * A "command" is a plain function that does one user-level action, such as
 * "add a rectangle" or "delete the selected element". Commands coordinate
 * BOTH stores, so the stores stay simple and the rules live in one place.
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
 */
import { createElement } from '../domain/elementFactory'
import { parseProject } from '../domain/projectJson'
import { findElement } from '../domain/projectOperations'
import { fail, ok, type Result } from '../domain/result'
import type { ElementType } from '../domain/types'
import type { EditorStore } from './editorStore'
import type { ProjectStore } from './projectStore'

export interface EditorStores {
  project: ProjectStore
  editor: EditorStore
}

export interface EditorCommands {
  /** Creates a new element of `type`, adds it to the front, and selects it. Returns its id. */
  addElement: (type: ElementType) => Result<string>
  /** Changes properties of one element. The patch is validated; bad values are rejected. */
  updateElement: (id: string, patch: unknown) => Result<void>
  /** Selects an element, or clears the selection with `null`. */
  selectElement: (id: string | null) => Result<void>
  /** Deletes an element. If it was selected, the selection is cleared too. */
  deleteElement: (id: string) => Result<void>
  deleteSelectedElement: () => Result<void>
  /**
   * Replaces the whole project with one that came from outside (a saved record, a file). The input
   * is validated by `parseProject` first, and a failure changes nothing. If the selected element
   * is not in the new project, the selection is cleared so it never points at a missing element.
   */
  loadProject: (input: unknown) => Result<void>
}

export function createEditorCommands(stores: EditorStores): EditorCommands {
  const { project: projectStore, editor: editorStore } = stores

  const addElement = (type: ElementType): Result<string> => {
    const projectState = projectStore.getState()
    const element = createElement(projectState.project, type)

    const added = projectState.addElement(element)
    if (!added.ok) return added

    editorStore.getState().setSelectedElementId(element.id)
    return ok(element.id)
  }

  const updateElement = (id: string, patch: unknown): Result<void> => projectStore.getState().updateElement(id, patch)

  const selectElement = (id: string | null): Result<void> => {
    if (id !== null && !findElement(projectStore.getState().project, id)) {
      return fail(`Element "${id}" not found`)
    }
    editorStore.getState().setSelectedElementId(id)
    return ok(undefined)
  }

  const deleteElement = (id: string): Result<void> => {
    const removed = projectStore.getState().removeElement(id)
    if (!removed.ok) return removed

    const editor = editorStore.getState()
    if (editor.selectedElementId === id) editor.setSelectedElementId(null)
    return ok(undefined)
  }

  const deleteSelectedElement = (): Result<void> => {
    const { selectedElementId } = editorStore.getState()
    if (selectedElementId === null) return fail('No element is selected')
    return deleteElement(selectedElementId)
  }

  const loadProject = (input: unknown): Result<void> => {
    const parsed = parseProject(input)
    if (!parsed.ok) return parsed

    projectStore.getState().replaceProject(parsed.value)

    const { selectedElementId, setSelectedElementId } = editorStore.getState()
    if (selectedElementId !== null && !findElement(parsed.value, selectedElementId)) {
      setSelectedElementId(null)
    }
    return ok(undefined)
  }

  return { addElement, updateElement, selectElement, deleteElement, deleteSelectedElement, loadProject }
}
