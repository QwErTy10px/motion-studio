# Roadmap, limitations and technical debt

Written for: the project owner, who decides what happens after Phase 1. Everything under "Proposed" is a **suggestion**, not a commitment, and none of it is built.

## 1. Where we are

| Phase | Scope | Status |
|---|---|---|
| **1: Editor foundation** | Data model, validated domain operations, stores and commands, canvas, selection, layers, move/resize/rotate, properties panel, delete, tests, docs | **Done and approved** |
| **1.5: Editor infrastructure** | Creatable stores, stricter validation and migrations, undo/redo, IndexedDB persistence with autosave, project management and JSON import/export, editable names/text/styles, pinned Moveable, CI | **Approved plan, in progress.** Checkpoint 1 approved and pushed; Checkpoint 2 (undo/redo) approved and pushed; Checkpoint 3 (element editing), 4 (persistence and autosave) and 5 (project management and JSON) approved and pushed; 6 not started. See "Phase 1.5 checkpoints" below |
| 2: Foundations for animation | Whatever Phase 1.5 does not cover | Proposed (may shrink or disappear once 1.5 is done) |
| 3: Animation | Tracks, keyframes, timeline, playback | Proposed |
| 4: Output | Export | Proposed |
| 5: AI and MCP | Tool layer over the same operations | Proposed |

### Phase 1.5 checkpoints (approved by the user)

The order differs slightly from the first proposal so that CI exists before the risky work and so that persistence and import are built against the final, editable data model.

| # | Checkpoint | Status |
|---|---|---|
| 1 | **Architecture and schema.** Store factories and sessions; unique-id and cross-field validation; `parseProject` gate; migration framework; Moveable pinned; CI workflow. | **Approved, pushed** |
| 2 | **Undo/redo.** Snapshot history, gesture and field transactions (a whole drag or typed edit is one step), Escape cancels an edit, keyboard shortcuts, toolbar buttons. | **Approved, pushed** |
| 3 | **Element editing.** Names, text and button labels, colours, font size and weight, border radius. All validated, undoable and autosaved. | **Approved, pushed** |
| 4 | **IndexedDB persistence and autosave** (`idb` wrapper). Debounced autosave, recovery after reload, save status, stale-write (two tabs) detection, damaged-record handling. | **Approved, pushed** |
| 5 | **Project management and JSON.** Create, open, rename, duplicate, delete, list; import and export as JSON. | **Approved, pushed** |
| 6 | **Accessibility, final testing, docs.** `jsx-a11y` lint rules, focus management, contrast audit of new states, performance re-run. | Not started |

Decisions the user made for this phase: use the `idb` wrapper (with `fake-indexeddb` for tests); Escape in a property field restores the value from before the edit; if two tabs edit one project, a save never silently overwrites the other (detect the conflict and ask).

### Proposed order, and why

1. **Undo/redo and persistence before animation.** Animation multiplies the number of edits a user makes, and a user who loses an animation to a mis-click or a reload will not trust the tool. Both also force two design decisions (gesture transactions, serialisation) that animation depends on anyway.
2. **Animation data model before timeline UI.** Get tracks and keyframes right as pure, tested domain code (as Phase 1 did for elements), then build the timeline on top.
3. **AI/MCP last, but design for it now.** The domain is already shaped for it (see ARCHITECTURE §9). The work is mostly in a headless session wrapper and tool definitions.

## 2. Recommended preparation for Phase 2

Small, concrete steps that make Phase 2 cheaper. None changes behaviour.

| # | Step | Why | Effort |
|---|---|---|---|
| 1 | **Decide where projects are saved** (browser storage, a file, or a server). | It decides whether a backend exists at all, and what "load" must validate. | Decision |
| 2 | **Tighten `motionProjectSchema`**: unique element ids, `text` only on text/button, `fontWeight` in steps of 100 (TD-3). | Loaded files are untrusted input; today only `addElementToProject` checks ids. | Small |
| 3 | ~~**Add a gesture transaction to the commands** (TD-1).~~ **Done in Checkpoint 2** (`beginTransaction` / `endTransaction` / `cancelTransaction`). | A drag is hundreds of store updates; undo needs it to be one step. | Medium |
| 4 | **Make the stores creatable** (`createProjectStore()` instead of a module-level singleton) (TD-2). | Lets an MCP server or tests run a project headlessly, and keeps tests isolated. | Medium |
| 5 | ~~**Extend `elementPatchSchema`** to `name`, `text` and `style` (TD-4).~~ **Done in Checkpoint 3.** | The data existed; only geometry was editable. | Small |
| 6 | **Pin `react-moveable` to an exact version** (TD-7). | It is 0.x, where a minor bump can change behaviour, and the app relies on three non-default options. | Trivial |
| 7 | **Add a CI job** running typecheck, lint, test, build (and the browser suites where Edge exists). | The checks exist; nothing runs them automatically. | Small |
| 8 | **Enable oxlint's accessibility rules** (`jsx-a11y` plugin). | Cheap early warning, alongside the browser audit. | Trivial |

**Progress.** Checkpoint 4 built the browser storage (step 1 below is now implemented). Phase 1.5 Checkpoint 1 did steps 2, 4 and 6 (validation invariants, creatable stores, Moveable pinned) and wrote the workflow for step 7 (written, **not yet run**; see TD-15). Step 1 is decided: the browser's IndexedDB. Step 3 arrived with Checkpoint 2, step 5 with Checkpoint 3 and step 8 with Checkpoint 6.

## 3. Known limitations (what a user will notice)

| # | Limitation | Notes |
|---|---|---|
| L-1 | ~~Nothing is saved.~~ **Resolved in Checkpoint 4:** the project is saved automatically in the browser and restored after a reload. What is still not saved: the undo history and the selection (memory only, by design). The data stays on this browser and this device; clearing site data deletes it. | See L-15 to L-20. |
| L-2 | ~~No undo/redo.~~ **Built in Checkpoint 2**, with limits: history is in memory only (lost on reload), capped at 100 steps, and Undo/Redo are refused while a drag or field edit is in progress. Holding Ctrl+Z does not repeat (auto-repeat is ignored). Each field edit is its own step, so changing two fields is two steps. | Persisting history is not planned. |
| L-3 | ~~Only geometry and opacity are editable.~~ **Resolved in Checkpoint 3:** names, text and labels, background and text colour, font size, font weight and border radius are editable. Still not editable (and not in the data model): font family, borders, shadows, gradients, line height, text alignment, and multi-line text (a label is one line and is clipped at the element box). | New style properties need a schema change and a decision on `schemaVersion`. |
| L-13 | **The properties panel scrolls.** With all five sections open (a button or text element) the panel is taller than the space it has at common window sizes, so it scrolls inside itself and the layers list above it shows about six rows. | Fits LY-1 (the window never scrolls) but is a compromise. A tabbed or collapsible panel is a possible later change. |
| L-14 | **Colour entry is hex only, plus the browser picker.** There are no named colours, no `rgb()`, no alpha, and the picker looks different in each browser (only Edge is tested). A text colour of `transparent` is accepted by the domain but the UI offers "No fill" only for the background. | Matches the data model (`#rrggbb` or `transparent`). |
| L-4 | **No zoom or fit-to-window.** The canvas is always 100 %. Windows narrower than about 1100 px make the workspace scroll. | Zoom must also be passed to Moveable (`zoom`) when added. |
| L-5 | **No multi-select, grouping, layer reordering, duplicate, snapping or alignment.** | Stacking order is only "newest on top". |
| L-6 | **Drag handles need a pointer.** Keyboard users edit numbers in the properties panel; there is no arrow-key nudging. | Moveable's handles are not focusable. |
| L-7 | **Failures from buttons and shortcuts are logged to the console only.** There is no toast or status line. | Practically unreachable today: the UI sends valid commands. Becomes real with load/save and AI. |
| L-8 | **Tested in Microsoft Edge only.** Firefox, Safari and touch input are untested. | The browser suites use Chromium via the installed Edge. |
| L-9 | **Screen-reader behaviour is not manually tested.** Structure, names, focus and contrast are checked automatically. | Canvas elements are exposed as pressable buttons, which may not be the best semantics for a design canvas. |
| L-10 | **Not a mobile layout.** | Out of scope. |
| L-11 | **Rotation is not wrapped** (`-450` stays `-450`, limit ±3600°). | Intentional: wrapping would change meaning for animation (a spin vs no spin). |
| L-12 | **Bundle is 613 kB minified (192 kB gzip)**, so Vite prints a chunk-size warning. | See ARCHITECTURE §11. Not a defect; a cost of React 19, Moveable and Zod. |
| L-15 | **A tab learns about a conflict only when it saves.** There is no live notification between tabs (no `BroadcastChannel`, no storage event). A tab that never edits never finds out that another tab changed the project. | The check itself is atomic and cannot be bypassed; only the timing of the message is late. Add a `BroadcastChannel` message if it matters. |
| L-16 | **"Load latest" in the toolbar discards local changes without a second confirmation**, and both conflict choices clear the undo history (the project is reloaded). | The button says "discard mine". Leaving a project with unsaved work from the Projects dialog DOES ask first (Checkpoint 5). |
| L-17 | ~~Only one project can be opened.~~ **Resolved in Checkpoint 5:** the Projects dialog lists, opens, renames, duplicates and deletes projects, and keeps damaged records visible. | See L-21 to L-24. |
| L-18 | **A data-loss window remains.** A write can be unfinished when the browser closes the page or crashes. Edits from roughly the last second (the debounce), and the unfinished value of a drag or field edit, can be lost on a crash, a killed process or a power cut. Hiding or closing the page starts the write early (writing the last completed state, never an unfinished edit), which covers normal closing, but the browser does not promise it finishes. | Documented in SAVE-12. A shorter debounce narrows the window at the cost of more writes. |
| L-19 | **If storage cannot be opened at startup** (private mode with storage blocked, or a newer database version), the editor starts with a new empty project in memory and says so. A later successful save creates a NEW stored project; it does not reattach to the earlier ones, which stay in storage. | Rare. Resolving it properly needs the project list of Checkpoint 5. |
| L-20 | **A full disk shows "Save failed" and offers Retry only.** There is no tool to free space (deleting old projects needs Checkpoint 5), and no automatic retry loop, by choice. | The work stays in memory and is saved by the next successful write. |
| L-21 | **The Projects dialog is a plain list.** No search, sorting, folders, thumbnails or element counts; the list is newest first. With hundreds of projects it would need paging. | Storage already returns everything in one call. |
| L-22 | **Duplicate does not open the copy**, and names may repeat (two projects can have the same name; they are told apart by the Open badge and the save time). | Open the copy from the list. A unique-name rule could be added with the TD-24 work. |
| L-23 | **Import limits are 5 MB of text and 1 000 elements per project.** A file over the size is refused before it is read; the check is on bytes in the browser and on characters in the domain, so a multi-byte file just under 5 MB can still be refused as too large. | Raise the two constants (`MAX_IMPORT_CHARACTERS`, `LIMITS.elements.maxCount`) together with a performance check (TD-12). |
| L-24 | **Everything stays in this browser.** Projects are not shared between browsers or devices; export and import is the only way to move or back one up. Clearing site data deletes them. | Cloud storage is out of scope. |

## 4. Technical debt

Ordered roughly by how soon it will matter.

| ID | Debt | Risk | Suggested fix |
|---|---|---|---|
| TD-1 | ~~A gesture writes to the store on every mouse move, with no start/end marker.~~ **Resolved in Phase 1.5 Checkpoint 2.** | | Moveable's start and end events open and close a history transaction, so a gesture is one undo step. The writes themselves are still one per mouse move, which is fast enough (ARCHITECTURE section 10). |
| TD-2 | ~~Stores are module-level singletons and the commands use them directly.~~ **Resolved in Phase 1.5 Checkpoint 1.** | | Stores are factories, grouped in a session; commands take their stores. The app has one session; tests make their own. See ARCHITECTURE §3. |
| TD-3 | ~~`motionProjectSchema` does not enforce invariants that the operations do.~~ **Resolved in Phase 1.5 Checkpoint 1.** | | Unique ids, `text` only on text and button, and font weight in steps of 100 are now in the schema; `parseProject` is the single gate for outside data. See DATA_MODEL §5. |
| TD-4 | ~~`elementPatchSchema` allows only six keys.~~ **Resolved in Phase 1.5 Checkpoint 3.** | | The schema now accepts `name`, `text` and a partial `style`; the update merges style key by key and validates the whole resulting element. See DATA_MODEL section 4. |
| TD-5 | **Browser tests depend on `data-testid` attributes in the production DOM and on Moveable's CSS class names** (`.moveable-control.moveable-se`, …). | A Moveable upgrade may rename classes and break tests (which is also how an upgrade problem would be noticed). | Accept; if it gets noisy, query handles by position from the element instead. |
| TD-6 | **Vitest fails under Git Bash on Windows** ("failed to find the runner"). | Surprises contributors; cause not found. | Investigate with a minimal repro; try newer Vitest. Until then: use PowerShell (documented). |
| TD-7 | ~~`react-moveable` is `^0.56.0`.~~ **Resolved in Phase 1.5 Checkpoint 1.** | | Pinned to `0.56.0` exactly, and a unit test fails if the pin is loosened. To upgrade on purpose, change the version and run `npm run verify:browser`. |
| TD-8 | **The properties panel replaces the domain's message for opacity** ("between 0 and 100 %") because the domain speaks in stored units (0–1). | A hand-written string that must change if the limit changes. | Give fields a unit-aware error formatter, or have the domain return structured errors. |
| TD-9 | **New-element cascade uses the element count**, so after deletions two new elements can land on the same spot. | Cosmetic. | Cascade from the highest used offset, or from the selection. |
| TD-10 | **Layer names are labels, not unique and not editable.** | Confusing once AI tools address elements by name. | Address by id (already the rule); make names editable and show ids to tools. |
| TD-11 | **No component-level tests.** (No DOM test library is installed, deliberately.) | React behaviour is covered only by the browser suites, which are slower and Edge-only. | Optional: add `@testing-library/react` with jsdom if suites become hard to maintain. |
| TD-12 | **Render cost still grows with element count** (the workspace re-maps all elements on each change; memoised children skip work, but the loop remains). | 7.6 ms per mouse move at 300 elements: fine. Becomes visible beyond ~1000. | Per-element subscriptions (each view selects its own element by id). |
| TD-13 | **No automated check runs the verification scripts** (no CI). **Partly addressed in Phase 1.5 Checkpoint 1:** `.github/workflows/ci.yml` now exists, but it has never run. | Regressions are found only when someone runs them, until the workflow is proven. | Closed when the first run is green (see TD-15). |
| TD-14 | **Placeholder favicon** (`data:,`) and no meta description. | Cosmetic. | Add an icon. |
| TD-15 | **The CI workflow has run once, and failed at `npm ci`.** Cause: `package-lock.json` was written by npm 11 and lacked two optional WebAssembly packages (`@emnapi/core` and `@emnapi/runtime`, `2.0.0-beta.2`) that npm 10 (the npm in Node 22, which CI uses) requires. An offline check I made earlier looked only at the Linux binaries and missed this. **Fixed:** the two entries were added (23 lines, nothing else changed), and a clean-copy simulation of the job (real `npm ci` under npm 10, typecheck, lint, 406 tests, build) passes. **Update (Checkpoint 4):** it happened again when `idb` was added with npm 11. Cause confirmed by experiment: `npm install` under npm 11 drops those two entries from an existing lockfile, npm 10 keeps them. Prevention now: dependencies are changed only with npm 10 under Node 22 (`npx --yes -p node@22 -p npm@10 npm install ...`), `engines.npm` is `>=10.9 <11` (a warning under npm 11), `src/testing/lockfile.test.ts` fails in `npm test` on such a lockfile, and `npm run verify:clean-install` proves a real `npm ci` plus all checks under Node 22 and npm 10 (passed, Node 22.23.5, npm 10.9.11). **Still unverified on GitHub:** that fixed run, Edge being found on the Windows runner, the `actions/checkout@v4` and `setup-node@v4` versions (newer majors may exist), and total run time. | The browser job has not started yet, so it may still fail for its own reasons. | Commit and push the lockfile fix (needs the user's approval), read the run, fix the workflow. Only then is TD-13 closed. |
| TD-16 | **The store action `replaceProject` trusts its caller** (no validation, no selection check), on purpose: undo must restore a snapshot with its identity intact. The `loadProject` command now wraps it for outside data (parse first, clear a dangling selection), but nothing stops code that holds `session.stores` from calling the action directly. | A future caller that passes unvalidated data would bypass the `parseProject` gate. The UI cannot reach it (`uiBoundary.test.ts`). | Callers are now `loadProject`, `undo`, `redo` and `cancelTransaction` (Checkpoint 2), which restore snapshots that the editor itself produced. Persistence and import (Checkpoints 4, 5) should call `loadProject`. |
| TD-17 | **Boundary tests read import statements with a regular expression**, so they do not see a dynamic `import()` or `require()`. The state and persistence tests use a newer reader (`src/testing/imports.ts`); the domain and UI tests still use their own, older one. | A forbidden dependency written as a dynamic import would pass. The code does not use dynamic imports. | Move all four boundary tests onto `imports.ts`, and add a check for `import(`. |
| TD-19 | **Undo and redo are verified with the Cmd keys only through Playwright's `Meta` key on Windows**, not on a real Mac. | macOS behaviour (for example Cmd+Z inside the browser) is untested. | Test on a Mac when one is available. |
| TD-20 | **A cancelled Moveable gesture relies on `stopDrag()` plus a guard that ignores further moves.** The browser suite proves it works with 0.56.0 for drag, resize and rotate. | A Moveable upgrade could change how `stopDrag()` behaves. | `npm run verify:browser -- history` after any upgrade (it is already required by AGENTS.md). |
| TD-21 | **Undo labels for programmatic edits are generic** ("Edit element"). Gestures and property fields name themselves ("Move", "Edit X"). | Cosmetic. | Let commands take an optional label when Checkpoint 3 adds more fields. |
| TD-22 | **The font-weight list names the weights in the UI** (Thin to Black, 100 to 900), which restates a domain rule (`LIMITS.fontWeight`, steps of 100). A unit test checks that the domain accepts every entry, but not that the list is complete if the limit changes. | If the limit is ever widened, the list will not grow by itself. | Generate the options from `LIMITS`, or have the domain export the allowed weights. |
| TD-23 | **The colour picker's single-step grouping relies on the browser sending a native `change` event when the picker closes**, plus the control's blur as a fallback. It is verified in Edge by dispatching real input and change events, not by operating the operating-system picker dialog. | Another browser could end the step at a different moment (one picking session could become two steps). | Test in other browsers (L-8). |
| TD-24 | **A rename is not unique-checked** (two elements may share a name) and the element's "Name" is also what the canvas exposes to screen readers. | Two identically named elements are indistinguishable to a screen-reader user (TD-10). | Decide a rule for duplicate names when AI tools start addressing elements. |
| TD-25 | **A restored project is validated twice**: once by the repository when it reads the record, and again by the `loadProject` command. | A few microseconds. The duplication is deliberate: the repository must never hand out unvalidated data, and the command must never trust its caller. | Leave it, unless profiling ever shows it. |
| TD-26 | **Only Edge's IndexedDB is tested for real**, plus `fake-indexeddb` in Node. Hiding the page and the leave-the-page prompt are driven by dispatching the events (and a patched `visibilityState`), not by really switching tabs or closing windows. The loading lock is tested by holding back the first storage open, which relies on the order in which `idb` registers its listeners. | Firefox and Safari differences (quota behaviour, blocked storage in private mode) are untested (see L-8). | Run the browser suite in more browsers when it supports them. |
| TD-27 | **Autosave is `store.project !== savedProject`, a reference comparison.** A change that rebuilds an identical project (same content, new object) causes a harmless extra write. | None observed: the domain returns the same object when nothing changed. | Compare by content only if extra writes ever appear. |
| TD-28 | **The Projects dialog has no component tests** (no DOM test library, see TD-11). It is covered by the `projects` and `accessibility` browser suites, in Edge only; the logic it calls is unit-tested (`projectManagement.test.ts`). | A regression in the dialog's wiring is found only by a browser run. | Optional: add `@testing-library/react` with TD-11. |
| TD-29 | **Each dialog action fetches the whole list again** instead of updating the one row. | Invisible at normal sizes. | Return the changed entry from the command if the list ever gets large. |
| TD-30 | **A rename started in the dialog and left by clicking elsewhere is saved** (blur submits), where Escape cancels. | Users may expect blur to cancel. | Decide on the convention with the CP6 focus-management work. |
| TD-18 | ~~The persistence boundary test checks no real files yet.~~ **Resolved in Checkpoint 4.** | | The test now reads the real persistence files and has a "finds the files" guard. |

## 5. Not planned

Mobile editing, real-time collaboration, a plug-in system, 3D. If any becomes a goal, it needs its own design discussion first.
