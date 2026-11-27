/**
 * Editor store: temporary UI state that is NOT part of the project.
 *
 * Reloading the page clears this. It must never be saved or exported, which
 * is why it is kept separate from `projectStore.ts`. Later phases will add
 * things like playhead position and zoom here.
 *
 * Like the project store it is a factory, so each session owns its own selection.
 */
import { createStore, type StoreApi } from 'zustand/vanilla'

export interface EditorState {
  selectedElementId: string | null
  setSelectedElementId: (id: string | null) => void
}

export type EditorStore = StoreApi<EditorState>

export function createEditorStore(): EditorStore {
  return createStore<EditorState>()((set) => ({
    selectedElementId: null,
    setSelectedElementId: (id) => set({ selectedElementId: id }),
  }))
}
