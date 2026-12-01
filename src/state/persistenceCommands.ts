/**
 * Autosave for the running app, as plain functions the UI and `main.tsx` can call.
 *
 * It is to saving what `editorCommands.ts` is to editing: the app session's controller, exposed under
 * simple names. `main.tsx` calls `startPersistence` once with the real IndexedDB repository (the
 * "composition root": the one place that chooses the storage). Components call the others:
 *
 *   flushSave            write pending changes now (the page is being hidden or closed)
 *   retrySave            try again after a failed save
 *   loadLatestVersion    conflict choice: take the stored version, discard local changes
 *   keepLocalCopy        conflict choice: save the local version as a new project and continue with it
 *   hasUnsavedRisk       true when closing the page could lose work (failed save, conflict, write in flight)
 *
 * and, for several projects (`projectManagement.ts`): listProjects, createProject, openProject,
 * renameProjectById, duplicateProject, deleteProject, importProjectFile, readStoredRecord.
 *
 * The repository arrives as a parameter and only its TYPE is imported here, so this layer never
 * depends on IndexedDB. Tests do not use this file: they create their own session and controller.
 */
import { fail, type Result } from '../domain/result'
import type { ProjectRepository } from '../persistence/repository'
import { appSession } from './appSession'
import { createProjectManagement, type ProjectListEntry, type ProjectManagement, type SwitchOptions } from './projectManagement'
import { createProjectPersistence, type ManageResult, type ProjectPersistence } from './projectPersistence'

export { MAX_IMPORT_CHARACTERS } from '../domain/projectJson'
export type { ManageResult, ProjectListEntry, SwitchOptions }

let controller: ProjectPersistence | null = null
let management: ProjectManagement | null = null

/** Opens the saved project (or creates the first one) and starts autosave. Call once, before rendering. */
export function startPersistence(repository: ProjectRepository): Promise<void> {
  controller?.dispose()
  controller = createProjectPersistence(appSession, repository)
  management = createProjectManagement(appSession, repository, controller)
  return controller.start()
}

const notRunning = (): Promise<Result<void>> => Promise.resolve(fail('Saving is not running'))

export const flushSave = (): Promise<void> => controller?.flush() ?? Promise.resolve()
export const retrySave = (): Promise<void> => controller?.retry() ?? Promise.resolve()
export const loadLatestVersion = (): Promise<Result<void>> => controller?.loadLatest() ?? notRunning()
export const keepLocalCopy = (): Promise<Result<void>> => controller?.keepLocalAsCopy() ?? notRunning()
export const hasUnsavedRisk = (): boolean => controller?.hasRiskOfLoss() ?? false

const notReady: ManageResult = { ok: false, error: 'Saving is not running' }

export const listProjects = (): Promise<Result<ProjectListEntry[]>> => management?.list() ?? Promise.resolve(fail('Saving is not running'))
export const createProject = (options?: SwitchOptions): Promise<ManageResult> => management?.create(options) ?? Promise.resolve(notReady)
export const openProject = (id: string, options?: SwitchOptions): Promise<ManageResult> => management?.open(id, options) ?? Promise.resolve(notReady)
export const renameProjectById = (id: string, name: string): Promise<ManageResult> => management?.rename(id, name) ?? Promise.resolve(notReady)
export const duplicateProject = (id: string): Promise<ManageResult> => management?.duplicate(id) ?? Promise.resolve(notReady)
export const deleteProject = (id: string): Promise<ManageResult> => management?.remove(id) ?? Promise.resolve(notReady)
export const importProjectFile = (text: string, options?: SwitchOptions): Promise<ManageResult> => management?.importJson(text, options) ?? Promise.resolve(notReady)
export const readStoredRecord = (id: string): Promise<Result<unknown>> => management?.readRecord(id) ?? Promise.resolve(fail('Saving is not running'))
