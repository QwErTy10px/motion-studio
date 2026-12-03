# Product specification: Motion Studio, Phase 1

Written for: the project owner and anyone deciding what Phase 2 should be. It describes what the product does today, how it should behave, and how each behaviour is verified.

## 1. Vision

Motion Studio is a browser-based tool for making motion graphics: arrange elements on a canvas, then animate them. The long-term goal is that a person, a script or an AI assistant can all build the same project through the same validated operations.

Phase 1 delivers the **static editor**: everything needed to build a layout, with a data model and architecture ready for animation.

## 2. Users

| User | Needs from Phase 1 |
|---|---|
| Designer / learner (primary) | Add shapes and text, place them precisely, see results instantly, never lose work to a bad input |
| Keyboard-only or low-vision user | Every function except free dragging available by keyboard, visible focus, readable text |
| Future AI assistant / script (not yet built) | A data model and operations that validate input and explain errors in one sentence |

## 3. Scope

### In scope (built)

- Four element types: text, rectangle, circle, button.
- Canvas 960 × 540 px.
- Selection, deselection, layers list.
- Move, resize, rotate by handles.
- Properties panel for X, Y, width, height, rotation, opacity, with validation.
- Delete (button and keyboard).
- Disabled Preview and Export buttons and a timeline placeholder.
- Editing an element's name, text or label, background and text colour, font size, font weight and border radius (Phase 1.5, Checkpoint 3).
- Automatic saving in the browser, restoring after a reload, a save indicator, and protection against two tabs overwriting each other (Phase 1.5, Checkpoint 4).
- Several projects: create, open, rename, duplicate and delete them from a Projects dialog, and back them up or move them with JSON export and import (Phase 1.5, Checkpoint 5).

### Out of scope (not built, do not start without a decision)

Playback, timeline, keyframes and animation engine · saving to a server or the cloud · code or video export · AI features, MCP, RAG · accounts, authentication · backend · multi-select, grouping, layer reordering, snapping, zoom · font family, borders, shadows, gradients · mobile layout.

## 4. Functional requirements

Each requirement has an ID so tests and the roadmap can refer to it. "Verified by" names the suite (U = unit test file, B = browser suite).

### 4.1 Elements

| ID | Requirement | Verified by |
|---|---|---|
| EL-1 | The toolbox offers Text, Rectangle, Circle and Button. Clicking one adds an element of that type at the **front**, centred on the canvas and offset slightly from existing ones, and selects it. | U `editorCommands`, `elementFactory`; B `layout-selection` |
| EL-2 | Each element has a unique, permanent id and a layer name such as "Rectangle 2". A deleted number is never reused in a way that creates a duplicate name. | U `elementFactory`, `projectOperations` |
| EL-3 | A circle is always drawn fully round. A text or button shows its label. | U `elementCss`; B `layout-selection` |
| EL-4 | Elements are drawn in array order: later elements paint on top. | U `editorFlow`; B `layout-selection` |
| EL-5 | Content outside the canvas is clipped at the canvas edge. | B `transforms` |

### 4.2 Selection

| ID | Requirement | Verified by |
|---|---|---|
| SEL-1 | At most one element is selected. Clicking an element on the canvas, or its row in the layers list, selects it. | U `editorFlow`; B `layout-selection` |
| SEL-2 | The canvas, layers panel, properties panel and drag handles always show the same selection. | B `layout-selection`, `transforms` |
| SEL-3 | A primary-button click on empty canvas clears the selection. Right-clicks and presses on a scrollbar do **not**. | U `pointer`; B `layout-selection`, `robustness` |
| SEL-4 | Selecting does not change the project. Selecting an id that does not exist is refused. | U `editorCommands`, `editorFlow` |
| SEL-5 | A focused canvas element or layer row can be selected with Enter or Space. | B `accessibility` |

### 4.3 Direct manipulation

| ID | Requirement | Verified by |
|---|---|---|
| DM-1 | A selected element shows 8 resize handles and a rotation handle. Handles are drawn outside the canvas clipping, so they stay visible. | B `transforms` |
| DM-2 | Dragging the element moves it exactly as far as the mouse moved, at any rotation. | B `transforms`, `robustness` |
| DM-3 | Resizing with any handle keeps the **opposite side fixed on screen** and makes the dragged side follow the mouse, at any rotation. | B `transforms` |
| DM-4 | Rotating changes the angle by the angle the mouse sweeps around the element's centre. | B `transforms` |
| DM-5 | Repeated gestures do not drift: moving out and back, or growing and shrinking, returns to the start. | B `transforms` |
| DM-6 | A gesture can never leave the element invalid (size below 1 px, NaN). Out-of-range steps are ignored and the handles stay on the element. | B `transforms` |
| DM-7 | Handles stay on the element after scrolling the workspace or resizing the window. | B `robustness` |

### 4.4 Properties panel

| ID | Requirement | Verified by |
|---|---|---|
| PR-1 | Shows X, Y, Width, Height, Rotation (degrees) and Opacity (percent) of the selected element, and its name and type. (The name is now an editable field; see ED-1.) | B `properties` |
| PR-2 | A valid number is applied immediately while typing. Handles and canvas follow. | B `properties` |
| PR-3 | An invalid entry is **not applied**. The field is marked invalid and a message says why ("X must be a number", "Width must be at least 1", "Opacity must be between 0 and 100%"). | U `propertyFields`; B `properties` |
| PR-4 | Leaving a field discards the draft and shows the stored value. Enter commits and leaves. **Escape restores the value from before the editing session began** (it undoes what was applied while typing). | B `properties`, `history` |
| PR-5 | While typing, the text is never rewritten (typing `12.` stays `12.`). | B `properties` |
| PR-6 | Gestures update the numbers live, and changing selection discards any half-typed value. | B `properties`, `transforms` |
| PR-7 | Opacity is shown as 0–100 % and stored as 0–1. | U `propertyFields` |
| PR-8 | Limits are never duplicated in the UI. The domain decides what is in range. | U `propertyFields`, `uiBoundary` |

Accepted number formats: `12`, `-3.5`, `.5`, `7.`, `+4`. Rejected: empty, `abc`, `1e3`, `0x10`, `1,5`, `Infinity`.

### 4.5 Deleting

| ID | Requirement | Verified by |
|---|---|---|
| DEL-1 | The *Delete element* button removes the selected element and clears the selection. | B `deletion` |
| DEL-2 | Delete or Backspace removes the selected element when focus is **not** in a text field. | U `shortcuts`; B `deletion` |
| DEL-3 | In a field, Delete and Backspace only edit the text, even if the field becomes empty. | B `deletion` |
| DEL-4 | Ctrl, Alt or Meta combinations, key repeat and IME composition never delete. With nothing selected the key does nothing. | U `shortcuts`; B `deletion` |

### 4.6 Layout and placeholders

| ID | Requirement | Verified by |
|---|---|---|
| LY-1 | The editor fills the window with **no page scrolling**: toolbar on top, toolbox left, workspace centre, layers and properties right, timeline placeholder bottom. At 1440×900, 1280×720 and 1100×700. | B `layout-selection` |
| LY-2 | If the window is smaller than the canvas plus margins, the workspace scrolls inside itself. | B `layout-selection`, `robustness` |
| LY-3 | Preview and Export are visible but disabled. The timeline is a labelled placeholder. | B `layout-selection` |
| LY-4 | The layers list scrolls when long, and the properties panel stays visible. | B `layout-selection` |

### 4.7 Accessibility and visual design

| ID | Requirement | Verified by |
|---|---|---|
| AX-1 | One `h1`, one `main`, labelled landmarks, language and title set. | B `accessibility` |
| AX-2 | Every button and input has an accessible name. | B `accessibility` |
| AX-3 | The toolbox, canvas elements, layer rows, property fields and Delete are reachable with Tab in a logical order, each with a visible focus indicator. | B `accessibility` |
| AX-4 | All UI text has at least 4.5:1 contrast (WCAG AA) in the empty, selected and error states. | B `accessibility`, `layout-selection` |
| AX-5 | Dark, professional look in the style of modern design and animation tools. | Screenshots in `docs/images/` |
| AX-6 | Dialogs (Projects, confirmations) are modal: focus moves in, Tab stays inside, Escape closes, and focus returns to the control that opened them. A confirmation focuses its safe choice (Cancel). After an action that removes the focused control (a rename field, a deleted row) focus goes to a control that still exists, and a button that is working is not disabled (a disabled button loses focus). | B `projects`, `accessibility`, `persistence` |
| AX-7 | The save status is a polite live region (`<output>`); a failed save or a conflict is also announced as an alert with its reason. Every state, including those with Retry and the conflict choices and both confirmations, has at least 4.5:1 contrast. | B `accessibility`, `persistence` |
| AX-8 | Shortcuts (Delete, Undo, Redo) never act while the user types in a field or when focus is inside a dialog. | U `shortcuts`; B `history`, `projects` |
| AX-9 | Accessibility lint rules (oxlint `jsx-a11y`) are on and report nothing; the one exception is documented in the code. | `npm run lint` |

Drag handles are **not** keyboard-operable (a known limitation); the properties panel is the keyboard path for the same edits.

### 4.8 Data integrity (Phase 1.5, Checkpoint 1)

These make the project data trustworthy before it can be saved, imported or changed by tools. None changes what the editor looks like.

| ID | Requirement | Verified by |
|---|---|---|
| DI-1 | No two elements in a project share an id. A project that has a repeat is refused, and the message points at the repeated entry. | U `schema`, `projectJson` |
| DI-2 | `text` exists on text and button elements and on no others. An operation or file that breaks this is refused. | U `projectValidation`, `schema`, `projectOperations`, `projectJson` |
| DI-3 | Layer and project names have surrounding spaces removed and must then be 1 to 100 characters. Text is at most 500 characters. Font weight is a multiple of 100. | U `schema`, `projectJson` |
| DI-4 | A change is refused if the element it would produce is invalid, even when the change itself is valid. A refused change leaves the project as it was. | U `projectOperations` |
| DI-5 | Any project that comes from outside the app (a saved record, a file) is checked in one place before use: old versions are upgraded, newer ones refused, and everything is validated. Failures are one sentence that says where the problem is. | U `projectJson`, `migrations` |
| DI-6 | A project saved to JSON and read back is equal to the original. | U `projectJson` |
| DI-7 | Two editor sessions never share a project, a selection or an id, so a test or a server can hold several. | U `session`, `createEditorCommands` |
| DI-8 | `react-moveable` is pinned to an exact version. | U `uiBoundary` |
| DI-9 | Replacing the whole project through the `loadProject` command validates it first and changes nothing if it is refused. If the selected element is not in the new project, the selection is cleared. | U `createEditorCommands` |

### 4.9 Element editing (Phase 1.5, Checkpoint 3)

| ID | Requirement | Verified by |
|---|---|---|
| ED-1 | The Properties panel can change the selected element's **name**, its **text** (a button's **label**), **background colour**, **text colour**, **font size**, **font weight** and **border radius**, as well as the existing X, Y, width, height, rotation and opacity. | B `element-editing` |
| ED-2 | Controls are grouped in sections: Element, Content, Transform, Appearance, Typography. Only relevant controls are shown: text and button have Content and Typography; rectangle and circle have neither; a circle has no border radius (it is always round). | U `propertyFields`; B `element-editing` |
| ED-3 | Every valid edit is applied immediately: the canvas follows each keystroke or colour change, and a rename shows in the layers list at once. A rename never changes the element's id. | B `element-editing` |
| ED-4 | An invalid entry (empty name, name over 100 characters, text over 500, a colour that is not `#rrggbb` or `transparent`, a font size outside 1 to 1000, a negative radius) is **not applied**; the field is marked and the domain's one-sentence message is shown. Leaving the field restores the stored value. | U `elementEditing`, `propertyFieldsEditing`; B `element-editing` |
| ED-5 | Changing one style value never changes the others. Text is refused on rectangles and circles. `id` and `type` cannot be changed. | U `elementEditing` |
| ED-6 | Colours can be set with a hex field or the browser's colour picker. The background also has a "No fill" switch (`transparent`) that restores the previous colour when switched off. | B `element-editing` |
| ED-7 | One editing session (focus to leaving the control) is ONE undo step; a whole colour-picking session is one step. Escape restores the value from before the edit. Unchanged and invalid edits create no step. Undo and redo restore the exact earlier values. | U `editorHistoryEditing`; B `element-editing` |
| ED-8 | Switching the selected element discards any half-typed value and its error, and never leaves an edit open. Native text shortcuts (Ctrl+Z, copy, paste) work inside the fields. | B `element-editing` |
| ED-9 | Long names and text do not break the layout: the panel scrolls inside itself, the window never scrolls, and long text stays clipped inside the element box. Every new control has an accessible label, can be reached with Tab and shows a focus indicator. | B `element-editing`, `accessibility` |

### 4.10 Undo and redo (Phase 1.5, Checkpoint 2)

| ID | Requirement | Verified by |
|---|---|---|
| HIS-1 | Adding, deleting and changing elements (by the properties panel, or by dragging, resizing or rotating) can be undone and redone. Undo restores the project and the selection. | U `editorHistory`, `history`; B `history` |
| HIS-2 | A new change after an undo clears what could be redone. Selecting an element is not a change and creates no step. | U `editorHistory`; B `history` |
| HIS-3 | A refused change, and a change that leaves the project as it was, create no step. | U `editorHistory`, `history`; B `history` |
| HIS-4 | One whole drag, resize or rotation is exactly one step, however many mouse moves it has. A click, a drag that ends where it began, and a cancelled gesture create no step. Undo and redo restore the exact geometry, with no drift over repeated gestures. | U `editorHistory`; B `history` |
| HIS-5 | Escape during a drag, resize or rotation puts the element back and ends the gesture; mouse movement before release is ignored. | B `history` |
| HIS-6 | Editing one property field, from focus to leaving it, is one step, however many keystrokes. Escape restores the value from before the edit. Unchanged and invalid entries create no step. | B `history` |
| HIS-7 | Undo and redo have toolbar buttons (disabled when there is nothing to do; the tooltip names the step) and the shortcuts Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y and the Cmd equivalents. The shortcuts never act while the user types in a field, so the browser's own text undo works there. | U `shortcuts`; B `history`, `accessibility` |
| HIS-8 | At most 100 steps are kept (the oldest are dropped). Each editor session has its own history. Loading a project clears it. | U `editorHistory` |
| HIS-9 | After undo or redo the selection never points at a missing element. | U `editorHistory`; B `history` |
| HIS-10 | A group of changes can be made one step (`runInTransaction`), and is rolled back as a whole if it fails. Gestures and fields use the same mechanism; it is how a future animation or AI batch becomes one step. | U `editorHistory` |

History is kept in memory only. It is lost when the page is reloaded (see ROADMAP).

### 4.11 Saving and recovery (Phase 1.5, Checkpoint 4)

| ID | Requirement | Verified by |
|---|---|---|
| SAVE-1 | Changes to the project are saved automatically in the browser, about one second after the last change. Selection, history and other temporary editor state are never saved. | U `projectPersistence`; B `persistence` |
| SAVE-2 | After a reload the last saved project is restored. With nothing saved, an empty project is created and saved. Selection and undo history start empty. | U `projectPersistence`; B `persistence` |
| SAVE-3 | A burst of changes is one write. A drag, resize, rotation or field edit is written once, when it finishes; nothing is written mid-gesture. A cancelled gesture is never saved. Under continuous editing a write still happens every 5 seconds at most. | U `projectPersistence`; B `persistence` |
| SAVE-4 | Undo and Redo change what is saved. Undoing back to exactly what is stored needs no write. | U `projectPersistence`; B `persistence` |
| SAVE-5 | An edit made while a save is running is saved by exactly one follow-up write, and an older save never lands after a newer one. | U `projectPersistence` |
| SAVE-6 | The toolbar shows the true state: Loading, Unsaved changes, Saving, Saved, Save failed (with the reason and a Retry button) or Changed in another tab. A failed save is never shown as Saved. | U `projectPersistence`; B `persistence` |
| SAVE-7 | Storage that cannot be opened or written (full, blocked, unavailable) never stops editing: the work stays in memory, the failure is shown, and the next change or Retry tries again. | U `indexedDbRepository`, `projectPersistence`; B `persistence` |
| SAVE-8 | Everything read from storage goes through the same validation as any outside data. A damaged record, or one from a newer version of the app, is not opened, is never overwritten or deleted, and the user is told how many could not be opened. | U `repository`, `projectPersistence`; B `persistence` |
| SAVE-9 | If another tab saved the same project first, this tab's save is refused (checked atomically with the write), autosave pauses, and the local work stays on screen. | U `repository`, `indexedDbRepository`, `projectPersistence`; B `persistence` |
| SAVE-10 | A conflict is resolved by the user: "Load latest" replaces the project with the stored one (after a confirmation that says the local changes are discarded and cannot be recovered), "Keep mine as a copy" saves the local version as a new project and continues with it. Neither touches the other tab's saved work. | U `projectPersistence`; B `persistence` |
| SAVE-11 | The editor cannot be edited while the saved project is loading: it is inert (no pointer, keyboard or focus), the status says Loading, and nothing done meanwhile changes or is saved into the temporary project. | B `persistence` (the first storage open is held back to freeze the loading state) |
| SAVE-12 | When the page is hidden, pending changes are written at once, but only COMPLETED edits: an unfinished drag, resize, rotation or half-typed field value is never written, while every edit finished before it is. Closing the page asks for confirmation only when work is at risk (a failed save, a conflict, a write in progress). | U `projectPersistence`; B `persistence` |

**Not guaranteed:** the browser can close a page before an IndexedDB write finishes. Hiding the page starts the write as early as possible, but a crash, a killed process or a power cut can lose up to about one second of the latest changes (ROADMAP L-18). An unfinished drag or half-typed value is deliberately not written, so it is lost too if the page dies while it is open.

### 4.12 Project management and JSON files (Phase 1.5, Checkpoint 5)

| ID | Requirement | Verified by |
|---|---|---|
| PM-1 | The project name in the toolbar opens a Projects dialog (a modal dialog: the editor behind it cannot be used, Escape closes it, focus returns to the button). It lists every saved project, newest first, marks the open one, and shows when each was last saved. | B `projects` |
| PM-2 | A new project can be created. It opens empty with no history and nothing selected. | U `projectManagement`; B `projects` |
| PM-3 | A saved project can be opened. Opening saves the project being left first, clears history and selection, and is what a reload restores. | U `projectManagement`; B `projects` |
| PM-4 | Switching never loses work: changes still waiting for autosave, an unfinished gesture and a write in progress are all settled into the project they belong to before the other opens, and nothing is ever written to the wrong project. If the open project cannot be saved (a failed save, or a conflict with another tab), switching is refused and the user is asked, in words that name what is lost, whether to discard the changes. Export remains available as a backup. | U `projectManagement`; B `projects` |
| PM-5 | A project can be renamed (1 to 100 characters, trimmed). Renaming the open project is an undoable edit; another project is renamed directly in storage, and refused if it changed in another tab. | U `projectManagement`, `projectTransfer`; B `projects` |
| PM-6 | A project can be duplicated. The copy is named "<name> (copy)", has a new id, includes changes not yet autosaved, and the open project stays open. | U `projectManagement`; B `projects` |
| PM-7 | A project can be deleted after a confirmation that says what is lost and that it cannot be undone. Deleting the open project opens another one (the newest readable, or a new empty project) before the record is removed, so no pending autosave can bring the project back. | U `projectManagement`; B `projects` |
| PM-8 | Export downloads the open project as `<name>.motion.json` (characters not allowed in file names replaced). The file holds the project only: schemaVersion, id, name, canvas, elements and animation; no history, no selection, no storage metadata. It contains the latest completed work, without waiting for autosave. | U `projectManagement`; B `projects` |
| PM-9 | Import reads a JSON file through the same validation as any outside data, adds it as a NEW project (always a new id, so an import can never overwrite a project, even one exported from this browser) and opens it. | U `projectManagement`, `projectTransfer`; B `projects` |
| PM-10 | A file that is too large (over 10 MB), not JSON, not a project, from a newer version of the app, invalid (including animation that points at a missing element, or keyframes out of order), with duplicate element ids, or with more than 1000 elements is refused with an explanation. Nothing changes: the open project, its unsaved work and storage are untouched, and no discard question is asked. | U `projectManagement`, `projectTransfer`; B `projects` |
| PM-11 | A saved record that cannot be opened (damaged, or from a newer version) stays in the list, marked "Cannot be opened" with the reason. It can be downloaded exactly as stored, or deleted after a confirmation; it can never be opened, renamed, duplicated or overwritten. | U `projectManagement`; B `projects` |
| PM-12 | The two-tab protection of Checkpoint 4 still applies: a stale save is refused, "Load latest" and "Keep mine as a copy" still work, and a project deleted in another tab is never recreated by this tab. | U `projectManagement`, `projectPersistence`; B `projects`, `persistence` |
| PM-13 | Only one project operation runs at a time. If storage cannot be read or written, the operation fails with a message and the open project is unchanged. | U `projectManagement`; B `projects` |
| PM-14 | While a dialog is open, keyboard shortcuts (Delete, Undo, Redo) do not act on the editor behind it. | B `projects` |

Projects live in this browser only; there is no project search, folders, or sharing between devices (ROADMAP L-21 to L-24).

## 5. Non-functional requirements

| Area | Requirement | Status |
|---|---|---|
| Correctness | Invalid input never changes the project. | Verified |
| Architecture | UI contains no state logic; domain has no UI dependencies. | Enforced by tests |
| Performance | Dragging stays well inside a 16 ms frame budget for typical sizes. | 4–8 ms per mouse move at 24–300 elements (production build, this machine). See ARCHITECTURE §10 |
| Browser support | Current Chromium-based browsers. | Tested in Edge only |
| Size | Initial bundle under a few hundred kB gzip. | 180 kB gzip; Vite warns at 500 kB minified |

## 6. Acceptance for Phase 1

Phase 1 is accepted when all of these hold (they are what `npm run typecheck`, `lint`, `test`, `build` and `verify:browser` check):

1. Every requirement above has a passing check.
2. `docs/` describes the code as it is.
3. Known limitations and technical debt are written down (ROADMAP).
4. No out-of-scope feature was built.

### Phase 1.5 acceptance

Phase 1.5 is accepted when, in addition to the Phase 1 list, undo and redo, element editing, saving and recovery, several projects with JSON files, and the accessibility requirements above each have a passing check, the documentation describes the code as it is, and the debt is triaged (ROADMAP §4, "Triage at the end of Phase 1.5"). **Implemented:** everything in sections 3 and 4. **Planned, not built:** the animation engine, keyframes, a working timeline, playback, CSS and GSAP export, AI and MCP, and any server (see "Out of scope" in section 3).

## 6b. Animation (Phase 2, Checkpoints 1 and 2)

The data (Checkpoint 1) and the engine that works out values from it (Checkpoint 2) exist; nothing can be animated in the editor yet (playback, the timeline and keyframe editing are later checkpoints). Verification codes: U = unit test, B = browser check.

| ID | Requirement | Verified |
|---|---|---|
| ANIM-1 | A project has an animation: a duration (100 ms to 10 minutes, default 5 seconds) and tracks. A track animates one of X, Y, rotation, scale or opacity of one element, through keyframes with a time in whole milliseconds, a value and an easing (linear, ease in, ease out, ease in-out or hold). | U `animationSchema`, `dataModelDoc` |
| ANIM-2 | Broken animation data is refused with a sentence that says where, and is never repaired: a track for an element that does not exist, two tracks for the same element and property, repeated track or keyframe ids, keyframes out of order or at the same time, a time outside the animation, a value outside the range of its property, an unknown easing, an empty track, and more than 1 000 keyframes in a track or 20 000 in a project. | U `animationSchema`, `projectJson` |
| ANIM-3 | Every element has a scale (0.01 to 100, default 1) that is edited in the properties panel like the other numbers and drawn about the element's centre. While an element is scaled its resize handles are hidden (moving and rotating still work). | U `elementCss`, `schema`, `propertyFields`; B `properties` |
| ANIM-4 | A project saved or exported by the earlier version (schema version 1) opens and imports unchanged in look: every element gets scale 1, the animation is empty, and all ids are kept. A stored record is rewritten as version 2 only by the next save, and a record that cannot be read is never overwritten. A file exported by this version is refused by an older build as "newer". | U `migrations`, `repository`, `projectManagement`, `createEditorCommands`; B `persistence`, `projects` |
| ANIM-5 | Deleting an element deletes its tracks in the same undoable step; Undo brings the element and its tracks back together. | U `animationOperations`, `createEditorCommands` |
| ANIM-6 | The domain operations on the animation (add, move, change, delete keyframes; delete a track; toggle a keyframe; change the duration; edit an element at a time) refuse invalid input, never produce an invalid project and never change their input. Adding a keyframe where one exists updates it; moving onto an occupied time is refused; deleting a track's last keyframe removes the track and keeps the value; shortening the duration past keyframes needs an explicit confirmation flag and is one change. The confirmation the user sees (Checkpoint 4) must explain that motion running past the new end stops at the last remaining keyframe. | U `animationOperations` |
| ANIM-7 | The largest legal project (1 000 elements at every limit with a track for every property and 20 000 keyframes) exports, imports and saves, and is within the 10 MB import limit. Measured: 9.36 MB (ASCII worst case, in UTF-8 bytes) and 7.07 MB (Unicode worst case); computed upper bound for any legal project 9.43 MB. A file of exactly 10 000 000 bytes is read and one byte more is refused. | U `projectSize`, `projectTransfer`; B `projects` |
| ANIM-8 | An element, track or keyframe id (and a track's element reference) is 1 to 48 characters from `A-Z a-z 0-9 . _ : -`; a project id is 1 to 128 characters of any kind. Layer names, project names and text stay free Unicode. A refused id says which rule it broke. | U `ids`, `animationSchema` |
| ANIM-9 | A version 1 project whose element ids version 2 refuses (too long, or with other characters) opens with replaced ids: deterministic, unique, every already valid id kept exactly, nothing else changed, the input never modified. Nothing refers to element ids in version 1, so no reference breaks. A stored record is rewritten only by the next save. A legacy project id longer than 128 characters cannot be opened, and that record is never changed or deleted (ROADMAP L-31). | U `migrations`, `repository`, `projectManagement`; B `persistence` |
| ANIM-10 | The five easings are pure cubic curves of straight-line progress: linear `t`, easeIn `t³`, easeOut `1 − (1 − t)³`, easeInOut (`4t³` below half, `1 − (2 − 2t)³ / 2` above) and hold (0 until the next keyframe). Each is exactly 0 at the start and 1 at the end, never decreases, never leaves 0 to 1 (no overshoot) and is finite for any input. | U `easing` |
| ANIM-11 | A track's value at a time is: the first keyframe's value before the first keyframe, the last keyframe's value after the last, the exact stored value at a keyframe, and between two keyframes a blend shaped by the EARLIER keyframe's easing. A single keyframe is a constant. Times may be fractional while keyframe times stay whole milliseconds. Hold keeps the earlier value until the next keyframe's time. Rotation is never wrapped (0 to 720 is two turns). A value between keyframes never leaves the range of the two keyframe values. | U `interpolation` |
| ANIM-12 | Evaluating an element replaces only its animated properties (x, y, rotation, scale, opacity) with the track values; a property without a track, and everything not animatable, is the element's own. An element with no tracks is returned as the same object. Evaluating a frame covers every element in the project's order. Nothing is ever modified, and the same arguments always give the same result. | U `frame` |
| ANIM-13 | Shortening the duration so a track loses all its keyframes keeps the value the user sees at every moment of the remaining timeline (checked with the real engine); a track that keeps some keyframes is unchanged up to its last kept keyframe and holds that value after it. | U `animationOperations` |

## 7. Open product questions for Phase 2

- Should undo/redo come **before** animation? (Recommended: yes. Animation multiplies the number of edits, and gestures need a clear start and end first.)
- ~~Is a project saved in the browser or on a server?~~ Decided for now: in the browser's IndexedDB (Checkpoint 4). A server is still open and would reuse the repository interface.
- Which animatable properties first: position, rotation, opacity only (what exists), or also size and colour?
- What easing and timing model: simple per-keyframe easing curves, or a library (GSAP)? The data conventions already follow GSAP's transform order.
- Which style properties come next (font family, borders, shadows, gradients)? Names, text, colours, font size and weight and border radius are editable; nothing else in the style exists yet.
