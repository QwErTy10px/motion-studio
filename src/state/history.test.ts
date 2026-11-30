import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '../domain/projectOperations'
import type { MotionProject } from '../domain/types'
import {
  beginTransaction,
  cancelTransaction,
  emptyHistory,
  endTransaction,
  recordChange,
  redoStep,
  sameData,
  undoStep,
  type Snapshot,
} from './history'

// Distinct projects are enough here: history never looks inside one except to compare two.
const projectNamed = (name: string): MotionProject => ({ ...createEmptyProject({ id: 'p' }), name })
const snap = (name: string, selectedElementId: string | null = null): Snapshot => ({ project: projectNamed(name), selectedElementId })

describe('sameData', () => {
  it('treats identical references and equal copies as the same', () => {
    const a = { x: 1, nested: { list: [1, 2, { y: 3 }] } }
    expect(sameData(a, a)).toBe(true)
    expect(sameData(a, structuredClone(a))).toBe(true)
  })

  it('detects any difference', () => {
    expect(sameData({ x: 1 }, { x: 2 })).toBe(false)
    expect(sameData({ x: 1 }, { x: 1, y: 2 })).toBe(false)
    expect(sameData({ x: 1, y: undefined }, { x: 1, z: undefined })).toBe(false)
    expect(sameData([1, 2], [1, 2, 3])).toBe(false)
    expect(sameData([], {})).toBe(false)
    expect(sameData(null, {})).toBe(false)
    expect(sameData(0, -0)).toBe(true)
    expect(sameData(1, '1')).toBe(false)
  })
})

describe('recordChange', () => {
  it('records the state before the change and clears the redo history', () => {
    const withFuture = { ...emptyHistory(), future: [{ label: 'old', ...snap('x') }] }
    const next = recordChange(withFuture, 'Edit', snap('before'), projectNamed('after'))
    expect(next.past.map((e) => [e.label, e.project.name])).toEqual([['Edit', 'before']])
    expect(next.future).toEqual([])
  })

  it('records nothing when the project is unchanged, even as a copy', () => {
    const state = emptyHistory()
    expect(recordChange(state, 'Edit', snap('same'), projectNamed('same'))).toBe(state)
  })

  it('keeps only the newest entries up to the limit', () => {
    let state = emptyHistory()
    for (let i = 0; i < 5; i++) state = recordChange(state, `Step ${i}`, snap(`n${i}`), projectNamed(`n${i + 1}`), 3)
    expect(state.past.map((e) => e.label)).toEqual(['Step 2', 'Step 3', 'Step 4'])
  })
})

describe('undoStep and redoStep', () => {
  it('returns null when there is nothing to do', () => {
    expect(undoStep(emptyHistory(), snap('now'))).toBeNull()
    expect(redoStep(emptyHistory(), snap('now'))).toBeNull()
  })

  it('moves the current state to the other stack and restores the entry', () => {
    const state = recordChange(emptyHistory(), 'Edit', snap('before', 'a'), projectNamed('after'))

    const undone = undoStep(state, snap('after', 'b'))
    expect(undone?.restore).toMatchObject({ selectedElementId: 'a', project: { name: 'before' } })
    expect(undone?.state.past).toEqual([])
    expect(undone?.state.future.map((e) => [e.label, e.project.name, e.selectedElementId])).toEqual([['Edit', 'after', 'b']])

    const redone = undoStep(state, snap('after', 'b')) && redoStep(undone!.state, snap('before', 'a'))
    expect(redone?.restore).toMatchObject({ selectedElementId: 'b', project: { name: 'after' } })
    expect(redone?.state.future).toEqual([])
    expect(redone?.state.past.map((e) => e.project.name)).toEqual(['before'])
  })

  it('keeps the past within the limit when redoing', () => {
    let state = emptyHistory()
    for (let i = 0; i < 3; i++) state = recordChange(state, `S${i}`, snap(`n${i}`), projectNamed(`n${i + 1}`), 3)
    const undone = undoStep(state, snap('n3'))!
    const redone = redoStep(undone.state, snap('n2'), 3)!
    expect(redone.state.past).toHaveLength(3)
  })
})

describe('transactions', () => {
  it('records one entry for the whole transaction', () => {
    let state = beginTransaction(emptyHistory(), 'Move', snap('start'))
    expect(state.open?.label).toBe('Move')
    state = endTransaction(state, projectNamed('end'))
    expect(state.open).toBeNull()
    expect(state.past.map((e) => [e.label, e.project.name])).toEqual([['Move', 'start']])
  })

  it('records nothing when the project ends up where it began', () => {
    const state = endTransaction(beginTransaction(emptyHistory(), 'Move', snap('start')), projectNamed('start'))
    expect(state.past).toEqual([])
    expect(state.open).toBeNull()
  })

  it('ending with none open changes nothing', () => {
    const state = emptyHistory()
    expect(endTransaction(state, projectNamed('x'))).toBe(state)
  })

  it('cancelling closes it without recording and says what to restore', () => {
    const begun = beginTransaction(emptyHistory(), 'Move', snap('start', 'a'))
    const { state, restore } = cancelTransaction(begun)
    expect(state.open).toBeNull()
    expect(state.past).toEqual([])
    expect(restore).toMatchObject({ selectedElementId: 'a', project: { name: 'start' } })
    expect(cancelTransaction(state).restore).toBeNull()
  })
})
