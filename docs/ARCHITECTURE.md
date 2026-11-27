# Architecture

Written for: a developer (or the project owner, who is learning) who needs to understand how the code fits together.

Status: describes the **current** code: domain and state layers (Checkpoint 1) and the UI layer (Checkpoints 2 and 3).

## 1. Layers at a glance

```
            ┌──────────────────────────────────────┐
            │  UI (src/ui/)        Checkpoint 2+   │  React components, react-moveable
            └───────────────┬──────────────────────┘
                            │ calls commands, reads stores with selectors
            ┌───────────────▼──────────────────────┐
            │  State (src/state/)                   │  Zustand stores + editorCommands
            └───────────────┬──────────────────────┘
                            │ calls pure functions
            ┌───────────────▼──────────────────────┐
            │  Domain (src/domain/)                 │  Data model, validation, operations
            │  imports only zod, immer, siblings    │  no React, no browser
            └──────────────────────────────────────┘
```

Each layer may only depend on the layers below it. The domain layer depends on nothing in the app.

## 2. Domain layer (`src/domain/`)

| File | Responsibility |
|---|---|
| `types.ts` | TypeScript types: `ElementType`, `ElementStyle`, `CanvasElement`, `CanvasSettings`, `MotionProject`. Header comment is the **data conventions** source of truth. |
| `schema.ts` | Zod schemas (`canvasElementSchema`, `motionProjectSchema`, `elementPatchSchema`), the `LIMITS` table, and `firstErrorMessage`. |
| `result.ts` | `Result<T>` type with `ok()` and `fail()`. Expected failures are values, not exceptions. |
| `elementFactory.ts` | `createElement`, `nextElementName`. Builds new elements with per-type defaults, centred on the canvas and cascaded. Does **not** add them to a project. |
| `projectOperations.ts` | `createEmptyProject`, `findElement`, `addElementToProject`, `updateElementInProject`, `removeElementFromProject`. Pure functions. |
| `domainBoundary.test.ts` | Architecture test. Fails if a domain file imports a non-allowed package or uses a browser global. |

### Why these pieces are separate

- **Types vs schemas.** TypeScript types disappear at runtime. A value from a text field or an AI can be anything, so the Zod schema is the runtime check that the value is correct.
- **Pure operations.** A function that takes a project and returns a new one is easy to test, and can be reused by a backend or an MCP tool without any UI.
- **Immer.** The operations write code that looks like mutation (`draft.elements.push(...)`), and Immer produces a new object without touching the original. Unchanged parts keep the same object identity, which lets React skip re-rendering them.
- **`Result` instead of throwing.** The caller must check the result, so a failed change cannot be ignored silently. The UI can show `error`; a future MCP tool can return it to the AI.

## 3. State layer (`src/state/`)

| File | Responsibility |
|---|---|
| `projectStore.ts` | Zustand store holding the saved document (`project`). Actions: `addElement`, `updateElement`, `removeElement`. |
| `editorStore.ts` | Zustand store for temporary UI state: `selectedElementId`. Never saved or exported. |
| `editorCommands.ts` | The public API for changing the editor: `addElement(type)`, `updateElement(id, patch)`, `selectElement(id | null)`, `deleteElement(id)`, `deleteSelectedElement()`. |

### Two stores, on purpose

| | `projectStore` | `editorStore` |
|---|---|---|
| Holds | The document | Temporary UI state |
| Saved / exported | Yes (later) | Never |
| Reset on reload | No (once saved) | Yes |
| Example | Element positions | Which element is selected |

Keeping them apart means a saved file never contains UI state, and undo/redo (later) can track the document alone.

### Stores contain no business rules

`projectStore` has one private helper, `apply(operation)`. It runs a domain function on the current project and stores the result **only if it succeeded**. A rejected change leaves state exactly as it was.

### Commands coordinate both stores

Some actions touch both stores. For example, `addElement(type)`:

1. Builds the element with `createElement` (domain).
2. Adds it via `projectStore.addElement` (which validates and stores it).
3. If that succeeded, selects it in `editorStore`.

Putting this sequence in one command means no component has to remember it.

## 3b. UI layer (`src/ui/`)

| File | Responsibility |
|---|---|
| `EditorLayout.tsx` | Arranges the six regions (toolbar, toolbox, canvas, layers + properties, timeline placeholder) so they fill the window with no page scroll. Registers the Delete/Backspace shortcut. Holds no state. |
| `Toolbar.tsx` | App name, project name, canvas size; disabled Preview and Export placeholders. |
| `Toolbox.tsx` | One button per element type. Calls `addElement(type)`. |
| `CanvasWorkspace.tsx` | Scrollable work area. Holds the unclipped **frame**, which holds the clipped **stage** (the 960×540 artboard) and the selection overlay. Renders every element in array order. Pointer-down on empty space calls `selectElement(null)`. |
| `CanvasElementView.tsx` | Draws one element (`memo`). Pointer-down or Enter/Space calls `selectElement(id)`. |
| `SelectionOverlay.tsx` | The **only** file that imports `react-moveable`. Draws drag/resize/rotate handles and turns gestures into `updateElement` commands. |
| `LayersPanel.tsx` | Lists elements front-first; a row click calls `selectElement(id)`. |
| `PropertiesPanel.tsx` | Edits X, Y, width, height, rotation, opacity of the selected element, and deletes it. |
| `PropertyInput.tsx` | One number field: temporary draft text and error in local state; the real value comes from the store. |
| `TimelinePlaceholder.tsx` | Reserves space for the future timeline. No behaviour. |
| `propertyFields.ts` | Pure: field definitions, text → number parsing, display ↔ stored units (opacity %), and `commitFieldText`, which sends the number to `updateElement`. |
| `shortcuts.ts` | Pure: the rules for when Delete/Backspace may delete (never while typing). |
| `useDeleteShortcut.ts` | Wires `shortcuts.ts` to the window and calls `deleteSelectedElement`. |
| `geometry.ts` | Pure: rounds gesture numbers to 2 decimals. |
| `elementCss.ts` | Pure: `CanvasElement` → CSS (`translate(x, y) rotate(deg)` from `left:0; top:0`). |
| `layerOrder.ts` | Pure: reverses `elements` for the layers list. |
| `elementMeta.ts` | Icon and label per element type. |
| `reportFailure.ts` | Logs a failed `Result` instead of dropping it silently. |

### Selection stays in sync because there is one copy of it

The canvas and the layers panel both read `selectedElementId` from `editorStore` and both change it through the same `selectElement` command. Neither keeps its own copy, so they cannot disagree. The properties panel and the selection overlay read the same value.

```
click element on canvas ─┐
click row in layers     ─┼─► selectElement(id) ─► editorStore.selectedElementId ─┬─► canvas highlight
click empty workspace   ─┘   (or null)                                          ├─► layers highlight
                                                                                 └─► properties summary
```

### Stacking

`project.elements` is stored back → front. The canvas draws in that order, so later elements paint on top with no z-index. The layers panel shows the reversed list.

### Two-way sync: canvas gestures ↔ properties inputs

There is no sync code, because there is one copy of the data (the element in `projectStore`) and three things that read and write it through the same command:

```
drag / resize / rotate handle ─┐                       ┌─► element on canvas (elementCss)
(SelectionOverlay)             ├─► updateElement(id, patch) ─► projectStore ─┼─► handles (updateRect after render)
type in a properties field ────┘   validated by the domain                   └─► properties numbers (when not being edited)
(PropertyInput)
```

A rejected patch (invalid number) changes nothing anywhere.

### Clipping, and why the handles are still visible

```
canvas-workspace (scrolls)
  └─ frame        position: relative, NOT clipped, the 960×540 box
       ├─ stage   position: absolute, overflow: hidden   ← elements live here, cut off at the canvas edge
       └─ overlay (Moveable)                             ← sibling of the stage, so never cut off
```

The overlay is a sibling of the stage, not a child. Moveable is given `container={frame}`: without it Moveable measures positions in page coordinates but places its handles inside the (offset) frame, so everything is drawn shifted by the frame's position. That bug was found by the browser tests, not by unit tests.

### Property inputs: authoritative data vs temporary drafts

| | Authoritative | Temporary |
|---|---|---|
| What | The element's `x`, `y`, `width`, … | The text being typed, and its error message |
| Where | `projectStore` | `useState` inside `PropertyInput` |
| Saved | Yes (later) | Never |

While a field is not being edited it shows the store's value, so canvas drags update the numbers live. While typing it shows the draft, so text is never rewritten under the cursor. Each keystroke goes through `commitFieldText`:

1. The text is parsed to a number (UI concern). `"abc"`, `""`, `"1e3"` are rejected here.
2. The display unit is converted to the stored unit (opacity 0–100 % → 0–1).
3. The number is passed to `updateElement`. The **domain** decides whether it is in range, using `LIMITS`. The panel contains no limits of its own, so it cannot disagree with the rest of the app.

A valid value is applied immediately; an invalid one is not applied, and the field shows the message. Leaving the field or pressing Escape discards the draft and shows the stored value. The inputs are keyed by element id, so changing the selection also discards any draft.

### Delete shortcuts

`useDeleteShortcut` listens for `keydown` on the window and applies `isDeleteShortcut` (`shortcuts.ts`). It ignores the key when the target is an input, textarea, select or contenteditable, when Ctrl/Meta/Alt is held, during IME composition, and on auto-repeat. It then calls the `deleteSelectedElement` command. The Delete button in the properties panel calls `deleteElement` instead of the shortcut.

### Known limitations

- The stage is shown at 100% (no zoom or fit-to-window). When the window is smaller than the stage plus its margins, the workspace scrolls inside itself.
- Gestures write to the store on every mouse move, with no batching. This is fast enough for the current size, but each move is a store update, which matters once undo/redo exists (a whole drag should become one undo step).
- Rotation is stored as given (it is not wrapped to ±180°), up to ±3600°. A drag that would exceed a limit is rejected silently.
- Failed commands from buttons are logged to the console only. There is no notification UI yet.
- Handles are drawn in the app accent colour and use Moveable's default sizes. There is no snapping, no Shift to keep aspect ratio and no multi-select.

## 4. Data flow

### Example: adding a rectangle (Checkpoint 2 will wire this to a button)

```
Toolbox button click
   │
   ▼
editorCommands.addElement('rectangle')
   │  createElement(project, 'rectangle')        ← domain, pure
   ▼
projectStore.addElement(element)
   │  addElementToProject(project, element)      ← domain: Zod check, duplicate-id check, Immer push
   │  ├─ fail  → return error, state unchanged
   │  └─ ok    → set({ project: newProject })
   ▼
editorStore.setSelectedElementId(element.id)     ← only if the add succeeded
   ▼
React re-renders the components subscribed to the changed slices
```

### Example: changing a value

```
editorCommands.updateElement(id, { x: 'abc' })
   → projectStore.updateElement → updateElementInProject
       → elementPatchSchema.safeParse        ← rejects 'abc', returns fail('X must be a number')
       → state unchanged
```

### Rule of thumb

- Input comes in as `unknown` → validated by Zod → turned into a new project by an Immer operation → stored if `ok`.
- Reads go the other way: components select the slice of state they need.

## 5. Concepts used

- **Pure function**: same input, same output, no side effects, input not modified.
- **Immutability via Immer** (`produce`): copy-on-write structural sharing.
- **Runtime validation** with Zod (`safeParse`, `strictObject` to reject unknown keys, `.partial()` for patches).
- **Result type** (`ok` / `fail`): errors as values.
- **Store and command pattern**: stores hold state; commands are the single entry point for changes.
- **Selectors** (Zustand): components subscribe to a slice and re-render only when it changes.
- **Stable IDs** (UUID): elements are referenced by id, never by array index, so reordering or deleting never breaks a reference.
- **Stacking by array order**: index 0 is the back.

## 6. React Moveable and the `checkResizableError={false}` workaround

**Status:** first confirmed in a throwaway browser spike (23 of 23 checks, with and without StrictMode), then in the real editor by `scripts/browser-verify/suites/transforms.mjs`, which resizes every handle at six rotation angles. As a negative control, switching the option back on makes 7 of those resize checks fail. The code and its explanation live in `src/ui/SelectionOverlay.tsx`, and `uiBoundary.test.ts` fails if either is removed.

### The problem

`react-moveable` manages drag, resize and rotate handles around a DOM element. By default, after a resize event it:

1. Fires `onResize` with the new size.
2. Measures the element's real DOM size immediately afterwards.
3. If the measured size differs from what it computed, fires a **second, corrective** `onResize` with the measured size.

React applies our new size only on the **next** render, so at step 2 the DOM still has the **old** size. Moveable treats that stale size as truth and overwrites our state with it. Result: the element snaps back, or resizes break entirely.

### The fix

```tsx
<Moveable checkResizableError={false} ... />
```

This turns off the corrective step. React state is then the only source of geometry, which is what the architecture requires.

### What must still hold

- The element is positioned only with `transform: translate() rotate()`, so Moveable and React agree on geometry.
- After geometry changes, call `moveable.updateRect()` in a `useLayoutEffect`, so the handles follow the element.
- Moveable events call **commands** (`updateElement`), they do not keep their own copy of position or size.
- Give Moveable `container={frame}` (see "Clipping" above).
- Resizing a rotated element needs `event.setOrigin(['%', '%'])` and `event.dragStart.set([x, y])` in `onResizeStart`, so the opposite side stays fixed on screen at any angle.
- The target is passed as a CSS selector (`[data-element-id="…"]`) so Moveable resolves it after React commits the DOM. A freshly added element does not exist in the DOM yet while the overlay renders.

### Risk to watch

If a future version of `react-moveable` changes this option's behaviour, resizes will break again. Run `npm run verify:browser` after any upgrade of it.

## 7. Testing

| Test file | What it covers |
|---|---|
| `domain/schema.test.ts` | Valid and invalid values, limits, unknown keys rejected. |
| `domain/elementFactory.test.ts` | Defaults, naming, cascade placement. |
| `domain/projectOperations.test.ts` | Add, update, remove, duplicate ids, immutability. |
| `domain/domainBoundary.test.ts` | Import and browser-global rules for `src/domain/`. |
| `state/editorCommands.test.ts` | Commands across both stores. |
| `ui/elementCss.test.ts` | Element → CSS: transform order, circle rounding, label alignment, no mutation. |
| `ui/layerOrder.test.ts` | Front-first ordering, no mutation. |
| `ui/editorFlow.test.ts` | Toolbox → canvas → layers flows and selection sync, through the real stores and commands. |
| `ui/uiBoundary.test.ts` | UI files hold no state logic; `react-moveable` appears only in `SelectionOverlay.tsx`; the `checkResizableError={false}` workaround is present. |
| `ui/geometry.test.ts` | Rounding of gesture values. |
| `ui/propertyFields.test.ts` | Text parsing, unit conversion, and every invalid-value case against the real store and domain schema. |
| `ui/shortcuts.test.ts` | When Delete/Backspace may and may not fire. |

Component rendering has no unit tests (no DOM test library is installed, by design). It is checked in a real browser:

```
npm run verify:browser                  # all suites
npm run verify:browser -- transforms    # one suite (match on file name)
```

The runner (`scripts/browser-verify/run.mjs`) starts its own Vite server, drives the installed Microsoft Edge through `playwright-core` (a dev dependency that downloads no browser), and writes screenshots to `scripts/browser-verify/output/` (git-ignored). Suites live in `scripts/browser-verify/suites/`:

| Suite | Covers |
|---|---|
| `layout-selection` | Regions, rendering, selection sync, no page scroll at three window sizes, text contrast. |
| `properties` | Valid edits, two-way sync, every invalid-input case, drafts, Escape, selection change. |
| `deletion` | Delete/Backspace, never while typing, the button, repeated and empty-selection presses. |
| `transforms` | Move, resize (all 8 handles) and rotate at many angles, repeated gestures, selection changes, clipping. |

Environment variables: `VERIFY_PORT` (default 5199), `VERIFY_URL` (use a running server), `EDGE_PATH` (path to `msedge.exe` if Playwright cannot find Edge).

## 8. Planned additions (not yet built)

- **Checkpoint 4:** full verification pass, remaining docs (`PRODUCT_SPEC.md`, `DATA_MODEL.md`, `ROADMAP.md`), final review.
- **Later phases:** playback, keyframes, AI, MCP, auth, backend, code export. Not in Phase 1.
