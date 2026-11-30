/**
 * Undo/redo history: pure functions over plain data. No stores, no React, no timers.
 *
 * HOW IT WORKS (snapshot history)
 * Every undoable change remembers the editor as it was BEFORE the change: the whole project plus
 * which element was selected. Undo puts that snapshot back. Because projects are immutable (every
 * edit makes a new object and shares the parts that did not change), keeping 100 snapshots is cheap
 * and cannot go wrong the way hand-written "reverse this edit" code can. It also means any future
 * kind of change (animation keyframes, a batch of AI edits) is undoable with no new undo code.
 *
 *   past:   snapshots to go back to, oldest first. The last one is what Undo restores.
 *   future: snapshots to go forward to, filled by Undo, emptied by any new change. The last one is what Redo restores.
 *   open:   a "transaction" in progress (see below), or null.
 *
 * TRANSACTIONS
 * A drag produces dozens of tiny edits, and typing "120" produces three. Each should be ONE undo step.
 * `beginTransaction` remembers the starting snapshot. Edits made while it is open are applied to the
 * project as usual, but nothing is recorded. `endTransaction` then records ONE entry (the starting
 * snapshot) if, and only if, the project really changed. `cancelTransaction` throws the edits away.
 *
 * The functions here never touch a store. `createEditorCommands.ts` calls them and writes the result
 * into the history store, which keeps all the rules testable without any app around them.
 */
import type { MotionProject } from '../domain/types'

/** How many undo steps are kept. Older ones are dropped, so memory cannot grow without limit. */
export const DEFAULT_HISTORY_LIMIT = 100

/** Everything undo needs to put the editor back: the document and what was selected. */
export interface Snapshot {
  project: MotionProject
  selectedElementId: string | null
}

/** A snapshot plus a short name for the change, for tooltips such as "Undo Move". */
export interface HistoryEntry extends Snapshot {
  label: string
}

export interface OpenTransaction {
  label: string
  /** The state when the transaction began. This is what gets recorded (or restored on cancel). */
  before: Snapshot
}

export interface HistoryState {
  past: HistoryEntry[]
  future: HistoryEntry[]
  open: OpenTransaction | null
}

export const emptyHistory = (): HistoryState => ({ past: [], future: [], open: null })

/**
 * Structural equality for plain data (what a project is made of). Used to tell "the project really
 * changed" from "an edit produced a copy with the same values", for example a drag that ends where
 * it started. Identical references are equal immediately, and immutable updates share every
 * unchanged element, so comparing two large projects only looks inside what was actually touched.
 */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false

  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = Object.keys(left)
  if (keys.length !== Object.keys(right).length) return false
  return keys.every((key) => Object.hasOwn(right, key) && sameData(left[key], right[key]))
}

const capped = <T>(items: T[], limit: number): T[] => (items.length > limit ? items.slice(items.length - limit) : items)

/**
 * Records one finished change that is not part of a transaction. `before` is the state before it.
 * Nothing is recorded when the project did not actually change (a no-op), and a real change clears
 * the redo history, because "redo" would now lead somewhere the user has left.
 */
export function recordChange(
  state: HistoryState,
  label: string,
  before: Snapshot,
  current: MotionProject,
  limit: number = DEFAULT_HISTORY_LIMIT,
): HistoryState {
  if (sameData(before.project, current)) return state
  return { ...state, past: capped([...state.past, { label, ...before }], limit), future: [] }
}

/** Opens a transaction. The caller must close any open one first (`endTransaction`). */
export function beginTransaction(state: HistoryState, label: string, before: Snapshot): HistoryState {
  return { ...state, open: { label, before } }
}

/** Closes the open transaction and records it as ONE entry, if the project changed. Safe with none open. */
export function endTransaction(state: HistoryState, current: MotionProject, limit: number = DEFAULT_HISTORY_LIMIT): HistoryState {
  const { open } = state
  if (!open) return state
  return recordChange({ ...state, open: null }, open.label, open.before, current, limit)
}

/** Closes the open transaction WITHOUT recording it. `restore` is the state the caller must put back. */
export function cancelTransaction(state: HistoryState): { state: HistoryState; restore: Snapshot | null } {
  if (!state.open) return { state, restore: null }
  return { state: { ...state, open: null }, restore: state.open.before }
}

export interface Step {
  state: HistoryState
  /** The state the caller must put back into the stores. */
  restore: Snapshot
  /** What was undone or redone, for messages. */
  label: string
}

/**
 * Goes back one step. `current` is the state being left; it becomes the new "redo" entry.
 * Returns null when there is nothing to undo.
 */
export function undoStep(state: HistoryState, current: Snapshot): Step | null {
  const entry = state.past[state.past.length - 1]
  if (!entry) return null
  const redoEntry: HistoryEntry = { label: entry.label, ...current }
  return {
    state: { ...state, past: state.past.slice(0, -1), future: [...state.future, redoEntry] },
    restore: entry,
    label: entry.label,
  }
}

/** Goes forward one step. `current` is the state being left; it becomes the new "undo" entry. */
export function redoStep(state: HistoryState, current: Snapshot, limit: number = DEFAULT_HISTORY_LIMIT): Step | null {
  const entry = state.future[state.future.length - 1]
  if (!entry) return null
  const undoEntry: HistoryEntry = { label: entry.label, ...current }
  return {
    state: { ...state, past: capped([...state.past, undoEntry], limit), future: state.future.slice(0, -1) },
    restore: entry,
    label: entry.label,
  }
}
