/**
 * Project store: holds the saved project data (the "document").
 *
 * This is the ONLY place the current `MotionProject` lives. It will be what
 * we save, export and (later) animate. Temporary UI state, such as which
 * element is selected, lives in `editorStore.ts` so it never leaks into the
 * project data.
 *
 * The store contains no business rules of its own. Each action hands the
 * current project to a pure function from `src/domain`, and stores the result
 * only if the operation succeeded. A rejected change leaves state untouched.
 *
 * It is a FACTORY (`createProjectStore`), not a module-level singleton, so every caller can own a
 * separate project: each test gets a fresh one, and a headless session (an MCP server, a script)
 * can hold several. It uses `zustand/vanilla`, which has no React in it, so this file runs in Node.
 * React components read it through the hooks in `src/ui/useStores.ts`.
 */
import { createStore, type StoreApi } from 'zustand/vanilla'
import {
  addElementToProject,
  createEmptyProject,
  removeElementFromProject,
  renameProject,
  updateElementInProject,
} from '../domain/projectOperations'
import { ok, type Result } from '../domain/result'
import type { CanvasElement, MotionProject } from '../domain/types'

export interface ProjectState {
  project: MotionProject
  addElement: (element: CanvasElement) => Result<void>
  updateElement: (id: string, patch: unknown) => Result<void>
  removeElement: (id: string) => Result<void>
  renameProject: (name: unknown) => Result<void>
  /**
   * Swaps in a whole project (used to restore an earlier state, or to open a loaded one).
   * It trusts its caller: it does NOT validate. Data from outside must go through
   * `parseProject` (src/domain/projectJson.ts) first. Re-validating here would also copy the
   * project, and restoring a snapshot must keep its object identity so unchanged elements are not
   * re-rendered.
   */
  replaceProject: (project: MotionProject) => void
}

export type ProjectStore = StoreApi<ProjectState>

export function createProjectStore(initialProject: MotionProject = createEmptyProject()): ProjectStore {
  return createStore<ProjectState>()((set, get) => {
    /** Runs one domain operation on the current project and saves the result if it worked. */
    const apply = (operation: (project: MotionProject) => Result<MotionProject>): Result<void> => {
      const result = operation(get().project)
      if (!result.ok) return result
      set({ project: result.value })
      return ok(undefined)
    }

    return {
      project: initialProject,
      addElement: (element) => apply((project) => addElementToProject(project, element)),
      updateElement: (id, patch) => apply((project) => updateElementInProject(project, id, patch)),
      removeElement: (id) => apply((project) => removeElementFromProject(project, id)),
      renameProject: (name) => apply((project) => renameProject(project, name)),
      replaceProject: (project) => set({ project }),
    }
  })
}
