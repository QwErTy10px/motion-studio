/**
 * An editor session: one project, one selection, and the commands that act on them.
 *
 * This is the unit that can exist more than once. The browser app creates exactly one (see
 * `appSession.ts`). Each unit test creates its own, so tests cannot leak state into each other.
 * A future MCP server or script can create one per connection, with no React and no browser.
 *
 * Later checkpoints add more stores to the session (history, save status). They will be created
 * here too, so everything a session owns is created in one place.
 */
import type { MotionProject } from '../domain/types'
import { createEditorCommands, type EditorCommands, type EditorStores } from './createEditorCommands'
import { createEditorStore } from './editorStore'
import { createProjectStore } from './projectStore'

export interface EditorSession {
  stores: EditorStores
  commands: EditorCommands
}

export interface SessionOptions {
  /** Start from this project instead of an empty one. It is trusted, not validated (see `replaceProject`). */
  initialProject?: MotionProject
}

export function createEditorSession(options: SessionOptions = {}): EditorSession {
  const stores: EditorStores = {
    project: createProjectStore(options.initialProject),
    editor: createEditorStore(),
  }
  return { stores, commands: createEditorCommands(stores) }
}
