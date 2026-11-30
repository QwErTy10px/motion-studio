/**
 * React hooks that READ the app session's stores.
 *
 * The stores are plain (framework-free) objects, created in `src/state`. React's `useStore` subscribes
 * a component to one of them. As before, pass a selector so the component re-renders only when the
 * value it uses changes:
 *
 *     const elements = useProjectStore((state) => state.project.elements)
 *
 * This is the ONLY UI file allowed to import the app session. Components read through these hooks and
 * change things through `editorCommands.ts`. They never write to a store, which `uiBoundary.test.ts`
 * enforces.
 */
import { useStore } from 'zustand'
import { appSession } from '../state/appSession'
import type { EditorState } from '../state/editorStore'
import type { HistoryState } from '../state/history'
import type { PersistenceState } from '../state/persistenceStore'
import type { ProjectState } from '../state/projectStore'

export function useProjectStore<T>(selector: (state: ProjectState) => T): T {
  return useStore(appSession.stores.project, selector)
}

export function useEditorStore<T>(selector: (state: EditorState) => T): T {
  return useStore(appSession.stores.editor, selector)
}

/** The undo/redo stacks, for the toolbar buttons (is there anything to undo, and what would it undo). */
export function useHistoryStore<T>(selector: (state: HistoryState) => T): T {
  return useStore(appSession.stores.history, selector)
}

/** The save status, for the toolbar indicator and the "loading" lock on the editor. */
export function usePersistenceStore<T>(selector: (state: PersistenceState) => T): T {
  return useStore(appSession.stores.persistence, selector)
}
