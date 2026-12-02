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
import { CURRENT_SCHEMA_VERSION } from './migrations'
import { fail, ok, type Result } from './result'
import { canvasElementSchema, elementPatchSchema, firstErrorMessage, LIMITS, projectNameSchema, type ElementPatch } from './schema'
import type { CanvasElement, ElementStyle, MotionProject } from './types'

export const DEFAULT_CANVAS = { width: 960, height: 540, backgroundColor: '#1b1e27' } as const

export function createEmptyProject(options: { id?: string; name?: string } = {}): MotionProject {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: options.id ?? crypto.randomUUID(),
    name: options.name ?? 'Untitled Project',
    canvas: { ...DEFAULT_CANVAS },
    elements: [],
    animation: { durationMs: LIMITS.duration.defaultMs, tracks: [] },
  }
}

/**
 * A copy of `project` under a new id, named "<name> (copy)" (shortened so the name still fits the
 * limit). Elements keep their ids: element ids only have to be unique within one project.
 * Used when a local version must be kept next to a stored one that has diverged from it.
 */
export function copyProject(project: MotionProject): MotionProject {
  const suffix = ' (copy)'
  const room = LIMITS.name.maxLength - suffix.length
  return { ...project, id: crypto.randomUUID(), name: `${project.name.slice(0, room).trimEnd()}${suffix}` }
}

/**
 * The same project with another name. The name is validated like any project name (trimmed, 1 to 100
 * characters). Naming a project what it is already called returns the SAME object, so it is not a change.
 */
export function renameProject(project: MotionProject, name: unknown): Result<MotionProject> {
  const parsed = projectNameSchema.safeParse(name)
  if (!parsed.success) return fail(firstErrorMessage(parsed.error))
  if (parsed.data === project.name) return ok(project)
  return ok({ ...project, name: parsed.data })
}

export function findElement(project: MotionProject, id: string): CanvasElement | undefined {
  return project.elements.find((element) => element.id === id)
}

/** Adds an element at the FRONT of the stack (the end of the array). */
export function addElementToProject(project: MotionProject, element: CanvasElement): Result<MotionProject> {
  const parsed = canvasElementSchema.safeParse(element)
  if (!parsed.success) return fail(firstErrorMessage(parsed.error))
  if (findElement(project, element.id)) return fail(`An element with id "${element.id}" already exists`)
  if (project.elements.length >= LIMITS.elements.maxCount) {
    return fail(`A project can have at most ${LIMITS.elements.maxCount} elements`)
  }

  // Store the VALIDATED copy, not the caller's object. The schema normalises some values (it trims
  // names), so the copy is what was actually checked, and the caller keeps no reference into the project.
  const validated = parsed.data
  return ok(
    produce(project, (draft) => {
      draft.elements.push(validated)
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
  const current = findElement(project, id)
  if (!current) return fail(`Element "${id}" not found`)

  const parsed = elementPatchSchema.safeParse(patch)
  if (!parsed.success) return fail(firstErrorMessage(parsed.error))

  // The schema allows `{ x: undefined }` (optional keys may be undefined). Copying that
  // would overwrite the real x with undefined, so keep only the keys that hold a value.
  const { style: stylePatch, ...rest } = parsed.data
  const changes = definedEntries(rest) as Omit<ElementPatch, 'style'>
  // A style patch changes only the keys it names; the element's other style values are kept.
  const styleChanges = stylePatch ? (definedEntries(stylePatch) as Partial<ElementStyle>) : {}
  const hasStyleChanges = Object.keys(styleChanges).length > 0

  // Nothing to change: hand back the same project (same identity) without doing any more work.
  if (Object.keys(changes).length === 0 && !hasStyleChanges) return ok(project)

  // The patch was valid on its own, but the element it produces must be valid AS A WHOLE. This is
  // the safety net for rules that compare fields (for example, `text` only on text and button
  // elements), which a per-key patch schema cannot see. It also means a patch can never turn a
  // valid element into an invalid one. The check parses one small object, which is cheap enough to
  // run on every mouse move of a drag.
  const result = canvasElementSchema.safeParse({ ...current, ...changes, style: { ...current.style, ...styleChanges } })
  if (!result.success) return fail(firstErrorMessage(result.error))

  // Apply the VALIDATED values (the schema trims names), key by key, so unchanged parts keep their
  // identity: an edit to `style.fontSize` does not replace the other style values.
  const validated = result.data
  return ok(
    produce(project, (draft) => {
      const element = draft.elements.find((el) => el.id === id)
      if (!element) return
      for (const key of Object.keys(changes) as (keyof typeof changes)[]) {
        Object.assign(element, { [key]: validated[key] })
      }
      for (const key of Object.keys(styleChanges) as (keyof ElementStyle)[]) {
        Object.assign(element.style, { [key]: validated.style[key] })
      }
    }),
  )
}

/** The entries of `object` whose value is not `undefined` (an `undefined` in a patch means "leave it alone"). */
function definedEntries(object: object): object {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined))
}

export function removeElementFromProject(project: MotionProject, id: string): Result<MotionProject> {
  if (!findElement(project, id)) return fail(`Element "${id}" not found`)

  // An element's animation tracks point at it by id, so they go with it IN THE SAME STEP. Otherwise the
  // project would briefly (or, after an undo, permanently) hold tracks for an element that is gone, and
  // the schema refuses such a project. Tracks of other elements keep their identity.
  return ok(
    produce(project, (draft) => {
      draft.elements = draft.elements.filter((element) => element.id !== id)
      if (draft.animation.tracks.some((track) => track.elementId === id)) {
        draft.animation.tracks = draft.animation.tracks.filter((track) => track.elementId !== id)
      }
    }),
  )
}
