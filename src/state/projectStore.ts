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
 */
import { create } from 'zustand'
import {
  addElementToProject,
  createEmptyProject,
  removeElementFromProject,
  updateElementInProject,
} from '../domain/projectOperations'
import { ok, type Result } from '../domain/result'
import type { CanvasElement, MotionProject } from '../domain/types'

interface ProjectState {
  project: MotionProject
  addElement: (element: CanvasElement) => Result<void>
  updateElement: (id: string, patch: unknown) => Result<void>
  removeElement: (id: string) => Result<void>
}

export const useProjectStore = create<ProjectState>()((set, get) => {
  /** Runs one domain operation on the current project and saves the result if it worked. */
  const apply = (operation: (project: MotionProject) => Result<MotionProject>): Result<void> => {
    const result = operation(get().project)
    if (!result.ok) return result
    set({ project: result.value })
    return ok(undefined)
  }

  return {
    project: createEmptyProject(),
    addElement: (element) => apply((project) => addElementToProject(project, element)),
    updateElement: (id, patch) => apply((project) => updateElementInProject(project, id, patch)),
    removeElement: (id) => apply((project) => removeElementFromProject(project, id)),
  }
})
