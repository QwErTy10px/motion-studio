/**
 * Test helper: wraps a real repository so a test can control WHEN and HOW its calls finish.
 *
 * Autosave is about timing (an edit that arrives while a write is running, a write that fails, a
 * result that comes back late), and a repository that answers instantly hides all of that. This
 * wrapper can hold a call until the test lets it go, make saves fail on demand, and records what
 * was asked of storage.
 */
import type { MotionProject } from '../domain/types'
import type { ProjectRepository, SaveOutcome } from '../persistence/repository'

type Method = 'save' | 'load' | 'list'

export interface Controllable {
  repository: ProjectRepository
  /** Every save, in the order storage received it. */
  saves: Array<{ project: MotionProject; expectedRevision: number | null }>
  /** Makes the next calls of `method` wait until `release(method)`. */
  hold: (method: Method) => void
  /** Lets held calls of `method` go, and stops holding. */
  release: (method: Method) => void
  /** Makes every save fail with this outcome until called with `null`. */
  failSaves: (outcome: Extract<SaveOutcome, { status: 'failed' }> | null) => void
  /** Makes every `load` and `list` fail until called with `false`. */
  failReads: (failing: boolean) => void
}

export function controllable(base: ProjectRepository): Controllable {
  const saves: Controllable['saves'] = []
  const gates: Partial<Record<Method, { promise: Promise<void>; open: () => void }>> = {}
  let failure: Extract<SaveOutcome, { status: 'failed' }> | null = null
  let readsFail = false

  const wait = async (method: Method) => {
    await gates[method]?.promise
  }

  const repository: ProjectRepository = {
    ...base,
    async save(project, expectedRevision) {
      saves.push({ project, expectedRevision })
      await wait('save')
      if (failure) return failure
      return base.save(project, expectedRevision)
    },
    async load(id) {
      await wait('load')
      if (readsFail) return { status: 'failed', message: 'storage is unavailable' }
      return base.load(id)
    },
    async list() {
      await wait('list')
      if (readsFail) return { status: 'failed', message: 'storage is unavailable' }
      return base.list()
    },
  }

  return {
    repository,
    saves,
    hold(method) {
      if (gates[method]) return
      let open = () => {}
      const promise = new Promise<void>((resolve) => {
        open = resolve
      })
      gates[method] = { promise, open }
    },
    release(method) {
      gates[method]?.open()
      delete gates[method]
    },
    failSaves(outcome) {
      failure = outcome
    },
    failReads(failing) {
      readsFail = failing
    },
  }
}
