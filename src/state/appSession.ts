/**
 * The ONE session the running app uses.
 *
 * This is the only place a module-level session is created. Everything else receives a session or
 * its stores as a parameter, which is what keeps them testable. Only two files in the app read it:
 *   - `editorCommands.ts`  exposes its commands to the UI under plain function names;
 *   - `src/ui/useStores.ts` subscribes React components to its stores.
 * (A boundary test enforces that no other UI file imports it.)
 */
import { createEditorSession } from './session'

export const appSession = createEditorSession()
