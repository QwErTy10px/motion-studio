/**
 * History store: the undo and redo stacks, held where React can subscribe to them.
 *
 * It exists as its own store (not inside the project store) for two reasons. The history is
 * editor state, never part of the saved project. And the Undo and Redo buttons need to know
 * whether anything can be undone, so they subscribe to this store and nothing else.
 *
 * The store holds data only. The rules live in `history.ts` (pure, tested on their own) and are
 * applied by the commands in `createEditorCommands.ts`.
 */
import { createStore, type StoreApi } from 'zustand/vanilla'
import { emptyHistory, type HistoryState } from './history'

export type HistoryStore = StoreApi<HistoryState>

export function createHistoryStore(): HistoryStore {
  return createStore<HistoryState>()(() => emptyHistory())
}
