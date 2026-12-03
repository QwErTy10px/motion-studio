# AGENTS.md: Motion Studio

Guidance for any AI coding agent working in this repository. `CLAUDE.md` imports this file and adds Claude Code workflow rules.

## 1. What this project is

Motion Studio is a browser-based editor for creating motion graphics: place elements on a 960×540 canvas, arrange them, and (in later phases) animate them.

**Current state: Phase 1 (editor foundation) and Phase 1.5 (editor infrastructure) are COMPLETE and approved. Phase 2 (animation engine) has an approved plan and is built one checkpoint at a time: Checkpoint 1 (the animation data model, schema version 2) is COMPLETE and approved; Checkpoint 2 (the animation engine: easing, interpolation and frame evaluation) is COMPLETE and approved; Checkpoints 3 to 6 have not been started.** See `docs/ROADMAP.md` for limitations and technical debt. The Phase 1 scope was:

- Canvas with elements placed, moved, resized and rotated.
- Element toolbox: text, rectangle, circle, button.
- Selection, deselection and a layers panel.
- Properties panel with validated numeric fields (X, Y, width, height, rotation, opacity).
- Delete, via the properties panel and a Delete/Backspace shortcut that ignores typing.
- Disabled Preview and Export placeholders in the toolbar, and a timeline placeholder (no behaviour).

**Phase 1.5, editor infrastructure (complete: all six checkpoints approved and pushed).** The plan the user approved: creatable stores and sessions, stricter validation and a migration strategy, undo/redo with gesture transactions, IndexedDB persistence with autosave, project management and JSON import/export, editing of names, text and styles, a pinned Moveable, and CI. The checkpoints and the decisions behind them are in `docs/ROADMAP.md` §1: 1 architecture and schema, 2 undo/redo with gesture transactions, 3 element editing (name, text, colours, font and border radius), 4 IndexedDB persistence and autosave, 5 project management and JSON import and export, 6 accessibility, final verification and docs (`jsx-a11y` lint rules, dialog focus management, a confirmation before the toolbar's "Load latest", the import and element limits proven consistent, performance re-measured, debt triage). **Final verification: 820 unit tests, 564 browser checks, 0 lint warnings, a real clean install under Node 22 and npm 10, and both GitHub Actions jobs green.** No confirmed bug is open and nothing blocks Phase 2; the remaining limitations and debt are triaged in `docs/ROADMAP.md` §4. **Final verification of Phase 2 Checkpoint 1: 1125 unit tests, 698 browser checks, 0 lint findings, a real clean install under Node 22 and npm 10; the largest legal project is at most 9,427,642 bytes against a 10,000,000 limit (TD-35 resolved). TD-36 stays open for review before project operations are exposed through AI, MCP or a backend (`docs/ROADMAP.md`).** **Final verification of Phase 2 Checkpoint 2: 1320 unit tests, 698 browser checks, 29 of 29 deliberate engine bugs caught by `npm run mutation:engine`, 0 lint findings, a real clean install under Node 22 and npm 10, no new dependencies; engine evaluation of the legal-maximum frame (1000 elements, 20,000 keyframes) takes a median 0.41 to 0.47 ms (`npm run perf:engine`).** **Phase 2 (animation) follows the plan the user approved (six checkpoints: 1 data model and schema v2, 2 engine, 3 rendering pipeline and playback, 4 timeline view, 5 keyframe editing, 6 integration, accessibility, performance and docs). Build one checkpoint at a time and stop for approval; do not begin the next one, or any part of it, early.**

**Out of scope until the user approves the checkpoint or phase that builds them.** Phase 2 Checkpoint 1 (approved) built only the animation DATA (types, schema, validation, the version 1 to 2 migration and the pure operations in `animationOperations.ts`) and the `scale` property. Do not build any of these, even partially, unless the user asks:

- Playback (requestAnimationFrame, the playback store), React rendering of animated elements, the timeline and scrubbing, and interactive keyframe editing (Phase 2 Checkpoints 3 to 5). The pure engine that works out values (`easing.ts`, `interpolation.ts`, `frame.ts`) is built (Checkpoint 2, approved).
- AI features, MCP server, RAG.
- Authentication, backend, database, cloud saving.
- Code export (CSS or GSAP), advanced presets, a custom Bézier editor. **Requirement for when export is built:** A future CSS or GSAP export must reproduce the engine's easing mathematics ACCURATELY: the exported animation has to give the same values at the same times as the editor's own preview, so the formulas in `src/domain/easing.ts` (linear `t`, easeIn `t³`, easeOut `1 − (1 − t)³`, easeInOut `4t³` / `1 − (2 − 2t)³ / 2`, and hold as a step that stays at the earlier value until the next keyframe), the outgoing-keyframe semantics, held values before the first and after the last keyframe, and unwrapped rotation are the specification. Mapping them to a built-in named ease (a CSS `ease-in`, a GSAP `power2.in`) is NOT enough unless it is proved to match: export them as explicit cubic-bezier curves or generated keyframes, and test the exported values against `evaluateTrack` at many times.

## 2. Working process

- Work in **checkpoints**. Finish one, report it, and stop for the user's approval before starting the next.
- A checkpoint report lists: files changed, the purpose of each file, the data flow, concepts used, real test results (actual command output, not assumed), limitations, and manual verification steps.
- Do not commit unless the user approves that specific commit.
- Do not force installs or ignore peer-dependency conflicts. Raise them with the user first.
- The user is learning. Keep code readable, and explain architectural decisions in comments or in the docs.

## 3. Tech stack and approved decisions

| Area | Choice | Notes |
|---|---|---|
| UI | React 19 | `react`, `react-dom` 19.3.1 |
| Build | Vite 8, `@vitejs/plugin-react` 6 | |
| Language | TypeScript 7 (`typescript` ~7.0.2) | Run with `tsc --noEmit` |
| Styling | Tailwind CSS 4 (`@tailwindcss/vite`) | |
| Client state | Zustand 5 | Store factories on `zustand/vanilla`, grouped in a session. See §7 |
| Domain immutability | Immer 11 | Used only inside `src/domain` |
| Validation | Zod 4 | Used only inside `src/domain` |
| Storage | IndexedDB through `idb` 8.0.4 (runtime, pinned exactly), `fake-indexeddb` 6.2.8 (dev, for tests) | Used only inside `src/persistence`. See §7 |
| Drag, resize, rotate | react-moveable **0.56.0, pinned exactly** (no `^`) | Chosen by the user. Requires the workaround in §8. A test fails if the pin is loosened. |
| Icons | lucide-react | |
| Unit tests | Vitest 5 | Decided by the user |
| Browser tests | playwright-core (dev only) | Drives the installed Microsoft Edge; downloads no browsers. Scripts in `scripts/browser-verify/` |
| Lint | oxlint 1.95, with the `typescript`, `react` and `jsx-a11y` plugins | Decided by the user. **Not ESLint**: typescript-eslint does not support TypeScript 7. The accessibility rules are on and report nothing; the one documented exception is the canvas element's `role="button"` (see `CanvasElementView.tsx`) |

Scripts (`package.json`):

- `npm run dev`: dev server.
- `npm run typecheck`: TypeScript without emitting.
- `npm run lint`: oxlint.
- `npm test`: Vitest, single run. `npm run test:watch` runs it in watch mode.
- `npm run build`: typecheck, then Vite production build.
- `npm run preview`: serve the production build.
- `npm run verify:browser`: real-browser tests in Edge (`-- <name>` runs one suite).
- `npm run perf:browser`: drag-cost measurement on a production build (`PERF_COUNTS=1000` measures another element count).
- `npm run perf:engine`: how fast the animation engine is on its own, in Node, no rendering (method in `scripts/bench-engine.mjs`).
- `npm run mutation:engine`: makes 29 deliberate bugs in the engine one at a time and checks the tests catch each (run from PowerShell; about a minute; not part of CI).
- `npm run analyze:bundle`: which packages make up the bundle.
- `npm run verify:clean-install`: a real `npm ci` plus all checks in a temporary copy, under Node 22 and npm 10 (as CI does). Needs network.
- `npm run screenshots`: regenerates `docs/images/` (opt-in; not part of `verify:browser`).

Windows note: run `npm test` from **PowerShell**. Under the Git Bash shell, Vitest 5.1.2 failed every suite with "Vitest failed to find the runner" (even a trivial test), while the same suites pass in PowerShell. The cause was not found, and the project code is not at fault. The other scripts behave the same in both shells.

## 4. Directory layout and dependency rules

```
src/
  domain/       Pure business logic and data model. No UI, no state library.
  state/        Store factories, sessions and the editor commands that act on them. No React.
  persistence/  Storage: the repository contract, the IndexedDB repository, an in-memory repository. No React, Zustand, state or UI.
  ui/           React components. Renders state, dispatches commands. Rules enforced by src/ui/uiBoundary.test.ts.
  testing/      Test helpers only. Never imported by app code.
scripts/        Browser verification (scripts/browser-verify): `npm run verify:browser`.
docs/           Human-readable documentation.
.github/        CI workflow (`workflows/ci.yml`).
```

### Dependency rules (these are enforced, see below)

1. **`src/domain/` imports only** sibling files in the same folder, `zod`, or `immer`. It must not import React, Zustand, react-moveable, or any browser-only global (`window.`, `document.`, `localStorage.`, `sessionStorage.`).
   - Enforced by `src/domain/domainBoundary.test.ts`, which reads the real source text of every domain file.
2. `src/state/` may import siblings, `src/domain/`, and **`zustand/vanilla`** (Zustand without React). It must not import React, plain `zustand`, UI components or browser globals, so it runs in Node. It may refer to `src/persistence/` only with `import type`.
   - Enforced by `src/state/stateBoundary.test.ts`.
3. `src/persistence/` may import siblings, `src/domain/` and the `idb` package, and nothing else: no React, Zustand, state or UI.
   - Enforced by `src/persistence/persistenceBoundary.test.ts`.
4. `src/ui/` may import everything above except `src/persistence/` (it reaches saving only through `useStores.ts` and `state/persistenceCommands.ts`), plus React and react-moveable. Nothing imports from `src/ui/`.
5. **React components never modify project data directly.** They read from stores through the hooks in `src/ui/useStores.ts` and call functions in `src/state/editorCommands.ts`.
   - Enforced by `src/ui/uiBoundary.test.ts`: UI files may not import `immer`, `zod`, `domain/schema` or `domain/elementFactory`, may not import persistence or `idb`, may not call the domain mutation functions, and may not call `getState`/`setState`, `setSelectedElementId` or the store actions (`.addElement`, `.updateElement`, `.removeElement`). Only `useStores.ts` may import the app session or the store and command factories.
   - Display-only helpers (e.g. `elementCss`, `layerOrder`) are pure functions in `src/ui/` with unit tests.

The reason for rule 1: the same domain code must later run in a backend or an MCP server, which have no React or browser. Rule 2 extends that to the stores and commands.

## 5. Data conventions

These are the single source of truth. `src/domain/types.ts` has the full header comment, and `docs/ARCHITECTURE.md` repeats them.

- **Coordinates:** origin `(0, 0)` is the top-left of the canvas. `+x` is right, `+y` is down.
- **Units:** `x`, `y`, `width`, `height` are CSS pixels, relative to the canvas.
- **Position meaning:** `(x, y)` is the top-left of the element's **unrotated** box.
- **Rotation:** degrees, positive is clockwise, applied around the element's centre.
- **Transform:** `translate(x, y) rotate(rotation) scale(scale)` with `transform-origin: 50% 50%`.
- **Opacity:** stored as `0`–`1`. The UI may display `0`–`100 %`, but it converts on input and display.
- **Time:** whole milliseconds from the start of the animation (`0`), stored internally.
- **Scale:** a real element field (`0.01` to `100`, default `1`): `1` means original size. It can also be animated. `width` and `height` stay the unscaled size, and the selection overlay hides the resize handles while `scale` is not 1.
- **Animation (schema version 2):** `project.animation = { durationMs, tracks }`. A track animates one property (`x`, `y`, `rotation`, `scale` or `opacity`) of one element, found by the element's **id**, through keyframes `{ id, time, value, easing }`. A keyframe's `easing` shapes the segment from that keyframe to the **next** one. Keyframes are in strict time order (no two at the same time), within the duration; a track is never empty; there is at most one track per element and property; a track's element must exist. Rules and limits: `docs/DATA_MODEL.md`. Operations: `src/domain/animationOperations.ts`. Deleting an element deletes its tracks in the same step. **Evaluation** (`src/domain/easing.ts`, `interpolation.ts`, `frame.ts`; see `docs/DATA_MODEL.md` §8): a track's value is the first keyframe's value before the first keyframe, the last keyframe's after the last, the stored value exactly at a keyframe, and between two keyframes a blend shaped by the EARLIER keyframe's easing (linear `t`, easeIn `t³`, easeOut `1 − (1 − t)³`, easeInOut `4t³` / `1 − (2 − 2t)³ / 2`, hold: the earlier value until the next keyframe). Rotation is never wrapped. A property with a track takes its value from the track alone; an element with no tracks is returned as the same object. The evaluators trust validated input and never change it.
- **Stacking:** the order of `project.elements` is the stacking order. Index `0` is the back, the last item is the front. The layers panel shows them reversed.
- **IDs:** `crypto.randomUUID()`. Never change, never reuse.
- **Project shape:** `schemaVersion: 2` (version 1 was the static editor; `MIGRATIONS[1]` upgrades it by adding `scale: 1` and an empty `animation`). When the shape changes, bump `CURRENT_SCHEMA_VERSION` (`src/domain/migrations.ts`) and register a pure migration for the old version. Rules are in `docs/DATA_MODEL.md` §6. A file exported by this version is refused by an older build as "newer".
- **Colours:** `#rrggbb` or `transparent`.
- **Limits:** defined once in `LIMITS` in `src/domain/schema.ts`. Change limits there, nowhere else. Raising `LIMITS.keyframes`, `LIMITS.elements` or `LIMITS.id` can make the largest legal project bigger than `MAX_IMPORT_CHARACTERS` (10 MB; measured worst case 9.36 MB, computed upper bound 9.43 MB): `src/domain/projectSize.test.ts` measures worst-case fixtures and computes the upper bound, and fails if the two stop agreeing.
- **Names:** layer and project names are trimmed (surrounding spaces removed, not rejected), then 1 to 100 characters.
- **Text:** at most 500 characters. Required on `text` and `button` elements, forbidden on `rectangle` and `circle`.
- **Ids:** an element, track or keyframe id (and a track's `elementId`) is 1 to 48 characters from `A-Z a-z 0-9 . _ : -` only (a UUID fits); a project id is 1 to 128 characters of any kind (it is the storage key). The rules live in `src/domain/ids.ts`. Unique within a project (elements; tracks; keyframes across all tracks). The project schema rejects a repeat, and an element's id is never changed or reused. Layer names, project names and text are NOT ids and stay free Unicode. Migrating a version 1 project replaces an element id that version 2 refuses (deterministically; nothing references element ids in version 1) and keeps every valid id exactly.
- **Font weight:** 100 to 900 in steps of 100.
- **Patches:** `elementPatchSchema` is `strictObject`, so unknown keys are rejected. `id` and `type` cannot be changed through a patch. It accepts geometry, opacity, `scale`, `name`, `text` and a **partial** `style`, which is merged key by key (`{ style: { fontSize: 20 } }` keeps the other style values).
- **Undefined in patches:** ignored. `{ x: undefined }` does not overwrite `x`.

## 6. Domain conventions

- Operations are **pure functions**: they take a project and return a new project. The input is never mutated (Immer does this).
- Expected failures return `Result<T>` (`ok(value)` or `fail(message)`) instead of throwing. Callers must check `result.ok`.
- Inputs that come from the user, a gesture or an AI are typed `unknown` and validated with Zod before use.
- **A whole project that comes from outside** (a saved record, an imported file, later an AI) goes through `parseProject` / `parseProjectJson` in `src/domain/projectJson.ts`: the single gate. It migrates old versions, refuses newer ones, then validates strictly. Do not validate or "repair" a project anywhere else.
- Rules that compare fields (unique ids, `text` only where it belongs) live in `src/domain/projectValidation.ts` and are wired into the schemas in `schema.ts`.
- An update validates the element it would produce, not only the patch, so no operation can create an invalid element.
- Adding an element type means changing three places: `ElementType` in `types.ts`, the schema enum in `schema.ts`, and `TYPE_DEFAULTS` in `elementFactory.ts`.

## 7. State and command conventions

- **Stores are created, not global.** `createProjectStore()` and `createEditorStore()` (on `zustand/vanilla`) are factories, and `createEditorSession()` (`src/state/session.ts`) creates both stores plus their commands. The running app has exactly one session, `appSession` (`src/state/appSession.ts`). **Tests create their own session** and use `session.stores` and `session.commands`. Never import `appSession` in a test, and never reset a shared store by hand.
- **`projectStore`** holds the saved document (`project`). It contains no business rules. Each action passes the current project to a domain function and stores the result only if it succeeded. `replaceProject` swaps in a whole project and does not validate, so only commands may call it (`loadProject`, `undo`, `redo`, `cancelTransaction`). To replace the project with data from outside, use the `loadProject` command: it runs `parseProject`, and clears a selection that no longer exists.
- **`historyStore`** holds the undo and redo stacks and the open transaction. Its rules are the pure functions in `src/state/history.ts`; the commands in `createEditorCommands.ts` apply them. Every document command records one step; a gesture or a field edit groups many updates into one with `beginTransaction` / `endTransaction` (`cancelTransaction` on Escape); `runInTransaction` groups a batch. `undo`/`redo` are refused while a transaction is open. `loadProject` clears the history. Selection is saved in each step only so Undo can restore it.
- **Saving (Checkpoint 4).** `src/persistence/` defines `ProjectRepository` (`repository.ts`) and two implementations: `indexedDbRepository.ts` (the browser) and `memoryRepository.ts` (tests). A record is `{ id, name, updatedAt, revision, project }`; `revision` and `updatedAt` are storage metadata and are **not** part of `MotionProject` (so `schemaVersion` stays a clean document). The database version (`DATABASE_VERSION`) describes the stores, the project `schemaVersion` describes the project format; never mix them. A record is returned as a project only after `parseProject`; anything else is `damaged` and is **never overwritten or deleted**. `save(project, expectedRevision)` is compare-and-set, atomic with the write.
- **Autosave lives in `src/state/projectPersistence.ts`** (`createProjectPersistence(session, repository)`). It only watches the project store; it never becomes a second source of truth, and it loads projects only through the `loadProject` command. Rules to keep: at most one write in flight; a write sends the project as it is when it starts; "unsaved" means `store.project !== savedProject` (reference); nothing is written while a transaction is open (and a flush while one is open writes the last COMPLETED state, `open.before.project`, never the unfinished edit); a failed write never marks the project saved; a conflict pauses autosave until the user picks "Load latest" or "Keep mine as a copy". The save status is the session's `persistence` store (`SaveStatus`), written only by this file. The running app wires it in `src/main.tsx` (the composition root) through `state/persistenceCommands.ts`; tests build their own session and controller with a fake repository and fake timers.
- **Several projects (Checkpoint 5).** `src/state/projectManagement.ts` (`createProjectManagement(session, repository, persistence)`) implements list, create, open, rename, duplicate, delete and import. It adds no storage rule and no second source of truth: it composes the repository, the domain (`importProjectJson`, `renameProject`, `copyProject`) and two primitives of the autosave coordinator, `settle` and `switchTo`. **Every operation that changes which project is open follows the same order: read and validate the target first; `settle` (finish an open gesture, stop the timer, wait for a write in flight, save the project being left; refuse with `unsaved: true` if that is impossible, unless `discardUnsaved` was given); then `switchTo` (validated through `loadProject`, history and selection cleared, refused if the open project changed after `settle`).** Deleting the open project opens another one BEFORE the record is removed. An import always gets a new project id. The UI is `ProjectsDialog.tsx` and `ConfirmDialog.tsx` (native `<dialog>`), reached through `state/persistenceCommands.ts` and `exportProject` in `editorCommands.ts`; files are handled in `ui/fileTransfer.ts`.
- **`editorStore`** holds temporary UI state (`selectedElementId`). It must never be saved or exported. Reloading clears it.
- **`createEditorCommands.ts`** holds the command logic. **`editorCommands.ts`** exposes those commands as plain functions bound to the app session, and is the only way UI code changes the editor. Buttons, keyboard shortcuts, gestures and future AI/MCP tools all call these functions.
- **Do not duplicate state logic in React components.** No component should build a project, validate a value, or decide how selection changes. If a component needs logic, put it in a domain function or a command.
- Components subscribe to stores with selectors through the hooks in `src/ui/useStores.ts` (e.g. `useProjectStore((s) => s.project.elements)`), so they re-render only when the data they use changes.

## 8. React Moveable: required workaround

Any component using `react-moveable` **must** pass `checkResizableError={false}`. Full explanation is in `docs/ARCHITECTURE.md` §6. Short version: without it, Moveable re-measures the DOM right after a resize and overwrites React state with the stale size, so resizes break. Confirmed in the real editor: with the option on, 7 of the browser resize checks fail.

`react-moveable` is imported **only** in `src/ui/SelectionOverlay.tsx` (enforced by `uiBoundary.test.ts`).

Other Moveable rules:

- Position the element only with `transform: translate() rotate()`. Do not use `left`/`top` for geometry.
- Call `moveable.updateRect()` in a layout effect after the geometry changes, so the handles follow the element.
- Moveable events write into state through commands. They never hold their own copy of geometry.
- Pass `container={frame}` (the unclipped parent of the stage). Without it, handles are drawn offset by the frame's page position.
- Render the overlay as a sibling of the clipped stage, never inside it, or handles are cut off at the canvas edge.
- After any Moveable upgrade, run `npm run verify:browser`.

## 9. Coding standards

- TypeScript `strict`. No `any`. Use `unknown` and narrow it.
- Readable over clever. Name things for what they mean.
- Comments explain **why** and the architectural reason, not what the next line does.
- Tests sit next to the code as `*.test.ts`. Every new domain or command function gets tests for the success path and each failure path.
- A UI change that can't be verified by a unit test should be verified in a browser and reported as a manual step if not run.
- Lint must report 0 warnings, including the `jsx-a11y` rules. Don't add `oxlint` disables without a reason in a comment.
- Dialogs are the native `<dialog>` opened with `showModal()`. When a control that has focus can disappear (a field that closes, a deleted row), move focus to a control that still exists; do not `disable` a button the user has just pressed (it loses focus), use `aria-disabled` and ignore the click.
- Do not add dependencies without checking versions and peer dependencies first.
- Keep the UI aesthetic professional and dark, in the style of modern design and animation tools.

## 10. Verification before reporting done

Run and report the **actual** output of:

1. `npm run typecheck`
2. `npm run lint`
3. `npm test`
4. `npm run build`
5. `npm run verify:browser` for any change that touches `src/ui/` (it needs Microsoft Edge installed; see `docs/ARCHITECTURE.md` §7 for options)

`.github/workflows/ci.yml` runs 1 to 4 on Linux, then 5 on a Windows runner (Edge is preinstalled there), on every push to `main` and every pull request. Its first run failed at `npm ci` (see below); that is fixed locally, but the Windows Edge lookup is still unverified until a run gets that far.

**The lockfile must work with npm 10, not only the npm on your machine.** CI uses Node 22, which ships npm 10, while a developer's machine may have npm 11. npm 11 REWRITES an existing `package-lock.json` without two optional WebAssembly entries (`@emnapi/core` and `@emnapi/runtime`) that npm 10 requires, so a dependency change made with npm 11 passes locally and fails in CI with `Missing: @emnapi/core@2.0.0-beta.2 from lock file` (this happened twice: TD-15, and again in Checkpoint 4). The rules that prevent it:

1. **Change dependencies only with npm 10 under Node 22, the same pair CI uses:** `npx --yes -p node@22 -p npm@10 npm install <package>` (add `--save-dev` and `--save-exact` as needed). Never run a plain `npm install` or `npm update` that rewrites the lockfile with npm 11. `package.json` says `engines.npm` is `>=10.9 <11`, so npm 11 prints a warning as a reminder.
2. **`src/testing/lockfile.test.ts` runs in `npm test`** and fails if any package in the lockfile depends on something the lockfile has no entry for, which is exactly what npm 10's `npm ci` rejects. A broken lockfile is therefore caught by the unit tests, before a push.
3. **After any change to dependencies, run `npm run verify:clean-install`.** It copies the working tree to a temporary folder and runs a REAL `npm ci`, then typecheck, lint, tests and build, all under Node 22 and npm 10 (a dry run alone does not prove an install). Report its result along with the other checks. `npx --yes npm@10 ci --dry-run` is still a quick first check.

Also keep the docs true: a change to the data model updates `docs/DATA_MODEL.md` (a unit test checks its example), a new limitation or shortcut goes in `docs/ROADMAP.md`, and a new behaviour gets a requirement in `docs/PRODUCT_SPEC.md`.

If one fails, say so with the output. Do not claim success for a step that wasn't run.
