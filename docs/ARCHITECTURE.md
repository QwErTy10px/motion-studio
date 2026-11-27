# Architecture

Written for: a developer (or the project owner, who is learning) who needs to understand how the Checkpoint 1 code fits together before the UI is added.

Status: describes the **current** code (domain and state layers, Checkpoint 1). The UI layer is added in Checkpoint 2 and will be documented here then.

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

## 3b. UI layer (`src/ui/`, added in Checkpoint 2)

| File | Responsibility |
|---|---|
| `EditorLayout.tsx` | Arranges the five regions. Holds no state. |
| `Toolbar.tsx` | App name, project name, canvas size; disabled Preview and Export placeholders. |
| `Toolbox.tsx` | One button per element type. Calls `addElement(type)`. |
| `CanvasWorkspace.tsx` | Scrollable work area and the 960×540 stage. Renders every element from the project store in array order. Pointer-down on empty space calls `selectElement(null)`. |
| `CanvasElementView.tsx` | Draws one element (`memo`). Pointer-down or Enter/Space calls `selectElement(id)`. |
| `LayersPanel.tsx` | Lists elements front-first; a row click calls `selectElement(id)`. |
| `PropertiesPanel.tsx` | Placeholder: shows the selected element's name and type, read-only. Editing comes in Checkpoint 3. |
| `elementCss.ts` | Pure: `CanvasElement` → CSS (`translate(x, y) rotate(deg)` from `left:0; top:0`). |
| `layerOrder.ts` | Pure: reverses `elements` for the layers list. |
| `elementMeta.ts` | Icon and label per element type. |
| `reportFailure.ts` | Logs a failed `Result` instead of dropping it silently. |

### Selection stays in sync because there is one copy of it

The canvas and the layers panel both read `selectedElementId` from `editorStore` and both change it through the same `selectElement` command. Neither keeps its own copy, so they cannot disagree. The properties placeholder reads the same value.

```
click element on canvas ─┐
click row in layers     ─┼─► selectElement(id) ─► editorStore.selectedElementId ─┬─► canvas highlight
click empty workspace   ─┘   (or null)                                          ├─► layers highlight
                                                                                 └─► properties summary
```

### Stacking

`project.elements` is stored back → front. The canvas draws in that order, so later elements paint on top with no z-index. The layers panel shows the reversed list.

### Known limitations

- The stage is shown at 100% (no zoom or fit-to-window). In a window narrower than about 1100 px the workspace scrolls.
- Elements outside the 0–960 / 0–540 area are not clipped.
- Failed commands are logged to the console only. There is no notification UI yet.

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

**Status:** confirmed in a browser spike (headless Edge, 23 of 23 checks passed, with and without StrictMode). The spike is `spikes/moveable-compat/main.tsx`.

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

### Risk to watch

If a future version of `react-moveable` changes this option's behaviour, resizes will break again. Re-run the browser spike after any upgrade.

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
| `ui/uiBoundary.test.ts` | UI files hold no state logic (import and call rules). |

Component rendering has no unit tests (no DOM test library is installed, by design). It is checked in a real browser: see the Checkpoint 2 report.

## 8. Planned additions (not yet built)

- **Checkpoint 3:** properties panel, `SelectionOverlay` (react-moveable), delete shortcut. Spike removed.
- **Later phases:** playback, keyframes, AI, MCP, auth, backend, code export. Not in Phase 1.
