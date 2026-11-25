/**
 * Editor commands: the one public way to change the editor.
 *
 * A "command" is a plain function that does one user-level action, such as
 * "add a rectangle" or "delete the selected element". Commands coordinate
 * BOTH stores, so the stores stay simple and the rules live in one place.
 *
 * Buttons, keyboard shortcuts, drag gestures and (later) AI/MCP tools should
 * all call these functions rather than touching the stores directly.
 *
 * Commands never throw for expected problems. They return a `Result` so the
 * caller can show the message to the user.
 */
import { createElement } from '../domain/elementFactory'
import { findElement } from '../domain/projectOperations'
import { fail, ok, type Result } from '../domain/result'
import type { ElementType } from '../domain/types'
import { useEditorStore } from './editorStore'
import { useProjectStore } from './projectStore'

/** Creates a new element of `type`, adds it to the front, and selects it. Returns its id. */
export function addElement(type: ElementType): Result<string> {
  const projectStore = useProjectStore.getState()
  const element = createElement(projectStore.project, type)

  const added = projectStore.addElement(element)
  if (!added.ok) return added

  useEditorStore.getState().setSelectedElementId(element.id)
  return ok(element.id)
}

/** Changes properties of one element. The patch is validated; bad values are rejected. */
export function updateElement(id: string, patch: unknown): Result<void> {
  return useProjectStore.getState().updateElement(id, patch)
}

/** Selects an element, or clears the selection with `null`. */
export function selectElement(id: string | null): Result<void> {
  if (id !== null && !findElement(useProjectStore.getState().project, id)) {
    return fail(`Element "${id}" not found`)
  }
  useEditorStore.getState().setSelectedElementId(id)
  return ok(undefined)
}

/** Deletes an element. If it was selected, the selection is cleared too. */
export function deleteElement(id: string): Result<void> {
  const removed = useProjectStore.getState().removeElement(id)
  if (!removed.ok) return removed

  const editor = useEditorStore.getState()
  if (editor.selectedElementId === id) editor.setSelectedElementId(null)
  return ok(undefined)
}

export function deleteSelectedElement(): Result<void> {
  const { selectedElementId } = useEditorStore.getState()
  if (selectedElementId === null) return fail('No element is selected')
  return deleteElement(selectedElementId)
}
