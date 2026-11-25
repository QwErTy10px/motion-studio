/**
 * Editor store: temporary UI state that is NOT part of the project.
 *
 * Reloading the page clears this. It must never be saved or exported, which
 * is why it is kept separate from `projectStore.ts`. Later phases will add
 * things like playhead position and zoom here.
 */
import { create } from 'zustand'

interface EditorState {
  selectedElementId: string | null
  setSelectedElementId: (id: string | null) => void
}

export const useEditorStore = create<EditorState>()((set) => ({
  selectedElementId: null,
  setSelectedElementId: (id) => set({ selectedElementId: id }),
}))
