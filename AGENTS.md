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

**Out of scope for Phase 1.** Do not build any of these, even partially, unless the user asks:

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
| Client state | Zustand 5 | Two stores only, see §5 |
| Domain immutability | Immer 11 | Used only inside `src/domain` |
| Validation | Zod 4 | Used only inside `src/domain` |
| Drag, resize, rotate | react-moveable 0.56 | Chosen by the user. Requires the workaround in §8 |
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
  domain/      Pure business logic and data model. No UI, no state library.
  state/       Zustand stores and the editor commands that act on them.
  ui/          React components. Renders state, dispatches commands. Rules enforced by src/ui/uiBoundary.test.ts.
  testing/     Test helpers only. Never imported by app code.
scripts/       Browser verification (scripts/browser-verify): `npm run verify:browser`.
docs/          Human-readable documentation.
```

### Dependency rules (these are enforced, see below)

1. **`src/domain/` imports only** sibling files in the same folder, `zod`, or `immer`. It must not import React, Zustand, react-moveable, or any browser-only global (`window.`, `document.`, `localStorage.`, `sessionStorage.`).
   - Enforced by `src/domain/domainBoundary.test.ts`, which reads the real source text of every domain file.
2. `src/state/` may import `src/domain/` and `zustand`. It must not import React or UI components.
3. `src/ui/` may import everything above, plus React and react-moveable. Nothing imports from `src/ui/`.
4. **React components never modify project data directly.** They read from stores and call functions in `src/state/editorCommands.ts`.
   - Enforced by `src/ui/uiBoundary.test.ts`: UI files may not import `immer`, `zod`, `domain/schema` or `domain/elementFactory`, may not call the domain mutation functions, and may not call `getState`/`setState`, `setSelectedElementId` or the store actions (`.addElement`, `.updateElement`, `.removeElement`).
   - Display-only helpers (e.g. `elementCss`, `layerOrder`) are pure functions in `src/ui/` with unit tests.

The reason for rule 1: the same domain code must later run in a backend or an MCP server, which have no React or browser.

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
- **Project shape:** `schemaVersion: 1`. Bump it when the shape changes, so saved projects can be migrated.
- **Colours:** `#rrggbb` or `transparent`.
- **Limits:** defined once in `LIMITS` in `src/domain/schema.ts`. Change limits there, nowhere else.
- **Patches:** `elementPatchSchema` is `strictObject`, so unknown keys are rejected. `id` and `type` cannot be changed through a patch.
- **Undefined in patches:** ignored. `{ x: undefined }` does not overwrite `x`.

## 6. Domain conventions

- Operations are **pure functions**: they take a project and return a new project. The input is never mutated (Immer does this).
- Expected failures return `Result<T>` (`ok(value)` or `fail(message)`) instead of throwing. Callers must check `result.ok`.
- Inputs that come from the user, a gesture or an AI are typed `unknown` and validated with Zod before use.
- Adding an element type means changing three places: `ElementType` in `types.ts`, the schema enum in `schema.ts`, and `TYPE_DEFAULTS` in `elementFactory.ts`.

## 7. State and command conventions

- **`projectStore`** holds the saved document (`project`). It contains no business rules. Each action passes the current project to a domain function and stores the result only if it succeeded.
- **`editorStore`** holds temporary UI state (`selectedElementId`). It must never be saved or exported. Reloading clears it.
- **`editorCommands.ts`** is the only public way to change the editor. Buttons, keyboard shortcuts, gestures and future AI/MCP tools all call these functions.
- **Do not duplicate state logic in React components.** No component should build a project, validate a value, or decide how selection changes. If a component needs logic, put it in a domain function or a command.
- Components subscribe to stores with selectors (e.g. `useProjectStore((s) => s.project.elements)`), so they re-render only when the data they use changes.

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

Also keep the docs true: a change to the data model updates `docs/DATA_MODEL.md` (a unit test checks its example), a new limitation or shortcut goes in `docs/ROADMAP.md`, and a new behaviour gets a requirement in `docs/PRODUCT_SPEC.md`.

If one fails, say so with the output. Do not claim success for a step that wasn't run.
