# AGENTS.md: Motion Studio

Guidance for any AI coding agent working in this repository. `CLAUDE.md` imports this file and adds Claude Code workflow rules.

## 1. What this project is

Motion Studio is a browser-based editor for creating motion graphics: place elements on a 960×540 canvas, arrange them, and (in later phases) animate them.

**Current phase: Phase 1, editor foundation (complete; see `docs/ROADMAP.md` for limitations and technical debt).** Only the following are in scope:

- Canvas with elements placed, moved, resized and rotated.
- Element toolbox: text, rectangle, circle, button.
- Selection, deselection and a layers panel.
- Properties panel with validated numeric fields (X, Y, width, height, rotation, opacity).
- Delete, via the properties panel and a Delete/Backspace shortcut that ignores typing.
- Disabled Preview and Export placeholders in the toolbar, and a timeline placeholder (no behaviour).

**Phase 1.5, editor infrastructure (in progress, built in checkpoints).** The user approved this plan: creatable stores and sessions, stricter validation and a migration strategy, undo/redo with gesture transactions, IndexedDB persistence with autosave, project management and JSON import/export, editing of names, text and styles, a pinned Moveable, and CI. The checkpoints and the decisions behind them are summarised in `docs/ROADMAP.md` §1. **Checkpoints 1 (architecture and schema) and 2 (undo/redo with gesture transactions) are approved and pushed. Checkpoint 3 (element editing: name, text, colours, font and border radius) is built and awaiting approval**; build only the checkpoint the user has approved, as always.

**Out of scope for Phase 1 and 1.5.** Do not build any of these, even partially, unless the user asks:

- Playback, timeline, keyframes, animation engine.
- AI features, MCP server, RAG.
- Authentication, backend, database, cloud saving.
- Code export.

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
| Drag, resize, rotate | react-moveable **0.56.0, pinned exactly** (no `^`) | Chosen by the user. Requires the workaround in §8. A test fails if the pin is loosened. |
| Icons | lucide-react | |
| Unit tests | Vitest 5 | Decided by the user |
| Browser tests | playwright-core (dev only) | Drives the installed Microsoft Edge; downloads no browsers. Scripts in `scripts/browser-verify/` |
| Lint | oxlint 1.95 | Decided by the user. **Not ESLint**: typescript-eslint does not support TypeScript 7 |

Scripts (`package.json`):

- `npm run dev`: dev server.
- `npm run typecheck`: TypeScript without emitting.
- `npm run lint`: oxlint.
- `npm test`: Vitest, single run. `npm run test:watch` runs it in watch mode.
- `npm run build`: typecheck, then Vite production build.
- `npm run preview`: serve the production build.
- `npm run verify:browser`: real-browser tests in Edge (`-- <name>` runs one suite).
- `npm run perf:browser`: drag-cost measurement on a production build.
- `npm run analyze:bundle`: which packages make up the bundle.
- `npm run screenshots`: regenerates `docs/images/` (opt-in; not part of `verify:browser`).

Windows note: run `npm test` from **PowerShell**. Under the Git Bash shell, Vitest 5.1.2 failed every suite with "Vitest failed to find the runner" (even a trivial test), while the same suites pass in PowerShell. The cause was not found, and the project code is not at fault. The other scripts behave the same in both shells.

## 4. Directory layout and dependency rules

```
src/
  domain/       Pure business logic and data model. No UI, no state library.
  state/        Store factories, sessions and the editor commands that act on them. No React.
  persistence/  Reserved for IndexedDB code (Checkpoint 4). Empty today; its rule is already enforced.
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
4. `src/ui/` may import everything above except persistence, plus React and react-moveable. Nothing imports from `src/ui/`.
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
- **Transform:** `translate(x, y) rotate(rotation)` with `transform-origin: 50% 50%`. Future: `... scale(scale)`.
- **Opacity:** stored as `0`–`1`. The UI may display `0`–`100 %`, but it converts on input and display.
- **Time:** milliseconds, stored internally. Not used in Phase 1.
- **Scale:** `1` means original size. Not used in Phase 1.
- **Stacking:** the order of `project.elements` is the stacking order. Index `0` is the back, the last item is the front. The layers panel shows them reversed.
- **IDs:** `crypto.randomUUID()`. Never change, never reuse.
- **Project shape:** `schemaVersion: 1`. When the shape changes, bump `CURRENT_SCHEMA_VERSION` (`src/domain/migrations.ts`) and register a pure migration for the old version. Rules are in `docs/DATA_MODEL.md` §6.
- **Colours:** `#rrggbb` or `transparent`.
- **Limits:** defined once in `LIMITS` in `src/domain/schema.ts`. Change limits there, nowhere else.
- **Names:** layer and project names are trimmed (surrounding spaces removed, not rejected), then 1 to 100 characters.
- **Text:** at most 500 characters. Required on `text` and `button` elements, forbidden on `rectangle` and `circle`.
- **Ids:** unique within a project. The project schema rejects a repeat, and an element's id is never changed or reused.
- **Font weight:** 100 to 900 in steps of 100.
- **Patches:** `elementPatchSchema` is `strictObject`, so unknown keys are rejected. `id` and `type` cannot be changed through a patch. It accepts geometry, opacity, `name`, `text` and a **partial** `style`, which is merged key by key (`{ style: { fontSize: 20 } }` keeps the other style values).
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
- Lint must report 0 warnings. Don't add `oxlint` disables without a reason in a comment.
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

**The lockfile must work with npm 10, not only the npm on your machine.** CI uses Node 22, which ships npm 10, while a developer's machine may have npm 11. npm 11 accepted a `package-lock.json` that npm 10 rejected (two optional WebAssembly packages were missing from it), and the first CI run failed with `Missing: @emnapi/core@2.0.0-beta.2 from lock file`. After any change to dependencies, run `npx --yes npm@10 ci --dry-run` and report its exit code along with the other checks.

Also keep the docs true: a change to the data model updates `docs/DATA_MODEL.md` (a unit test checks its example), a new limitation or shortcut goes in `docs/ROADMAP.md`, and a new behaviour gets a requirement in `docs/PRODUCT_SPEC.md`.

If one fails, say so with the output. Do not claim success for a step that wasn't run.
