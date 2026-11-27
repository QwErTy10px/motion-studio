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
| `LayersPanel.tsx` | Lists elements front-first; a row (`LayerRow`, memoised on primitive props) click calls `selectElement(id)`. |
| `PropertiesPanel.tsx` | Edits X, Y, width, height, rotation, opacity of the selected element, and deletes it. |
| `PropertyInput.tsx` | One number field: temporary draft text and error in local state; the real value comes from the store. |
| `TimelinePlaceholder.tsx` | Reserves space for the future timeline. No behaviour. |
| `propertyFields.ts` | Pure: field definitions, text → number parsing, display ↔ stored units (opacity %), and `commitFieldText`, which sends the number to `updateElement`. |
| `shortcuts.ts` | Pure: the rules for when Delete/Backspace may delete (never while typing). |
| `useDeleteShortcut.ts` | Wires `shortcuts.ts` to the window and calls `deleteSelectedElement`. |
| `geometry.ts` | Pure: rounds gesture numbers to 2 decimals. |
| `pointer.ts` | Pure: whether a press on the workspace should clear the selection (not on a scrollbar, not a right-click). |
| `useSelectedElement.ts` | Hook: the selected element (selection from the editor store, data from the project store). |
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

The full list, with technical debt and suggested fixes, is in [ROADMAP.md](ROADMAP.md). The ones that shape this layer:

- The stage is shown at 100% (no zoom or fit-to-window). When the window is smaller than the stage plus its margins, the workspace scrolls inside itself.
- Gestures write to the store on every mouse move, with no batching (TD-1). That is fast enough, but each move is a store update, which matters once undo/redo exists (a whole drag should become one undo step).
- Rotation is stored as given (it is not wrapped to ±180°), up to ±3600°. A drag that would exceed a limit is rejected silently.
- Failed commands from buttons are logged to the console only. There is no notification UI yet.
- Drag handles are pointer-only. There is no snapping, no Shift to keep aspect ratio and no multi-select.

## 4. Data flow

### Example: adding a rectangle (toolbox button)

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
- **Memoisation** (`memo`): a component skips re-rendering when its props are unchanged. It only pays off when the props are stable, which is why `LayerRow` takes primitives and canvas elements rely on Immer keeping unchanged objects identical.
- **Derived state**: the reversed layer list and the selected element are computed from the stores, never stored a second time.
- **Controlled inputs with a draft**: a field shows either the stored value or the user's draft text, never both.
- **Event boundaries**: `stopPropagation` on elements and on the overlay keeps "click on empty canvas" separate from "click on something".
- **Clipping and stacking contexts** (CSS): `overflow: hidden` on the stage clips elements, while the overlay is a sibling so it is not clipped.
- **Coordinate spaces**: the data model's canvas space versus page space; Moveable needs its `container` to translate between them.
- **Accessibility basics**: landmarks, accessible names, focus order, `:focus-visible`, and WCAG contrast ratios.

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

Three layers, because each catches different mistakes.

### Unit tests (`npm test`)

| Test file | What it covers |
|---|---|
| `domain/schema.test.ts` | Valid and invalid values, limits, unknown keys rejected. |
| `domain/elementFactory.test.ts` | Defaults, naming, cascade placement. |
| `domain/projectOperations.test.ts` | Add, update, remove, duplicate ids, immutability. |
| `domain/domainBoundary.test.ts` | Import and browser-global rules for `src/domain/`. |
| `domain/dataModelDoc.test.ts` | The JSON example and limits in `docs/DATA_MODEL.md` match the real schema. |
| `state/editorCommands.test.ts` | Commands across both stores. |
| `ui/elementCss.test.ts` | Element → CSS: transform order, circle rounding, label alignment, no mutation. |
| `ui/layerOrder.test.ts` | Front-first ordering, no mutation. |
| `ui/editorFlow.test.ts` | Toolbox → canvas → layers flows and selection sync, through the real stores and commands. |
| `ui/uiBoundary.test.ts` | UI files hold no state logic; `react-moveable` appears only in `SelectionOverlay.tsx`; the `checkResizableError={false}` workaround is present. |
| `ui/geometry.test.ts` | Rounding of gesture values. |
| `ui/propertyFields.test.ts` | Text parsing, unit conversion, and every invalid-value case against the real store and domain schema. |
| `ui/shortcuts.test.ts` | When Delete/Backspace may and may not fire. |
| `ui/pointer.test.ts` | Which presses on the workspace clear the selection (not scrollbars, not right-click). |

Component rendering has no unit tests (no DOM test library is installed, by design; see TD-11 in the roadmap).

### Browser tests (`npm run verify:browser`)

```
npm run verify:browser                  # all suites
npm run verify:browser -- transforms    # one suite (match on file name)
```

The runner (`scripts/browser-verify/run.mjs`) starts its own Vite server, drives the installed Microsoft Edge through `playwright-core` (a dev dependency that downloads no browser), and exits non-zero if any check fails. Edge is launched **with scrollbars**, because Playwright hides them by default in headless mode and real users do not. Each suite gets fresh pages, and a final check in every suite fails on any console or page error.

| Suite | Covers |
|---|---|
| `layout-selection` | Regions, rendering, selection sync, no page scroll at three window sizes, text contrast on key labels. |
| `properties` | Valid edits, two-way sync, every invalid-input case, drafts, Escape, selection change. |
| `deletion` | Delete/Backspace, never while typing, the button, repeated and empty-selection presses. |
| `transforms` | Move, resize (all 8 handles, grow and shrink) and rotate at many angles, repeated gestures, rejected gestures, selection changes, clipping. Expected values are computed independently from geometry. |
| `robustness` | A scrolled workspace, window resizing, scrollbar and right-click presses, extreme positions. |
| `accessibility` | Landmarks and headings, accessible names, Tab reachability and order, visible focus, keyboard activation, and a contrast audit of every visible text item in three states. |
| `screenshots` | Not a test. Opt-in (`npm run screenshots`); writes the images in `docs/images/`. |

Environment variables: `VERIFY_PORT` (default 5199), `VERIFY_URL` (use a running server), `EDGE_PATH` (path to `msedge.exe` if Playwright cannot find Edge).

The browser tests have found real bugs that no unit test could have: handles drawn offset from the element (missing Moveable `container`), the workspace deselecting on a scrollbar press or right-click, and text slightly under the contrast limit on a selected layer row.

### Measurement tools

| Command | Purpose |
|---|---|
| `npm run perf:browser` | Production build; times a real drag at 24, 100 and 300 elements and counts unchanged elements touched. |
| `npm run analyze:bundle` | Attributes the minified bundle bytes to packages using a source map. |

## 8. Accessibility

What is built and how it is checked (`accessibility` suite):

- **Structure:** one `h1`, one `header`, one `main`, one labelled `nav`, one labelled `aside`, labelled `section`s; page language and title.
- **Names:** every button and input has an accessible name (labels for inputs, `aria-label` for icon buttons, `aria-label` on canvas elements). Decorative icons are `aria-hidden`.
- **Keyboard:** Tab order follows the layout (toolbox, canvas elements, layers, properties, Delete). Enter and Space select a focused canvas element and activate buttons. A complete edit-and-delete flow works without a mouse.
- **Focus:** one shared focus ring (`:focus-visible`, in Tailwind's `base` layer so utilities such as the red invalid ring can override it). Every focused control was checked for a visible indicator.
- **Contrast:** all UI text is at least 4.5:1 in the empty, selected and error states. The faint text colour is chosen against the lightest background it appears on (the tinted selected layer row).
- **Errors:** a validation message is in a `role="alert"` element linked to its input with `aria-describedby`, and the input has `aria-invalid`.

Known gaps: Moveable's drag handles are pointer-only (the properties panel is the keyboard path); screen-reader announcements have not been tested manually; there is no `prefers-reduced-motion` handling (the only motion is a 150 ms colour fade).

## 9. How the architecture supports later phases

> **These are design sketches, not code.** Nothing below is implemented. They show that Phase 1's structure has a place for each future feature, and name what is still missing. Debt IDs refer to `docs/ROADMAP.md`.

### What Phase 1 already fixed on purpose

| Decision | Why it helps later |
|---|---|
| Property names are the data model (`x`, `y`, `width`, `height`, `rotation`, `opacity`) | A keyframe track can name exactly the same properties a patch does. |
| Time in milliseconds, scale `1` = original, transform order translate → rotate → scale | Fixed before any animation code exists, so stored values keep their meaning. This is also GSAP's order. |
| Immutable project updates (Immer) with structural sharing | Cheap snapshots for undo; cheap change detection for rendering. |
| Every change goes through one command → one `apply()` in the store | One place to add history, validation, logging or permission checks. |
| `Result` with a one-sentence error; `unknown` inputs validated by Zod | Exactly what an AI tool needs to return when it sends a bad value. |
| Domain code has no UI or browser dependency (tested) | Runs in a Node MCP server unchanged. |
| Selection is UI state, outside the project | Saved files and history are not polluted by it. |
| `schemaVersion` on the project | Migration path for the animation data. |
| Rendering is a pure function of one element (`elementCss`) | The same renderer can draw an element at any moment in time. |

### Animation tracks and keyframes

Data (project schema version 2, with a pure `migrateV1toV2`):

```ts
interface Keyframe { timeMs: number; value: number; easing: string /* e.g. 'linear', 'ease-in' */ }
interface Track    { id: string; elementId: string; property: 'x' | 'y' | 'width' | 'height' | 'rotation' | 'opacity'; keyframes: Keyframe[] }
// MotionProject gains:  tracks: Track[];  durationMs: number
```

- An element's stored values stay its **base** values. A track overrides one property over time.
- A pure `valueAt(track, timeMs)` and `resolveElementAt(project, elementId, timeMs)` live in `src/domain` and are unit-tested without a browser, as Phase 1's operations are.
- The canvas renders `elementCss(resolveElementAt(project, id, currentTimeMs))`. `elementCss` already takes a plain element, so the renderer does not change.
- `currentTimeMs` and `isPlaying` belong in `editorStore` (temporary UI state), never in the project.
- Editing while the playhead sits on an animated property becomes "set a keyframe". The **command** layer decides that (`updateElement` → `setKeyframe`), which is why UI code must keep calling commands rather than touching stores.
- Validation reuses the same ranges (`LIMITS`) for keyframe values.

Still missing: the schema and operations above; a timeline UI; the selection overlay must read the *resolved* element (it currently reads the stored one); and per-element subscriptions (TD-12) so that updating many elements each frame stays cheap.

### Playback

- A `requestAnimationFrame` loop (in a hook) advances `currentTimeMs` in `editorStore`. Because evaluation is a pure function of time, playback, scrubbing and export all use the same code.
- Alternatively build a GSAP timeline from the tracks for preview or export; the stored conventions already match.
- During playback the overlay should hide or lock, and gesture commands should be disabled.

### Undo and redo

- The project is immutable, so the simplest correct history is a **stack of previous project objects**. Structural sharing means unchanged elements are not copied, so 100 snapshots are cheap. (Immer's `produceWithPatches` is an alternative that stores small patches instead.)
- Recording happens in the one place every change passes through: `apply()` in `projectStore` (or in the commands).
- **Gestures need a start and an end** so a whole drag is one undo step. Today Moveable events each write to the store (TD-1). The fix is `beginGesture` / `endGesture` commands, called from Moveable's start/end events, with all writes in between coalesced into one history entry.
- Selection is not part of history (it is in `editorStore`).
- An AI or MCP action that changes several things should also be one history step, which the same transaction mechanism provides.

### AI and MCP

- **Tools are commands.** `addElement(type)`, `updateElement(id, patch)`, `deleteElement(id)` already take plain values and return `Result`. New operations (keyframes, text edits) join the same list.
- **Inputs are already untrusted.** Patches are `unknown`, validated by strict Zod schemas that name valid ranges. A bad value returns one readable sentence, which is what a tool returns to a model.
- **Tool definitions can come from the schemas.** Zod 4 can emit JSON Schema (`z.toJSONSchema`); confirm against the installed version when implementing.
- **Reading state:** the project is plain JSON, and `docs/DATA_MODEL.md` is the vocabulary a model needs (units, origin, stacking, ranges).
- **Running headless:** an MCP server in Node imports `src/domain` directly (the boundary test guarantees it has no browser dependency). Commands currently use module-level Zustand singletons (TD-2); a store factory, or a small "session" object that owns a project, removes that coupling. Zustand's vanilla stores also run in Node.
- **Still missing:** persistence (a server must load and save something), schema invariants for untrusted files (TD-3), patching of `name`, `text` and `style` (TD-4), and addressing elements by id in every tool (already the rule; names are not unique, TD-10).
- **RAG, authentication and a backend** are independent of the editor. Nothing in the architecture blocks them, and nothing here prepares for them beyond keeping the domain portable.

## 10. Performance observations

Measured with `npm run perf:browser`: production build, a real mouse drag of one selected element (120 mouse moves), Edge, one development machine. Numbers are for comparison on the same machine, not absolute. Sizes in this document are in kB of 1000 bytes, as Vite prints them.

| Elements on canvas | Main-thread task per mouse move | of which JavaScript | Other elements' DOM touched |
|---|---|---|---|
| 24 | 4.4 ms | 2.2 ms | 0 |
| 100 | 5.0 to 5.2 ms | 2.1 to 2.3 ms | 0 |
| 300 | 6.3 to 6.4 ms | 2.3 ms | 0 |

(Two runs. A 16 ms budget is one frame at 60 Hz.)

What the review found and changed:

- **Layer rows re-rendered on every mouse move.** The row received the whole element object, which changes whenever x or y changes. Rows now take only name, type and selection (primitives) and are `memo`'d (`LayerRow`). At 300 elements, task time per move fell from 12.1 ms to about 6.3 ms and JavaScript time from 6.6 ms to 2.3 ms, and JavaScript time no longer grows with the number of elements. (Single baseline run versus two final runs.)
- **The "find the selected element" selector was written twice** (properties panel and overlay). It is now one hook, `useSelectedElement`, which returns the same object until that element changes.
- **Already efficient, kept:** canvas elements are `memo`'d and Immer keeps unchanged elements' identity, so dragging one element touches **no other element's DOM** at any size tested (a `MutationObserver` counts this).

Remaining cost and limits:

- The workspace still loops over every element on each change (memoised children skip rendering, the loop remains). It is cheap at 300 elements and would matter beyond roughly a thousand (TD-12).
- `StrictMode` doubles renders in the development server, so development timings look worse than production. Measure production.
- Layout and style recalculation is about 0.4 to 0.6 ms per move and does not depend on element count.
- Gestures update the store on every move without batching (TD-1). That is acceptable for speed and is a problem only for undo.

## 11. Bundle size

`vite build` warns that a chunk is larger than 500 kB after minification. The single JavaScript file is **566 kB minified, 178 kB gzip**. `npm run analyze:bundle` attributes the minified bytes to packages through the source map:

| Contributor | Minified | Share |
|---|---|---|
| react-dom | 207 kB | 37 % |
| **react-moveable and 13 helper packages** (gesto, @daybrush/utils, @scena/*, @egjs/*, overlap-area, css-styled, …) | 223 kB | 40 % |
| zod | 84 kB | 15 % |
| App code (`src/`) | 18 kB | 3 % |
| immer | 9 kB | 1.7 % |
| react, scheduler | 12 kB | 2 % |
| lucide-react (4 icons used) | 5 kB | 1 % |
| zustand | < 1 kB | < 1 % |

Before Checkpoint 3 the bundle was 331 kB: adding Moveable accounts for the growth.

**Options considered, none applied:**

| Option | Effect | Cost | Verdict |
|---|---|---|---|
| Lazy-load `SelectionOverlay` (`React.lazy`) | Moves about 40 % of the bundle out of the initial load. | Moveable is needed the moment the first element is added, so the saving is only the initial parse. Adds a loading state and a possible flash. | Possible later; the file is already isolated, so it is a small change. |
| Split vendor chunks (`manualChunks`) | Better caching across deploys. | No size change. | Useful once there are deployments. |
| `zod/mini` (tree-shakeable) | Could cut part of Zod's 84 kB. | Rewrites every schema. | Not worth it now. |
| Raise `chunkSizeWarningLimit` | Silences the warning. | Hides information. | Not done. |
| Replace react-moveable | Largest saving. | Reimplements drag, resize and rotate, including the rotated-resize maths. | **Excluded by decision.** |

The honest summary: the warning reflects React 19, a full-featured transform library and a runtime validator doing what they should. 178 kB gzip is acceptable for an editor application, and not a defect.
