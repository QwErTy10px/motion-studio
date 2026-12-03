# Architecture

Written for: a developer (or the project owner, who is learning) who needs to understand how the code fits together.

Status: describes the **current** code: the Phase 1 editor, plus Phase 1.5 Checkpoint 1 (stores and commands created per session, stricter validation, a migration framework) Checkpoint 2 (undo/redo with gesture transactions) Checkpoint 3 (editing names, text and style) Checkpoint 4 (saving in the browser's IndexedDB with autosave), Checkpoint 5 (several projects, and JSON import and export) and Checkpoint 6 (accessibility review, final verification). Phase 1 and Phase 1.5 are complete. Phase 2 (animation) is under way: **Checkpoint 1, the animation data model (schema version 2, the migration from version 1 and the pure operations on tracks and keyframes), is built and approved**. **Checkpoint 2, the animation engine (easing, track interpolation and element and frame evaluation, as pure functions), is built and approved.** Playback and the timeline are not: everything about them in this document is a plan, not code.

## 1. Layers at a glance

```
            ┌──────────────────────────────────────┐
            │  UI (src/ui/)                         │  React components, react-moveable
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

A fourth layer, `src/persistence/`, saves projects to the browser's IndexedDB (Checkpoint 4). Its rule is enforced by `persistence/persistenceBoundary.test.ts`: it may import only the domain and the `idb` package, never React, Zustand, the state layer or the UI. The state layer may refer to it only through `import type` (the repository interface), and the UI not at all (it sees the save status through `useStores.ts` and calls `state/persistenceCommands.ts`), so storage can be swapped or moved behind a server later. The one place that chooses the real storage is `src/main.tsx`, the composition root.

## 2. Domain layer (`src/domain/`)

| File | Responsibility |
|---|---|
| `types.ts` | TypeScript types: `ElementType`, `ElementStyle`, `CanvasElement`, `CanvasSettings`, `MotionProject`, and the animation types `AnimationTrack`, `Keyframe`, `ProjectAnimation`, `AnimatableProperty`, `EasingName` (with the lists `ANIMATABLE_PROPERTIES` and `EASING_NAMES`). Header comment is the **data conventions** source of truth, including what an easing means. |
| `schema.ts` | Zod schemas (`canvasElementSchema`, `motionProjectSchema`, `elementPatchSchema`, and the animation schemas `keyframeSchema`, `animationTrackSchema`, `projectAnimationSchema`), the `LIMITS` table (including scale, duration, keyframe counts and id length), and `firstErrorMessage`. The element and project schemas also apply the cross-field rules from `projectValidation.ts` and trim names. |
| `projectValidation.ts` | Rules that compare fields and so do not fit in a single-field schema: unique element ids, `text` only on text and button elements, and the animation rules (tracks point at real elements, unique track and keyframe ids, one track per element and property, strict time order, nothing past the end). Plain functions with no Zod, wired into `schema.ts`. |
| `migrations.ts` | `CURRENT_SCHEMA_VERSION` (2), the `MIGRATIONS` registry (one step, 1 to 2: adds `scale: 1` and an empty animation) and `migrateProject`: upgrades old saved data one version at a time, refuses data from a newer app. |
| `projectJson.ts` | `parseProject`, `parseProjectJson`, `serializeProject`. `parseProject` (migrate, then validate) is the single gate for any project that did not come from our own code. |
| `result.ts` | `Result<T>` type with `ok()` and `fail()`. Expected failures are values, not exceptions. |
| `elementFactory.ts` | `createElement`, `nextElementName`. Builds new elements with per-type defaults, centred on the canvas and cascaded. Does **not** add them to a project. |
| `ids.ts` | The id rules (alphabet, 48 and 128 character limits, `isValidId`) and `replacementId`, which invents a valid, unique, deterministic id for a legacy element id during migration. No dependencies, so the schema and the migration share one definition. |
| `easing.ts` | The five easing functions (`EASINGS`: linear, easeIn, easeOut, easeInOut, hold): cubic polynomials from straight-line progress to eased progress, exact at 0 and 1, never decreasing, never outside 0 to 1, finite for any input. |
| `interpolation.ts` | `evaluateTrack(track, time)`: the value of one track at a time (binary search for the segment, held before the first and after the last keyframe, exact at keyframes, the earlier keyframe's easing, unwrapped rotation) and `findSegmentStart`. Trusts a validated track and does no validation, sorting or copying. |
| `frame.ts` | `evaluateElement`, `evaluateFrame`, `evaluateElementAtTime` and `tracksByElement` (the per-element track index, cached in a `WeakMap` by the project's `tracks` array). Unanimated elements come back as the same objects. |
| `animationOperations.ts` | The pure operations on the animation: `addKeyframe`, `moveKeyframe`, `setKeyframeValue`, `setKeyframeEasing`, `deleteKeyframe`, `deleteTrack`, `toggleKeyframeAt`, `setDuration` (shortening needs `deleteKeyframesAfter`) and `applyElementEditAtTime` (auto-key), plus lookups. They check everything and verify the result against the same rules as the schema. They do not compute values between keyframes (the engine, a later checkpoint). |
| `projectOperations.ts` | `createEmptyProject`, `findElement`, `addElementToProject`, `updateElementInProject`, `removeElementFromProject` (also deletes the element's tracks in the same step). Pure functions. Both add and update validate the element **as a whole** (the update checks the element it would produce), so no operation can create an invalid element. |
| `domainBoundary.test.ts` | Architecture test. Fails if a domain file imports a non-allowed package or uses a browser global. |

### Why these pieces are separate

- **Types vs schemas.** TypeScript types disappear at runtime. A value from a text field or an AI can be anything, so the Zod schema is the runtime check that the value is correct.
- **Pure operations.** A function that takes a project and returns a new one is easy to test, and can be reused by a backend or an MCP tool without any UI.
- **Immer.** The operations write code that looks like mutation (`draft.elements.push(...)`), and Immer produces a new object without touching the original. Unchanged parts keep the same object identity, which lets React skip re-rendering them.
- **`Result` instead of throwing.** The caller must check the result, so a failed change cannot be ignored silently. The UI can show `error`; a future MCP tool can return it to the AI.

## 3. State layer (`src/state/`)

| File | Responsibility |
|---|---|
| `projectStore.ts` | `createProjectStore(initialProject?)`: a Zustand store holding the saved document (`project`). Actions: `addElement`, `updateElement`, `removeElement`, `replaceProject`. |
| `editorStore.ts` | `createEditorStore()`: a Zustand store for temporary UI state: `selectedElementId`. Never saved or exported. |
| `historyStore.ts` | `createHistoryStore()`: holds the undo and redo stacks (and the open transaction) where React can subscribe to them. Data only. |
| `history.ts` | **Pure** undo/redo rules: `recordChange`, `beginTransaction`, `endTransaction`, `cancelTransaction`, `undoStep`, `redoStep`, `sameData`. No stores, no React. |
| `createEditorCommands.ts` | `createEditorCommands(stores)`: builds the commands for one set of stores: `addElement(type)`, `updateElement(id, patch)`, `selectElement(id \| null)`, `deleteElement(id)`, `deleteSelectedElement()`, `loadProject(input)`, `undo()`, `redo()`, `beginTransaction(label)`, `endTransaction()`, `cancelTransaction()`, `runInTransaction(label, run)`. The real logic and the documentation of each command live here. |
| `session.ts` | `createEditorSession({ initialProject?, historyLimit? })`: creates the three stores (project, editor, history) and their commands together. This is the unit that can exist more than once. |
| `appSession.ts` | The **one** session the running app uses. The only module-level session. |
| `editorCommands.ts` | The commands as plain functions bound to the app session. This is what UI code imports: `addElement('circle')`, and so on. |
| `stateBoundary.test.ts` | Architecture test: no React, no UI, no browser globals in `src/state/`. |

### Stores are created, not global

Both stores come from factory functions built on `zustand/vanilla`, which is Zustand without React. Before Phase 1.5 they were module-level singletons: importing the file created the one store everybody shared. That had two costs. Tests had to reset the shared stores by hand, and a server that needed two projects at once (an MCP server with two connections, say) could not have them. Now:

- **Each test creates its own session** with `createEditorSession()`, so nothing leaks between tests and nothing needs resetting.
- **The app creates one** in `appSession.ts`. `editorCommands.ts` binds its commands, and `src/ui/useStores.ts` subscribes React to its stores. Those are the only two readers of it (a boundary test enforces this), so UI code did not have to change beyond one import line per file.
- **The state layer has no React in it**, so the same code runs in Node. `stateBoundary.test.ts` enforces that.

A session is the natural place to hang more per-project state. The undo history is created there (Checkpoint 2), so each session has its own; so does the save status (Checkpoint 4).

`replaceProject(project)` swaps in a whole project. It does not validate, on purpose: data from outside goes through `parseProject` first, and restoring an earlier state (undo) must keep that state's object identity so unchanged elements are not re-rendered.

### Two stores, on purpose

| | `projectStore` | `editorStore` |
|---|---|---|
| Holds | The document | Temporary UI state |
| Saved / exported | Yes (later) | Never |
| Reset on reload | No (once saved) | Yes |
| Example | Element positions | Which element is selected |

Keeping them apart means a saved file never contains UI state. Undo/redo tracks the document plus the selection, and the selection lives only in the history entries, never in the project.

### Stores contain no business rules

`createProjectStore` has one private helper, `apply(operation)`. It runs a domain function on the current project and stores the result **only if it succeeded**. A rejected change leaves state exactly as it was.

### Commands coordinate both stores

Some actions touch both stores. For example, `addElement(type)`:

1. Builds the element with `createElement` (domain).
2. Adds it via `projectStore.addElement` (which validates and stores it).
3. If that succeeded, selects it in `editorStore`.

Putting this sequence in one command means no component has to remember it.

### Undo/redo history and transactions

**Snapshot history.** Every undoable change remembers the editor as it was *before* the change: the whole project plus which element was selected. Undo puts that snapshot back. Because the project is immutable (each edit makes a new object that shares everything unchanged), keeping up to 100 snapshots is cheap, and restoring one cannot go wrong the way a hand-written "reverse this edit" can. Any future kind of change (keyframes, AI batches) is undoable with no new undo code.

The rules are **pure functions** in `history.ts`, tested without any store. `historyStore.ts` only holds their result (so the Undo and Redo buttons can subscribe to it), and `createEditorCommands.ts` applies them to the stores:

```
 past    [oldest ... newest]   <- Undo restores the newest
 future  [... newest]          <- Redo restores the newest; any new change empties it
 open    the transaction in progress, or null
```

**What records a step.** Each document command (`addElement`, `deleteElement`, `updateElement`) is wrapped by a helper that takes a snapshot, runs the change, and calls `recordChange`. A failed command records nothing. So does one whose result equals the project it started from (`sameData` compares by value, and immutable updates share unchanged parts, so this is cheap). Selecting is not wrapped, so it never creates a step.

**Transactions: one gesture, one step.** A drag makes dozens of updates and typing "120" makes three, but each should be ONE undo step:

1. `beginTransaction(label)` remembers the starting snapshot.
2. Updates made while it is open are applied to the project immediately (so the canvas and the numbers follow the mouse) but nothing is recorded.
3. `endTransaction()` records ONE step, if the project really changed. A click, or a drag that ends where it began, records nothing.
4. `cancelTransaction()` puts the starting snapshot back and records nothing (Escape).

Safety rules, so a transaction can never be stranded: beginning a transaction ends one still open; a document command that is not part of a gesture (add, delete, load) ends the open one first; the overlay and the property fields end theirs when they unmount. `undo` and `redo` are *refused* while one is open (they would otherwise cut a drag in two), which a button click or a field blur cannot hit, because the blur ends the edit first.

`runInTransaction(label, run)` is the same mechanism for code: all of `run`'s changes become one step, and a failed or throwing `run` is rolled back as a whole. Commands that normally close a transaction (add, delete) join it instead. This is how a future animation action or an AI batch becomes one undoable operation.

**Loading a project** (`loadProject`) clears the history: a different document must not be reachable with Undo.

**The gesture lifecycle in `SelectionOverlay`:**

```
mouse down on a handle   -> Moveable onDragStart / onResizeStart / onRotateStart -> beginTransaction('Move' | 'Resize' | 'Rotate')
mouse move (many times)  -> onDrag / onResize / onRotate -> updateElement   (applied, not recorded)
mouse up                 -> onDragEnd / onResizeEnd / onRotateEnd -> endTransaction   (one step, or none)
Escape                   -> window keydown -> cancelTransaction + moveable.stopDrag()   (element back, nothing recorded)
unmount / selection gone -> effect cleanup -> endTransaction
```

After Escape the overlay ignores further `onDrag` events until the button is released, so even if Moveable kept reporting movement the element would not follow. The browser suite proves Moveable does honour `stopDrag()` in this version (0.56.0): the handles stay on the element and a new drag works.

**Property fields.** Focus opens a transaction named "Edit X", every valid keystroke is applied live as before, and leaving the field or Enter closes it (one step, or none if the value ended up unchanged). Escape cancels it, which restores the value from before the edit (PR-4). Switching fields is blur then focus, so each field is its own step. Ctrl+Z inside a field is left to the browser (native text undo).

### Saving: autosave, recovery and conflicts (Checkpoint 4)

**Three parts, three layers.**

| Part | File | Job |
|---|---|---|
| Storage contract | `persistence/repository.ts` | The operations the editor needs: `list`, `load(id)`, `save(project, expectedRevision)`, `remove(id)`, last-opened id. Nothing throws; trouble comes back as a value. |
| Storage | `persistence/indexedDbRepository.ts`, `memoryRepository.ts`, `records.ts` | The real IndexedDB repository (through `idb`), an in-memory twin for tests, and the shared rules for judging a stored record. Both repositories pass the same test suite (`repository.test.ts`). |
| Coordinator | `state/projectPersistence.ts` | Watches the project store, decides when to write, restores at startup, handles failures and conflicts, reports status in the session's `persistence` store. |

**The coordinator is not a second source of truth.** The project store stays the only place the project lives. The coordinator only compares `store.project` with `savedProject` (the very object last written or read). It loads a project only through the `loadProject` command, so everything from storage passes `parseProject` (the repository validates when it reads, and the command validates again; see TD-25).

**When a write happens.**

```
change to the project  ->  timer (1 s, restarted by every change; never later than 5 s after the first change)
timer fires            ->  transaction open?  yes: wait, the end of the transaction schedules it again
                           no: write the project as it is NOW
```

- *Why wait for the end of a transaction:* the disk only ever receives finished edits. A cancelled drag puts the old project back, which is the saved object again, so there is nothing to write and nothing cancelled can be stored.
- *Why "unsaved" is a reference comparison:* the project is immutable, so one `!==` replaces a dirty flag that could drift. Undoing back to the saved object is simply "saved" again.
- *Order of writes:* at most one write is in flight. It sends the project at the moment it starts, never one captured when a timer was set. Edits made meanwhile are covered by exactly one follow-up. So an older save cannot land after a newer one.
- *Failures:* a failed write leaves `savedProject` as it was, so the project stays unsaved, the status is "Save failed" with the reason, and the next change or the Retry button tries again. There is no retry loop.

**Startup.** `main.tsx` calls `startPersistence(createIndexedDbRepository())` before rendering. The status is `loading` and the editor is `inert` (no pointer, keyboard or focus) until it finishes. The coordinator opens the last opened project; if that is missing or damaged it opens the newest readable one; if none can be read it saves the session's empty project as a new record with `save(project, null)` ("create": it can never overwrite anything, damaged or not; if a record already uses that id, the project gets a fresh id and tries again, so the fallback always lands NEXT TO damaged records). Damaged records are counted and mentioned ("2 saved projects could not be opened") and are left exactly as they were. If storage cannot be used at all, the editor starts in memory and says so (ROADMAP L-19).

**Two tabs.** Every record has a `revision`. A save says which revision it last saw, and the repository compares and writes in ONE IndexedDB readwrite transaction, which the browser runs one at a time across tabs, so the check cannot be stale. A mismatch writes nothing and the status becomes "Changed in another tab"; autosave pauses, the local work stays on screen, and the user picks:

- **Load latest (discard mine):** the stored project replaces the local one (through `loadProject`; history is cleared).
- **Keep mine as a copy:** the local project is saved as a new project (`copyProject`, new id, " (copy)" added to the name) and becomes the open project. The other tab's version is not touched.

**Leaving the page.** `ui/usePersistenceLifecycle.ts` calls `flushSave` on `visibilitychange` (hidden) and `pagehide`, and asks the browser to confirm leaving only when work is at risk. A flush writes the project as of the last COMPLETED edit (`committedProject()`: while a transaction is open, the project it remembered when it began, which includes every earlier finished edit). So an unfinished drag or half-typed value never reaches the disk, even when the tab is hidden mid-gesture; finishing the gesture saves it as usual, and cancelling it needs no write. The remaining data-loss window is described in SAVE-12 and ROADMAP L-18.

**Status.** `persistenceStore.ts` holds `idle | loading | saved | unsaved | saving | error | conflict`, a message and a notice. `ui/SaveStatus.tsx` renders it in the toolbar inside a polite live region, with Retry and the two conflict buttons.

### Several projects: switching, deleting, importing (Checkpoint 5)

**Where the code is.** `state/projectManagement.ts` holds the operations (list, create, open, rename, duplicate, delete, import). It adds no storage rule and no new source of truth: it composes the repository, the domain (`importProjectJson`, `renameProject`, `copyProject`) and two primitives that the autosave coordinator exposes, `settle` and `switchTo`. The UI (`ProjectsDialog.tsx`, `ConfirmDialog.tsx`) only shows the list and calls those operations through `state/persistenceCommands.ts`; `ui/fileTransfer.ts` handles the browser's download and file reading.

**Why `settle` and `switchTo` live in the coordinator.** Only the coordinator knows which project autosave is writing to, which revision it last saw, and whether a write is running. Changing the open project touches all of that, so it is the one place allowed to do it.

**Every operation that changes the open project does the same three steps.**

```
1. read and validate the target       a missing or damaged project is refused while nothing has changed
2. settle (the project being left)    finish an open gesture, stop the autosave timer, wait for a write in
                                      flight, then SAVE what is unsaved.
                                      Cannot save (failed write, conflict)?  refuse, with unsaved: true.
3. switchTo (the target)              loadProject (validated, history cleared), selection cleared, a conflict
                                      forgotten, "last opened" updated. Refused if the open project changed
                                      after step 2.
```

- *Why a refusal says `unsaved`:* the dialog then asks "Discard unsaved changes?" in words that name the reason, and repeats the operation with `discardUnsaved`. Unsaved work is never dropped without that choice, and Export JSON stays available as a backup.
- *Why step 3 re-checks:* an edit could slip in between steps 2 and 3. Opening the other project would throw it away silently, so the switch is refused instead and nothing is lost.
- *Stale writes:* step 2 waits for any write in flight and clears the timer, and step 3 starts a new "epoch", so a result from the old project can never touch the new one. Autosave only ever writes to the project that is open.
- *Deleting the open project:* it settles without saving (the changes go with it), opens another project first (the newest readable one, or a new empty project), and only then removes the record. If the switch is refused, nothing is deleted. A deleted project can therefore never be recreated by a pending autosave. If another TAB deletes a project this tab has open, this tab's next save fails the revision check and shows the conflict message (it never recreates the record).
- *Import:* the file is validated first (so a bad file never asks about unsaved work), then gets a NEW project id, is saved, and only then replaces the open project. A failure at any point leaves the open project as it was.
- *Damaged records:* they are listed (the repository returns them flagged), can be downloaded exactly as stored (`readRaw`) and deleted after a confirmation, and can never be opened, renamed, duplicated or overwritten.
- *One at a time:* a second operation while one is running is refused, not queued.

**Dialogs.** Both dialogs are the browser's native `<dialog>` opened with `showModal()`: the editor behind is inert, Tab stays inside, Escape closes. `useEditorShortcuts` ignores keys pressed inside a dialog, so Delete or Ctrl+Z there cannot change the editor behind it.

## 3b. UI layer (`src/ui/`)

| File | Responsibility |
|---|---|
| `EditorLayout.tsx` | Arranges the six regions (toolbar, toolbox, canvas, layers + properties, timeline placeholder) so they fill the window with no page scroll. Registers the keyboard shortcuts. Holds no state. |
| `Toolbar.tsx` | App name, project name, canvas size; the Undo and Redo buttons; disabled Preview and Export placeholders. |
| `HistoryButtons.tsx` | The Undo and Redo buttons. Reads whether there is anything to undo (and its name) and calls `undo` / `redo`. |
| `Toolbox.tsx` | One button per element type. Calls `addElement(type)`. |
| `CanvasWorkspace.tsx` | Scrollable work area. Holds the unclipped **frame**, which holds the clipped **stage** (the 960×540 artboard) and the selection overlay. Renders every element in array order. Pointer-down on empty space calls `selectElement(null)`. |
| `CanvasElementView.tsx` | Draws one element (`memo`). Pointer-down or Enter/Space calls `selectElement(id)`. |
| `SelectionOverlay.tsx` | The **only** file that imports `react-moveable`. Draws drag/resize/rotate handles and turns gestures into `updateElement` commands, wrapped in a history transaction per gesture (Escape cancels it). |
| `LayersPanel.tsx` | Lists elements front-first; a row (`LayerRow`, memoised on primitive props) click calls `selectElement(id)`. |
| `PropertiesPanel.tsx` | Edits the selected element in sections (Element, Content, Transform, Appearance, Typography), showing only the controls that apply to its type, and deletes it. Scrolls inside itself. |
| `PropertyInput.tsx` | One number field: temporary draft text and error in local state; the real value comes from the store. One focus-to-blur session is one history transaction; Escape cancels it. |
| `TimelinePlaceholder.tsx` | Reserves space for the future timeline. No behaviour. |
| `propertyFields.ts` | Pure: field definitions (number, text, colour, font-weight list), text → number parsing, display ↔ stored units (opacity %), which controls each element type shows (`visibleGroups`), and the `commit…` functions, which send a value to `updateElement` as a patch (`{ x }`, `{ name }`, `{ style: { fontSize } }`). They never decide what is valid; the domain does. |
| `TextPropertyInput.tsx` | One text field (name, text, label). Draft and error in local state; live apply; one history step per focus session; Escape cancels. |
| `ColorPropertyInput.tsx` | A colour: picker swatch, hex field and (background only) a "No fill" switch. A picking session is one history step. |
| `SelectPropertyInput.tsx` | A choice from a fixed list (font weight). One focus session is one step. |
| `useEditSession.ts` | The shared "one editing session = one history transaction" behaviour that all the property controls use: begin on focus, end on leaving, cancel on Escape, end if the control unmounts. |
| `shortcuts.ts` | Pure: `matchEditorShortcut` says whether a key press is delete, undo or redo (never while typing). |
| `useEditorShortcuts.ts` | Wires `shortcuts.ts` to the window and calls `deleteSelectedElement`, `undo` or `redo`. |
| `geometry.ts` | Pure: rounds gesture numbers to 2 decimals. |
| `pointer.ts` | Pure: whether a press on the workspace should clear the selection (not on a scrollbar, not a right-click). |
| `useStores.ts` | The hooks `useProjectStore(selector)`, `useEditorStore(selector)` and `useHistoryStore(selector)`: how components **read** the app session's stores. The only UI file allowed to import the session. |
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

A valid value is applied immediately; an invalid one is not applied, and the field shows the message. Leaving the field discards the draft and shows the stored value. Pressing Escape does the same and also **cancels the editing session's transaction**, so the value from before the edit comes back (see "Undo and redo" below). The inputs are keyed by element id, so changing the selection also discards any draft.

### Editing names, text and style (Checkpoint 3)

The patch schema accepts `name`, `text` and a **partial** `style`. `updateElementInProject` merges the style key by key (so changing the font size cannot reset the colour), builds the element the patch would produce, and validates that whole element against the full element schema, which is what refuses `text` on a rectangle and reports a bad colour or size in one sentence. Nothing in the UI knows a limit: the font-weight list only offers values the domain accepts (a unit test checks this), and every other value is sent to the domain and the domain's message is shown.

Every property control follows one pattern (`useEditSession`): focus opens a history transaction, each valid change is applied at once so the canvas and layers list follow, leaving the control ends the transaction (one undo step, or none if the value is unchanged), and Escape cancels it. Text, colour and number fields keep their half-typed draft in local state, exactly as the number fields always did. The colour picker is grouped differently because a picker produces input events continuously: the first change begins a transaction and the browser's native `change` event (the picker closing) ends it.

### Keyboard shortcuts

`useEditorShortcuts` listens for `keydown` on the window and asks `matchEditorShortcut` (`shortcuts.ts`) what the key is: Delete/Backspace, Undo (Ctrl or Cmd+Z) or Redo (Ctrl or Cmd+Shift+Z, Ctrl+Y). It ignores every one of them when the target is an input, textarea, select or contenteditable (so the browser's own text undo keeps working in a field), during IME composition, and on auto-repeat. Delete also ignores any Ctrl/Meta/Alt combination, and undo and redo ignore Alt. It then calls `deleteSelectedElement`, `undo` or `redo`, and swallows the key only if the command did something. The Delete button in the properties panel calls `deleteElement` instead of the shortcut.

### Known limitations

The full list, with technical debt and suggested fixes, is in [ROADMAP.md](ROADMAP.md). The ones that shape this layer:

- The stage is shown at 100% (no zoom or fit-to-window). When the window is smaller than the stage plus its margins, the workspace scrolls inside itself.
- Gestures still write to the store on every mouse move (fast enough, see section 10), but a history transaction around each gesture makes the whole drag one undo step (TD-1, resolved).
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

editorCommands.updateElement(id, { x: 50 })
   → elementPatchSchema.safeParse            ← the patch is valid
   → canvasElementSchema.safeParse(element + patch)   ← and so is the element it would produce
   → Immer applies it, state updated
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
- **Factory and session**: stores and commands are created by functions, grouped in a session. Tests and servers create their own; the app creates one.
- **Single gate for untrusted data**: every project that did not come from our own code goes through `parseProject` (migrate, then validate). Nothing else decides whether outside data is acceptable.
- **Schema migration**: saved data carries a `schemaVersion`; older versions are upgraded one step at a time, newer ones are refused.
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

If a future version of `react-moveable` changes this option's behaviour, resizes will break again. That is why the dependency is **pinned to an exact version** (`0.56.0`, no `^`): a 0.x package may change behaviour in a minor release, and `npm install` must not upgrade it silently. `uiBoundary.test.ts` fails if the pin is loosened. To upgrade on purpose, change the version, then run `npm run verify:browser`.

## 7. Testing

Three layers, because each catches different mistakes.

### Unit tests (`npm test`)

| Test file | What it covers |
|---|---|
| `domain/schema.test.ts` | Valid and invalid values, limits, unknown keys rejected; name trimming, text and font-weight rules, duplicate ids. |
| `domain/projectValidation.test.ts` | The cross-field rule functions (unique ids, text only where it belongs). |
| `domain/ids.test.ts` | The id rules (the alphabet, the edges of the length limits, every kind of refused character), the project id rule, Unicode names and text not being restricted, and `replacementId`. |
| `domain/projectSize.test.ts` | The largest legal project: measured worst-case fixtures (ASCII and Unicode) and the computed upper bound with its facts checked, in characters and UTF-8 bytes, and the import limit to the character. |
| `domain/easing.test.ts` | Every easing against hand-calculated values, ends, order, range, symmetry, out-of-range and NaN input. |
| `domain/interpolation.test.ts` | Track evaluation: the worked example, keyframe times, before and after, single keyframes, hold, fractional times, negative values, rotation beyond one turn, every property's limits, numerical stability over 200 000 random cases, 1 000-keyframe tracks, immutability and determinism. |
| `domain/frame.test.ts` | Element and frame evaluation: identity, base values, several properties and elements, the index and its cache, immutability, 1 000-element and legal-maximum projects. |
| `domain/animationSchema.test.ts` | Schema version 2: a valid animated project, and one test for every rule that refuses a broken one (references, duplicates, order, ranges, limits, scale, ids). |
| `domain/animationOperations.test.ts` | Every animation operation: success, each failure, identity of untouched data, validity of every result, and the cascading delete. |
| `domain/migrations.test.ts` | The migration runner with fake registries (chains, missing steps, throwing steps, newer versions, input never modified), and the real 1 to 2 migration against a real version 1 project kept as a fixture (`domain/fixtures/projectV1.motion.json`). |
| `domain/projectJson.test.ts` | `parseProject` / `parseProjectJson` / `serializeProject`: accepted and refused data, error locations, round-trip. |
| `domain/elementFactory.test.ts` | Defaults, naming, cascade placement. |
| `domain/projectOperations.test.ts` | Add, update, remove, duplicate ids, immutability, whole-element validation. |
| `domain/domainBoundary.test.ts` | Import and browser-global rules for `src/domain/`. |
| `domain/dataModelDoc.test.ts` | The JSON example and limits in `docs/DATA_MODEL.md` match the real schema. |
| `state/createEditorCommands.test.ts` | Every command across both stores, on an isolated session. |
| `state/session.test.ts` | Stores and sessions are independent: two never share a project, selection or id. |
| `state/editorCommands.test.ts` | The exported commands are bound to the app session. |
| `state/stateBoundary.test.ts` | No React, no UI, no browser globals in `src/state/`; only `editorCommands.ts` reads the app session. |
| `persistence/persistenceBoundary.test.ts` | The import rule for the persistence layer (it reads the real files; the rule function is also tested directly). |
| `persistence/repository.test.ts` | The repository contract, run against BOTH the in-memory and the IndexedDB (fake-indexeddb) repositories: save and load, revisions, stale writes, damaged records never loaded or destroyed, list, remove, last opened. |
| `persistence/indexedDbRepository.test.ts` | Database creation and version, two connections (two tabs) and atomic conflicts, a full disk, no IndexedDB at all, a failed open retried. |
| `state/projectPersistence.test.ts` | Autosave with fake timers and a repository the test controls: startup recovery, debounce, max wait, transactions, undo/redo, edits during a save, failures and retry, conflicts and both recovery choices, cleanup. |
| `state/projectManagement.test.ts` | Create, open, rename, duplicate, delete and import on fake timers and a controllable repository: switching with pending, in-flight and unfinished work, history and selection reset, refused switches and the discard choice, conflicts, deleting with pending writes, bad import files, damaged records, export. |
| `domain/projectTransfer.test.ts` | `renameProject`, `importProjectJson` (new id, size, JSON, version), the element limit and `exportFileName`. |
| `testing/lockfile.test.ts` | Every package in `package-lock.json` has entries for everything it depends on (what npm 10's `npm ci` checks; catches the TD-15 problem), and the check itself. |
| `domain/projectCopy.test.ts` | `copyProject`: new id, name suffix, name limit, original untouched. |
| `testing/imports.test.ts` | The import reader that the boundary tests rely on (including a file that starts with a byte-order mark). |
| `ui/elementCss.test.ts` | Element → CSS: transform order, circle rounding, label alignment, no mutation. |
| `ui/layerOrder.test.ts` | Front-first ordering, no mutation. |
| `ui/editorFlow.test.ts` | Toolbox → canvas → layers flows and selection sync, through the real stores and commands. |
| `ui/uiBoundary.test.ts` | UI files hold no state logic and do not import persistence or IndexedDB; only `useStores.ts` imports the app session; `react-moveable` appears only in `SelectionOverlay.tsx`, is pinned to an exact version, and the `checkResizableError={false}` workaround is present. |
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
| `element-editing` | Name, text, label, background and text colour, font size and weight, border radius: which controls each type shows, the canvas and layers list following every edit, invalid input refused, one undo step per edit session for every property with exact restore, Escape, switching selection mid-edit, native text shortcuts, layout at two window sizes, Tab order and focus indicators. |
| `deletion` | Delete/Backspace, never while typing, the button, repeated and empty-selection presses. |
| `transforms` | Move, resize (all 8 handles, grow and shrink) and rotate at many angles, repeated gestures, rejected gestures, selection changes, clipping. Expected values are computed independently from geometry. |
| `robustness` | A scrolled workspace, window resizing, scrollbar and right-click presses, extreme positions. |
| `history` | Undo and redo: toolbar buttons and tooltips, shortcuts (including the Cmd keys), a whole drag, resize or rotation as exactly one step with exact restored geometry, clicks and no-op drags creating nothing, Escape cancelling a gesture, an interrupted gesture, property-field editing as one step, native text undo left alone. |
| `projects` | The Projects dialog on real IndexedDB: create, open, rename, duplicate, delete with confirmation, switching with unsaved work, export (a real download) and import round trip, every kind of bad file, damaged records (backup and delete), failed saves, two tabs, unusable storage, and keyboard shortcuts blocked behind a dialog. |
| `persistence` | Real IndexedDB in Edge: an edit survives a reload; the status at each moment; one write for a burst and for a whole drag, none for a cancelled one; undo and redo saved; a failing disk and Retry; leaving the page; hiding the page mid-drag and mid-typing (only finished edits are written); the loading lock (the first storage open is held back so the Loading state can be inspected); two tabs and both conflict choices; damaged and unreadable storage. Writes are counted by wrapping `IDBObjectStore.put`. |
| `accessibility` | Landmarks and headings, accessible names, Tab reachability and order, visible focus, keyboard activation, and a contrast audit of every visible text item in the empty, selected and error states, with the Projects dialog and its delete confirmation open, with a failed save, with a conflict, and with the Load latest confirmation (and its focus handling). |
| `screenshots` | Not a test. Opt-in (`npm run screenshots`); writes the images in `docs/images/`. |

Environment variables: `VERIFY_PORT` (default 5199), `VERIFY_URL` (use a running server), `EDGE_PATH` (path to `msedge.exe` if Playwright cannot find Edge).

The browser tests have found real bugs that no unit test could have: handles drawn offset from the element (missing Moveable `container`), the workspace deselecting on a scrollbar press or right-click, and text slightly under the contrast limit on a selected layer row.

### Measurement tools

| Command | Purpose |
|---|---|
| `npm run perf:browser` | Production build; times a real drag at 24, 100 and 300 elements and counts unchanged elements touched. |
| `npm run verify:clean-install` | Copies the working tree to a temporary folder and runs a real `npm ci`, typecheck, lint, tests and build there under Node 22 and npm 10, as CI does. |
| `npm run perf:browser` | Drag cost on a production build at 24, 100 and 300 elements; `PERF_COUNTS=1000` (a comma list) measures other sizes. |
| `npm run analyze:bundle` | Attributes the minified bundle bytes to packages using a source map. |

## 8. Accessibility

What is built and how it is checked (`accessibility` suite):

- **Structure:** one `h1`, one `header`, one `main`, one labelled `nav`, one labelled `aside`, labelled `section`s; page language and title.
- **Names:** every button and input has an accessible name (labels for inputs, `aria-label` for icon buttons, `aria-label` on canvas elements). Decorative icons are `aria-hidden`.
- **Keyboard:** Tab order follows the layout (toolbox, canvas elements, layers, properties, Delete). Enter and Space select a focused canvas element and activate buttons. A complete edit-and-delete flow works without a mouse.
- **Focus:** one shared focus ring (`:focus-visible`, in Tailwind's `base` layer so utilities such as the red invalid ring can override it). Every focused control was checked for a visible indicator.
- **Contrast:** all UI text is at least 4.5:1 in the empty, selected and error states. The faint text colour is chosen against the lightest background it appears on (the tinted selected layer row).
- **Errors:** a validation message is in a `role="alert"` element linked to its input with `aria-describedby`, and the input has `aria-invalid`.

**Added in Checkpoint 6:**

- **Lint:** oxlint's `jsx-a11y` rules are on (`.oxlintrc.json`) and report nothing. They found four uses of a `role` where a native element exists: the save status is now an `<output>` (a native live region), and the History group and the Properties sections are `<fieldset>`s. The canvas element keeps `role="button"` on a `div` on purpose (it is the Moveable target, laid out only by `transform`, width and height), with the reason in a comment at the disable.
- **Dialogs:** the Projects dialog and both confirmations are native `<dialog>`s opened with `showModal()`: the page behind is inert, Tab stays inside, Escape closes, focus returns to the opener, and a confirmation focuses Cancel first. Keys pressed inside a dialog never reach the editor shortcuts. When the control that has focus disappears (a rename field closes, a row is deleted) focus is moved to one that exists; a button that is working is `aria-disabled`, not `disabled`, because a disabled button loses focus.
- **Save status:** the status is an `<output>` (polite). A failed save and a conflict also render an `alert` with the reason, so they are announced at once. The Retry button, the two conflict choices and every dialog pass the 4.5:1 contrast audit.
- **Names:** the toolbar's project button has an accessible name that says what it does and contains its visible text ("Projects. Open project: Alpha").
- **"Load latest" confirms** before discarding local changes (`SaveStatus.tsx`, reusing `ConfirmDialog`).

Known gaps: Moveable's drag handles are pointer-only (the properties panel is the keyboard path); screen-reader announcements have not been tested manually; there is no `prefers-reduced-motion` handling (the only motion is a 150 ms colour fade); tooltips (`title`) reach mouse users only, and most state changes other than saving are not announced (ROADMAP L-25 to L-27).

## 9. How the architecture supports later phases

> **These are design sketches, not code.** Nothing below is implemented. They show that Phase 1's structure has a place for each future feature, and name what is still missing. Debt IDs refer to `docs/ROADMAP.md`.

### What Phase 1 already fixed on purpose

| Decision | Why it helps later |
|---|---|
| Property names are the data model (`x`, `y`, `width`, `height`, `rotation`, `opacity`, and `scale` since schema version 2) | A keyframe track names exactly the same properties a patch does. |
| Time in milliseconds, scale `1` = original, transform order translate → rotate → scale | Fixed before any animation code exists, so stored values keep their meaning. This is also GSAP's order. |
| Immutable project updates (Immer) with structural sharing | Cheap snapshots for undo; cheap change detection for rendering. |
| Every change goes through one command → one `apply()` in the store | One place to add history, validation, logging or permission checks. |
| `Result` with a one-sentence error; `unknown` inputs validated by Zod | Exactly what an AI tool needs to return when it sends a bad value. |
| Domain code has no UI or browser dependency (tested) | Runs in a Node MCP server unchanged. |
| Selection is UI state, outside the project | Saved files and history are not polluted by it. |
| `schemaVersion` on the project | Migration path for the animation data (used: version 1 to 2). |
| Rendering is a pure function of one element (`elementCss`) | The same renderer can draw an element at any moment in time. |

### Animation tracks and keyframes

**The data model is built (Phase 2, Checkpoint 1); the rest of this subsection is still a plan.** The shapes, rules and limits are in `docs/DATA_MODEL.md` (project schema version 2, with the pure migration `MIGRATIONS[1]` in `src/domain/migrations.ts`).

```ts
interface Keyframe { id: string; time: number /* whole ms */; value: number; easing: 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'hold' }
interface AnimationTrack { id: string; elementId: string; property: 'x' | 'y' | 'rotation' | 'scale' | 'opacity'; keyframes: Keyframe[] }
// MotionProject gains:  animation: { durationMs: number; tracks: AnimationTrack[] }
```

Decisions behind it, and why:

- **Tracks point at elements by id**, never by name or position, because names are not unique (TD-10, TD-24) and positions change.
- **An element's stored values stay its base values**; while a track animates a property, the track alone decides that property's value.
- **An easing belongs to the segment that STARTS at its keyframe.** Easings never overshoot, so a value between two valid values is always valid.
- **The schema is the gate for animation data too.** A file with a track for a missing element, keyframes out of order or a value out of range is refused, never repaired. The operations in `animationOperations.ts` produce only data the schema accepts (each result is re-checked), so a project that loads can always be edited and saved.
- **Deleting an element deletes its tracks in the same step** (`removeElementFromProject`), so undo, which restores a snapshot of the whole project, brings both back together.
- **Where a track disappears, its value is kept.** Deleting the last keyframe, or shortening the animation so a track loses all its keyframes, writes the value the property had into the element, so nothing visibly jumps.
- **Ids are restricted** (`src/domain/ids.ts`): an element, track or keyframe id is 1 to 48 characters from `A-Z a-z 0-9 . _ : -`, and a project id is 1 to 128 characters of any kind (it is the storage key). Ids are written about 31 000 times in the largest project, so restricting them makes its size a computed bound (9.43 MB, under the 10 MB import limit; `projectSize.test.ts`) instead of whatever a file puts in an id. Version 1 accepted any id, so the 1 to 2 migration replaces element ids that are no longer valid, deterministically (nothing references element ids in version 1).

Built in Checkpoint 2: the pure engine that works out values between keyframes (`evaluateTrack`, `evaluateElement`, `evaluateFrame`; see DATA_MODEL section 8). Still to come (not built): the canvas rendering `elementCss(evaluated element)`, `currentTimeMs` and `isPlaying` in a temporary store (never in the project), a timeline UI, editing at the playhead (the **command** layer will decide that an edit of an animated property becomes a keyframe, which is why UI code must keep calling commands), a selection overlay that reads the *evaluated* element (it reads the stored one now), and per-element subscriptions (TD-12) so that updating many elements each frame stays cheap.

### Playback

- A `requestAnimationFrame` loop (in a hook) advances `currentTimeMs` in `editorStore`. Because evaluation is a pure function of time, playback, scrubbing and export all use the same code.
- Alternatively build a GSAP timeline from the tracks for preview or export; the stored conventions already match.
- During playback the overlay should hide or lock, and gesture commands should be disabled.

### Undo and redo

**Built in Phase 1.5 Checkpoint 2** (see "Undo/redo history and transactions" in section 3).

- History is a **stack of previous snapshots** (project plus selection). Structural sharing means unchanged elements are not copied, so 100 snapshots are cheap. Alternatives considered and rejected: Immer patches (every operation must produce correct inverse patches), per-operation undo functions (duplicate logic that goes stale), and a library such as `zundo` (a new dependency, and we still needed transactions).
- Recording happens in the commands, which every change passes through.
- Gestures use `beginTransaction` / `endTransaction` / `cancelTransaction` from Moveable's start, end and Escape. Selection is saved in each snapshot only so Undo can restore it; it is never part of the project.
- An AI or MCP action, or an animation edit, that changes several things becomes one step with `runInTransaction`. Playback should not run while a transaction is open.
- History is in memory only and is cleared on reload. Persisting it is not planned (ROADMAP).

### AI and MCP

- **Tools are commands.** `addElement(type)`, `updateElement(id, patch)`, `deleteElement(id)` already take plain values and return `Result`. New operations (keyframes, text edits) join the same list.
- **Inputs are already untrusted.** Patches are `unknown`, validated by strict Zod schemas that name valid ranges. A bad value returns one readable sentence, which is what a tool returns to a model.
- **Tool definitions can come from the schemas.** Zod 4 can emit JSON Schema (`z.toJSONSchema`); confirm against the installed version when implementing.
- **Reading state:** the project is plain JSON, and `docs/DATA_MODEL.md` is the vocabulary a model needs (units, origin, stacking, ranges).
- **Running headless:** an MCP server in Node imports `src/domain` directly (the boundary test guarantees it has no browser dependency). Since Phase 1.5 Checkpoint 1 it can also create an editor session (`createEditorSession()` in `src/state/session.ts`): the stores are factories on `zustand/vanilla` and the commands take their stores as a parameter, so one server can hold one session per connection with no React and no shared state. `stateBoundary.test.ts` keeps `src/state/` free of React and browser globals.
- **Still missing:** saving on a server (the `ProjectRepository` interface and the `parseProject` gate are what a server-side store would implement and use; the browser version exists since Checkpoint 4), and addressing elements by id in every tool (already the rule; names are not unique, TD-10). Untrusted files are already validated, including unique ids and where `text` may appear.
- **RAG, authentication and a backend** are independent of the editor. Nothing in the architecture blocks them, and nothing here prepares for them beyond keeping the domain portable.

## 10. Performance observations

Measured with `npm run perf:browser`: production build, a real mouse drag of one selected element (120 mouse moves), Edge, one development machine. Numbers are for comparison on the same machine, not absolute. Sizes in this document are in kB of 1000 bytes, as Vite prints them.

| Elements on canvas | Main-thread task per mouse move | of which JavaScript | Other elements' DOM touched |
|---|---|---|---|
| 24 | 4.4 ms | 2.2 ms | 0 |
| 100 | 5.0 to 5.2 ms | 2.1 to 2.3 ms | 0 |
| 300 | 6.3 to 6.4 ms | 2.3 ms | 0 |

(Two runs. A 16 ms budget is one frame at 60 Hz.)

**Re-measured after Phase 1.5 Checkpoint 1**, which made every update validate the whole element (not just the patch) on every mouse move: 4.36 ms at 24 elements, 5.64 ms at 100 and 6.83 ms at 300, with 0 other elements touched and about 2.2 to 2.5 ms of JavaScript. That is within the range above, so the extra check costs nothing measurable at these sizes. (One run; the machine and run-to-run noise are about ±0.5 ms.)

**Re-measured after Phase 1.5 Checkpoint 2** (undo/redo, gesture transactions). During a gesture an update only checks whether a transaction is open, so the overhead should be nil, and a same-session A/B confirmed it: three runs each at 300 elements, with and without the Checkpoint 2 changes (the working tree stashed for the baseline), gave 8.7 to 9.2 ms per move with the change and 8.4 to 9.6 ms without, with JavaScript 3.2 to 3.5 ms in both. The machine was slower that day than for the numbers above (the same baseline code gave about 9 ms at 300 elements, against 6.3 to 6.8 ms earlier), so compare only within a session. 0 other elements touched at every size.

**Re-measured after Phase 1.5 Checkpoint 4** (autosave). Every mouse move now also restarts a one-second timer, and nothing is written during a gesture. One run: 5.27 ms at 24 elements, 5.63 ms at 100 and 7.53 ms at 300, with 0 other elements touched and about 2.3 to 2.8 ms of JavaScript. That is within the run-to-run spread of the earlier figures, so autosave adds no measurable cost to a drag (a single run, not an A/B).

**Re-measured in Checkpoint 6, as an A/B on one machine in one session** (each checkpoint built in its own temporary checkout and run twice, interleaved; ms of main-thread task per mouse move at 24, 100 and 300 elements): no saving (CP3) 4.9 / 7.6 / 9.8; autosave (CP4) 5.1 / 7.5 / 10.0; projects (CP5) 4.9 / 7.8 / 9.8; final tree 5.3 / 7.5 / 10.2. The four are within run-to-run noise, so **autosave and project management add no measurable cost to a drag**. (The machine was slower this session than in earlier ones, which is why these absolute numbers are higher than the table above; compare within a row set, not across sessions.) At the project limit of **1 000 elements** one run gave **17.2 ms** per move (script 5.2, layout 1.7), just over one 60 Hz frame; no other element's DOM is touched (TD-12).

What the review found and changed:

- **Layer rows re-rendered on every mouse move.** The row received the whole element object, which changes whenever x or y changes. Rows now take only name, type and selection (primitives) and are `memo`'d (`LayerRow`). At 300 elements, task time per move fell from 12.1 ms to about 6.3 ms and JavaScript time from 6.6 ms to 2.3 ms, and JavaScript time no longer grows with the number of elements. (Single baseline run versus two final runs.)
- **The "find the selected element" selector was written twice** (properties panel and overlay). It is now one hook, `useSelectedElement`, which returns the same object until that element changes.
- **Already efficient, kept:** canvas elements are `memo`'d and Immer keeps unchanged elements' identity, so dragging one element touches **no other element's DOM** at any size tested (a `MutationObserver` counts this).

Remaining cost and limits:

- The workspace still loops over every element on each change (memoised children skip rendering, the loop remains). It is cheap at 300 elements and would matter beyond roughly a thousand (TD-12).
- `StrictMode` doubles renders in the development server, so development timings look worse than production. Measure production.
- Layout and style recalculation is about 0.4 to 0.6 ms per move and does not depend on element count.
- Gestures update the store on every move; a history transaction makes the whole gesture one undo step without batching the writes (TD-1, resolved).

### Engine cost (Phase 2 Checkpoint 2)

Measured by `npm run perf:engine`, which bundles the real engine source and times it in Node with no rendering (so it is the engine's share only: a playback frame also pays React and the browser, measured in Checkpoints 3 and 6). **Method:** test projects built as plain data; 2 000 fixed pseudo-random times spread from before the start to after the end of the animation; 200 untimed warm-up evaluations; 40 timed rounds, each a batch of evaluations timed with `performance.now()`; the median, best and 95th-percentile round are reported, and a checksum keeps the work from being optimised away. Four runs on one development laptop (Node 24); the ranges below are the medians of those runs. Compare runs on one machine, not figures between machines.

| Scenario | Median | 95th percentile |
|---|---|---|
| `evaluateTrack`, 2 keyframes | 9 to 16 ns | about 45 to 80 ns |
| `evaluateTrack`, 20 keyframes | 35 to 38 ns | about 95 to 105 ns |
| `evaluateTrack`, 1 000 keyframes | 76 ns | 90 to 110 ns |
| `evaluateElement`, 5 tracks of 20 keyframes | 258 to 280 ns | 280 to 313 ns |
| Frame: 24 elements, all animated (5 tracks of 4 keyframes) | 0.009 to 0.011 ms | 0.012 to 0.020 ms |
| Frame: 100 elements, all animated | 0.047 to 0.058 ms | 0.065 to 0.133 ms |
| Frame: 300 elements, all animated (the Checkpoint 3 playback scenario) | 0.132 to 0.163 ms | 0.144 to 0.201 ms |
| Frame: 1 000 elements, 100 animated | 0.062 to 0.072 ms | 0.075 to 0.095 ms |
| Frame: 1 000 elements, none animated | 0.027 to 0.028 ms | 0.032 to 0.041 ms |
| **Frame: 1 000 elements, all animated: the legal maximum (20 000 keyframes)** | **0.413 to 0.473 ms** | 0.443 to 0.504 ms |
| Frame, STRESS: 1 000 elements, 5 tracks of 20 keyframes (100 000 keyframes, 5 times the legal maximum) | 1.227 to 1.462 ms | 1.474 to 1.992 ms |
| `tracksByElement`, build the index (5 000 tracks, once per change to the tracks) | 0.165 to 0.193 ms | 0.585 to 0.766 ms |
| `tracksByElement`, cache hit (every frame) | 15 to 23 ns | 22 to 34 ns |

**Reading it.** A frame at 60 Hz is 16.7 ms. The engine takes under 0.5 ms for the largest project the schema allows, and about 1.5 ms (95th percentile 2.0 ms) when pushed to five times that, so the approved target (at most 2 ms for 1 000 elements with 5 tracks of 20 keyframes) is met at the median with a small margin at the 95th percentile. The cost grows with the number of tracks, hardly at all with the number of keyframes (binary search: 1 000 keyframes cost about twice what 2 do), and an unanimated element costs almost nothing (the same object comes back). The approved plan's target scenario (1 000 x 5 x 20 keyframes) is 100 000 keyframes, which is above the schema's limit of 20 000 (set in Checkpoint 1), so it is reported as a stress case; the legal maximum is the realistic bound. The frame function also allocates a map and a copy of each animated element per call; Checkpoint 3's per-element rendering avoids that for elements that did not change (ROADMAP TD-38).

## 11. Bundle size

`vite build` warns that a chunk is larger than 500 kB after minification. The single JavaScript file is **614 kB minified, 192 kB gzip** (it was 613 and 192 before Checkpoint 6, 595 and 187 before Checkpoint 5, which added the Projects dialog and the project operations, and 581 and 182 before Checkpoint 4; the per-package table below is from `npm run analyze:bundle` after Checkpoint 6). Nothing was optimised: the cost is React, Moveable and Zod, as before. `npm run analyze:bundle` attributes the minified bytes to packages through the source map:

| Contributor | Minified | Share |
|---|---|---|
| react-dom | 207 kB | 34 % |
| **react-moveable and its helper packages** (gesto, @daybrush/utils, @scena/*, @egjs/*, overlap-area, css-styled, …) | 223 kB | 37 % |
| zod | 84 kB | 14 % |
| App code (`src/`) | 61 kB | 10 % |
| immer | 9 kB | 1.7 % |
| react, scheduler | 12 kB | 2 % |
| lucide-react (icons used) | 7 kB | 1 % |
| idb | 3 kB | 0.6 % |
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
