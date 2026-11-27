/**
 * The currently selected element, or `undefined` when nothing is selected.
 *
 * Shared by the properties panel and the selection overlay so the "find the selected element"
 * rule exists once. It combines the two stores on purpose: the SELECTION lives in the editor
 * store, the ELEMENT DATA in the project store. The returned object keeps its identity until that
 * element itself changes, so components using it do not re-render when other elements change.
 */
import { findElement } from '../domain/projectOperations'
import type { CanvasElement } from '../domain/types'
import { useEditorStore } from '../state/editorStore'
import { useProjectStore } from '../state/projectStore'

export function useSelectedElement(): CanvasElement | undefined {
  const selectedId = useEditorStore((state) => state.selectedElementId)
  return useProjectStore((state) => (selectedId === null ? undefined : findElement(state.project, selectedId)))
}
