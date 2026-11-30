/**
 * An editor session: one project, one selection, and the commands that act on them.
 *
 * This is the unit that can exist more than once. The browser app creates exactly one (see
 * `appSession.ts`). Each unit test creates its own, so tests cannot leak state into each other.
 * A future MCP server or script can create one per connection, with no React and no browser.
 *
 * Everything a session owns (project, selection, history, save status) is created here, in one place.
 */
import type { MotionProject } from '../domain/types'
import { createEditorCommands, type EditorCommands, type EditorStores } from './createEditorCommands'
import { createEditorStore } from './editorStore'
import { createHistoryStore } from './historyStore'
import { createPersistenceStore, type PersistenceStore } from './persistenceStore'
import { createProjectStore } from './projectStore'

/** The stores the commands use, plus the save status. The save status is read by the UI and written only by autosave. */
export interface SessionStores extends EditorStores {
  persistence: PersistenceStore
}

export interface EditorSession {
  stores: SessionStores
  commands: EditorCommands
}

export interface SessionOptions {
  /** Start from this project instead of an empty one. It is trusted, not validated (see `replaceProject`). */
  initialProject?: MotionProject
  /** How many undo steps to keep (default 100). */
  historyLimit?: number
}

export function createEditorSession(options: SessionOptions = {}): EditorSession {
  const stores: SessionStores = {
    project: createProjectStore(options.initialProject),
    editor: createEditorStore(),
    history: createHistoryStore(), // each session has its own history
    persistence: createPersistenceStore(), // 'idle' until `projectPersistence.ts` is attached to this session
  }
  return { stores, commands: createEditorCommands(stores, { historyLimit: options.historyLimit }) }
}
