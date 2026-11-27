# Roadmap, limitations and technical debt

Written for: the project owner, who decides what happens after Phase 1. Everything under "Proposed" is a **suggestion**, not a commitment, and none of it is built.

## 1. Where we are

| Phase | Scope | Status |
|---|---|---|
| **1: Editor foundation** | Data model, validated domain operations, stores and commands, canvas, selection, layers, move/resize/rotate, properties panel, delete, tests, docs | **Done** (pending approval of Checkpoint 4) |
| 2: Foundations for animation | Persistence, undo/redo, editable text/names/colours | Proposed |
| 3: Animation | Tracks, keyframes, timeline, playback | Proposed |
| 4: Output | Export | Proposed |
| 5: AI and MCP | Tool layer over the same operations | Proposed |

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
| 3 | **Add a gesture transaction to the commands** (`beginGesture` / `endGesture`) (TD-1). | A drag is currently hundreds of store updates; undo needs it to be one step. | Medium |
| 4 | **Make the stores creatable** (`createProjectStore()` instead of a module-level singleton) (TD-2). | Lets an MCP server or tests run a project headlessly, and keeps tests isolated. | Medium |
| 5 | **Extend `elementPatchSchema`** to `name`, `text` and `style` (TD-4). | The data exists; only geometry is editable. | Small |
| 6 | **Pin `react-moveable` to an exact version** (TD-7). | It is 0.x, where a minor bump can change behaviour, and the app relies on three non-default options. | Trivial |
| 7 | **Add a CI job** running typecheck, lint, test, build (and the browser suites where Edge exists). | The checks exist; nothing runs them automatically. | Small |
| 8 | **Enable oxlint's accessibility rules** (`jsx-a11y` plugin). | Cheap early warning, alongside the browser audit. | Trivial |

## 3. Known limitations (what a user will notice)

| # | Limitation | Notes |
|---|---|---|
| L-1 | **Nothing is saved.** Reloading starts an empty project. | By design for Phase 1. |
| L-2 | **No undo/redo.** | See step 3 above. |
| L-3 | **Only X, Y, width, height, rotation and opacity are editable.** Names, text and colours are in the data but have no editor. | TD-4. |
| L-4 | **No zoom or fit-to-window.** The canvas is always 100 %. Windows narrower than about 1100 px make the workspace scroll. | Zoom must also be passed to Moveable (`zoom`) when added. |
| L-5 | **No multi-select, grouping, layer reordering, duplicate, snapping or alignment.** | Stacking order is only "newest on top". |
| L-6 | **Drag handles need a pointer.** Keyboard users edit numbers in the properties panel; there is no arrow-key nudging. | Moveable's handles are not focusable. |
| L-7 | **Failures from buttons and shortcuts are logged to the console only.** There is no toast or status line. | Practically unreachable today: the UI sends valid commands. Becomes real with load/save and AI. |
| L-8 | **Tested in Microsoft Edge only.** Firefox, Safari and touch input are untested. | The browser suites use Chromium via the installed Edge. |
| L-9 | **Screen-reader behaviour is not manually tested.** Structure, names, focus and contrast are checked automatically. | Canvas elements are exposed as pressable buttons, which may not be the best semantics for a design canvas. |
| L-10 | **Not a mobile layout.** | Out of scope. |
| L-11 | **Rotation is not wrapped** (`-450` stays `-450`, limit ±3600°). | Intentional: wrapping would change meaning for animation (a spin vs no spin). |
| L-12 | **Bundle is 566 kB minified (178 kB gzip)**, so Vite prints a chunk-size warning. | See ARCHITECTURE §11. Not a defect; a cost of React 19, Moveable and Zod. |

## 4. Technical debt

Ordered roughly by how soon it will matter.

| ID | Debt | Risk | Suggested fix |
|---|---|---|---|
| TD-1 | **A gesture writes to the store on every mouse move**, with no start/end marker. | Blocks clean undo/redo (a drag would be hundreds of steps). Performance is fine today. | Gesture transactions in `editorCommands`; Moveable's `onDragStart/End` etc. open and close them. |
| TD-2 | **Stores are module-level singletons and the commands use them directly.** | Fine in the browser. A headless server (MCP) or parallel tests cannot hold two projects. | Store factory; commands take a store (or become methods of a "session"). |
| TD-3 | **`motionProjectSchema` does not enforce invariants that the operations do** (unique ids; `text` only on text/button). | A loaded file could contain duplicate ids and break id-based lookups. | `superRefine` on the project schema, with tests. |
| TD-4 | **`elementPatchSchema` allows only six keys.** | Blocks editing text, names and styles. | Add keys with their own ranges; same strict schema. |
| TD-5 | **Browser tests depend on `data-testid` attributes in the production DOM and on Moveable's CSS class names** (`.moveable-control.moveable-se`, …). | A Moveable upgrade may rename classes and break tests (which is also how an upgrade problem would be noticed). | Accept; if it gets noisy, query handles by position from the element instead. |
| TD-6 | **Vitest fails under Git Bash on Windows** ("failed to find the runner"). | Surprises contributors; cause not found. | Investigate with a minimal repro; try newer Vitest. Until then: use PowerShell (documented). |
| TD-7 | **`react-moveable` is `^0.56.0`.** The app needs `checkResizableError={false}` and `container`, and uses a CSS-selector `target`. | A 0.x minor update could change those behaviours. | Pin exactly; run `npm run verify:browser` on every upgrade. |
| TD-8 | **The properties panel replaces the domain's message for opacity** ("between 0 and 100 %") because the domain speaks in stored units (0–1). | A hand-written string that must change if the limit changes. | Give fields a unit-aware error formatter, or have the domain return structured errors. |
| TD-9 | **New-element cascade uses the element count**, so after deletions two new elements can land on the same spot. | Cosmetic. | Cascade from the highest used offset, or from the selection. |
| TD-10 | **Layer names are labels, not unique and not editable.** | Confusing once AI tools address elements by name. | Address by id (already the rule); make names editable and show ids to tools. |
| TD-11 | **No component-level tests.** (No DOM test library is installed, deliberately.) | React behaviour is covered only by the browser suites, which are slower and Edge-only. | Optional: add `@testing-library/react` with jsdom if suites become hard to maintain. |
| TD-12 | **Render cost still grows with element count** (the workspace re-maps all elements on each change; memoised children skip work, but the loop remains). | 7.6 ms per mouse move at 300 elements: fine. Becomes visible beyond ~1000. | Per-element subscriptions (each view selects its own element by id). |
| TD-13 | **No automated check runs the verification scripts** (no CI). | Regressions are found only when someone runs them. | See step 7. |
| TD-14 | **Placeholder favicon** (`data:,`) and no meta description. | Cosmetic. | Add an icon. |

## 5. Not planned

Mobile editing, real-time collaboration, a plug-in system, 3D. If any becomes a goal, it needs its own design discussion first.
