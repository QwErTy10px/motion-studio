/**
 * Pure functions that change a project.
 *
 * "Pure" means: same input → same output, and the input is never modified.
 * Each function takes a project and returns a NEW project (wrapped in a
 * `Result`, because the change may be rejected).
 *
 * Nothing here knows about React, Zustand or the browser, so the same
 * functions can later power a backend service or an MCP tool.
 *
 * Immer's `produce` lets us write "mutating" code on a draft copy while
 * guaranteeing the original stays untouched. Unchanged parts of the project
 * keep the same object identity, which lets React skip re-rendering them.
 */
import { produce } from 'immer'
import { fail, ok, type Result } from './result'
import { canvasElementSchema, elementPatchSchema, firstErrorMessage, type ElementPatch } from './schema'
import type { CanvasElement, MotionProject } from './types'

export const DEFAULT_CANVAS = { width: 960, height: 540, backgroundColor: '#1b1e27' } as const

export function createEmptyProject(options: { id?: string; name?: string } = {}): MotionProject {
  return {
    schemaVersion: 1,
    id: options.id ?? crypto.randomUUID(),
    name: options.name ?? 'Untitled Project',
    canvas: { ...DEFAULT_CANVAS },
    elements: [],
  }
}

export function findElement(project: MotionProject, id: string): CanvasElement | undefined {
  return project.elements.find((element) => element.id === id)
}

/** Adds an element at the FRONT of the stack (the end of the array). */
export function addElementToProject(project: MotionProject, element: CanvasElement): Result<MotionProject> {
  const parsed = canvasElementSchema.safeParse(element)
  if (!parsed.success) return fail(firstErrorMessage(parsed.error))
  if (findElement(project, element.id)) return fail(`An element with id "${element.id}" already exists`)

  return ok(
    produce(project, (draft) => {
      draft.elements.push(element)
    }),
  )
}

/**
 * Changes some properties of one element.
 *
 * `patch` is typed `unknown` ON PURPOSE: it may come from a text field, a
 * drag gesture or an AI, so we cannot trust it. The schema is the gatekeeper.
 * If anything is wrong we return a failure and the project is left exactly as it was.
 */
export function updateElementInProject(
  project: MotionProject,
  id: string,
  patch: unknown,
): Result<MotionProject> {
  if (!findElement(project, id)) return fail(`Element "${id}" not found`)

  const parsed = elementPatchSchema.safeParse(patch)
  if (!parsed.success) return fail(firstErrorMessage(parsed.error))

  // The schema allows `{ x: undefined }` (optional keys may be undefined). Copying that
  // would overwrite the real x with undefined, so keep only the keys that hold a value.
  const changes = Object.fromEntries(
    Object.entries(parsed.data).filter(([, value]) => value !== undefined),
  ) as ElementPatch

  return ok(
    produce(project, (draft) => {
      const element = draft.elements.find((el) => el.id === id)
      if (element) Object.assign(element, changes)
    }),
  )
}

export function removeElementFromProject(project: MotionProject, id: string): Result<MotionProject> {
  if (!findElement(project, id)) return fail(`Element "${id}" not found`)

  return ok(
    produce(project, (draft) => {
      draft.elements = draft.elements.filter((element) => element.id !== id)
    }),
  )
}
