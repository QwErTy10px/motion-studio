/**
 * Save status: what the toolbar shows about whether the project is safely stored.
 *
 * Like the history store, it is editor state and never part of the saved project. It is written only
 * by `projectPersistence.ts` (autosave) and read by the UI.
 *
 * The statuses:
 *   idle      no persistence is attached to this session (tests, a headless session)
 *   loading   the saved project is being opened; editing must wait
 *   saved     what is on screen is what is stored
 *   unsaved   there are changes that are not stored yet (a save is scheduled)
 *   saving    a write is in progress
 *   error     the last write failed; the changes are still in memory. `message` says why
 *   conflict  another tab changed this project; saving is paused until the user chooses
 */
import { createStore, type StoreApi } from 'zustand/vanilla'

export type SaveStatus = 'idle' | 'loading' | 'saved' | 'unsaved' | 'saving' | 'error' | 'conflict'

export interface PersistenceState {
  status: SaveStatus
  /** When the last successful save happened (ms since 1970), or `null` if nothing was saved in this session. */
  savedAt: number | null
  /** Why the status is `error` or `conflict`, in a sentence for the user. `null` otherwise. */
  message: string | null
  /** Something worth telling the user that is not an error, such as "1 saved project could not be opened". */
  notice: string | null
}

export type PersistenceStore = StoreApi<PersistenceState>

export function createPersistenceStore(): PersistenceStore {
  return createStore<PersistenceState>()(() => ({ status: 'idle', savedAt: null, message: null, notice: null }))
}
