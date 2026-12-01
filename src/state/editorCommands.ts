/**
 * The editor commands, as plain functions bound to the app's session.
 *
 * UI code imports from THIS file: `addElement('circle')`, `updateElement(id, patch)`, and so on.
 * The functions themselves are built by `createEditorCommands` (createEditorCommands.ts), which holds
 * the real logic and the documentation of each command. This file only binds them to the one session
 * the running app uses, so components do not need to know sessions exist.
 *
 * Tests do not import from here (the app session is shared). They create their own session with
 * `createEditorSession()` and use `session.commands`.
 */
import { appSession } from './appSession'

export const {
  addElement,
  updateElement,
  selectElement,
  deleteElement,
  deleteSelectedElement,
  renameProject,
  exportProject,
  undo,
  redo,
  beginTransaction,
  endTransaction,
  cancelTransaction,
} = appSession.commands
