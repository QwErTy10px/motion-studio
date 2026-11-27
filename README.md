# Motion Studio

A browser-based editor for building motion graphics. You place text, shapes and buttons on a 960 × 540 canvas, then move, resize, rotate and fine-tune them. Animation comes in a later phase.

**Status: Phase 1 (editor foundation).** The static editor is complete and tested. There is no animation, playback, saving, AI, backend or export yet; see [Current limitations](#current-limitations).

![The editor with five elements and a rotated rectangle selected](docs/images/editor-multiple-elements-selected.png)

## Purpose

Motion Studio is being built in phases, in a way that is meant to be understood as well as used. Phase 1 gives a solid, well-tested base: a clean data model, a layered architecture, and an editor whose every interaction goes through one validated path. Later phases add animation on top of it without rewriting it.

## Features (Phase 1)

- **Elements:** text, rectangle, circle and button, added from the toolbox.
- **Canvas:** a 960 × 540 artboard that clips what is outside it, with handles that stay visible outside it.
- **Move, resize and rotate** with handles (react-moveable). Resizing works correctly at any rotation: the opposite side stays fixed.
- **Properties panel:** X, Y, width, height, rotation and opacity. Valid numbers apply as you type; invalid ones are refused with a clear message and never reach the project.
- **Two-way sync:** drag on the canvas and the numbers update; type a number and the element moves.
- **Layers panel:** front layer first; selection is shared with the canvas.
- **Delete:** a button, and the Delete or Backspace key (never while you are typing in a field).
- **Keyboard and accessibility:** everything except dragging is reachable by keyboard, with visible focus, labelled controls and text contrast of at least 4.5:1.
- **Placeholders** for Preview, Export and the timeline, so the layout is final.

| Selecting a circle: handles and properties follow | Invalid input is refused with a message |
|---|---|
| ![A circle selected, with its properties shown](docs/images/editor-circle-selected.png) | ![The X field marked invalid with the message "X must be a number"](docs/images/editor-validation-error.png) |

| Action | How |
|---|---|
| Add an element | Click a toolbox button (Text, Rectangle, Circle, Button) |
| Select | Click it on the canvas or in the layers list; Enter or Space on a focused element |
| Deselect | Click empty canvas |
| Move, resize, rotate | Drag the element, its square handles, or the round handle above it |
| Edit exactly | Type in X, Y, Width, Height, Rotation or Opacity. Enter keeps, Escape discards |
| Delete | **Delete** or **Backspace** (not while typing), or the *Delete element* button |

## Technology

| Area | Choice |
|---|---|
| UI | React 19, TypeScript 7 (strict), Tailwind CSS 4, lucide-react icons |
| Build | Vite 8 |
| State | Zustand 5 (two small stores) |
| Data and validation | Zod 4 (runtime checks), Immer 11 (immutable updates) |
| Drag, resize, rotate | react-moveable 0.56 |
| Unit tests | Vitest 5 |
| Browser tests | playwright-core, driving the installed Microsoft Edge |
| Lint | oxlint (not ESLint, because typescript-eslint does not support TypeScript 7 yet) |

## Getting started

**Requirements:** Node.js 22.12 or newer. Microsoft Edge is needed only for the browser tests.

```bash
npm install
npm run dev
```

Open the address Vite prints (usually http://localhost:5173).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server with hot reload |
| `npm run build` | Type-check, then production build into `dist/` |
| `npm run preview` | Serve the production build |
| `npm run typecheck` | TypeScript, no output |
| `npm run lint` | oxlint |
| `npm test` | Unit tests (Vitest, single run); `npm run test:watch` to watch |
| `npm run verify:browser` | Real-browser tests in Edge (see below) |
| `npm run perf:browser` | Measures drag cost on a production build |
| `npm run analyze:bundle` | Shows which packages make up the bundle |
| `npm run screenshots` | Regenerates the images in `docs/images/` |

## Testing

There are three layers, because each catches different mistakes:

1. **Unit tests** (`npm test`, 212 tests in 14 files). Domain rules, validation, commands, the pure UI helpers, and *architecture tests* that fail if a layer breaks its dependency rules.
2. **Browser tests** (`npm run verify:browser`, 203 checks in 6 suites). They start their own dev server, drive Edge with real mouse and keyboard input, and check geometry in pixels: every resize handle at six rotation angles, rotation, repeated gestures, clipping, scrolling, invalid input, deletion, keyboard access and a contrast audit of the real page. One suite on its own: `npm run verify:browser -- transforms`.
3. **Static checks:** `npm run typecheck` and `npm run lint`.

Notes:

- **On Windows, run `npm test` from PowerShell.** Under Git Bash, Vitest 5.1.2 failed every suite with "Vitest failed to find the runner" while the same tests pass in PowerShell. The cause was not found.
- Browser tests need Microsoft Edge. If Playwright cannot find it, set `EDGE_PATH` to the full path of `msedge.exe`. `VERIFY_PORT` changes the test server's port (default 5199); `VERIFY_URL` points the tests at a server that is already running.
- Screenshots from the browser tests go to `scripts/browser-verify/output/` (git-ignored).

## Architecture overview

```
 UI        src/ui/       React components. Read the stores, call commands. No state logic.
   │
 State     src/state/    Zustand stores (project data, editor selection) and editor commands.
   │
 Domain    src/domain/   Types, Zod schemas, pure Immer operations. No React, no browser.
```

The rules that hold it together (all enforced by tests):

- **Each layer only depends on the layers below it.** The domain imports only `zod` and `immer`, so a backend or an AI tool server can reuse it unchanged.
- **One path for change.** Buttons, keyboard shortcuts, drag handles and the properties panel all call the same *editor commands*; commands call pure domain functions; the domain validates and returns a `Result` instead of throwing.
- **One copy of the data.** The project lives in one store, the selection in another. The canvas, layers panel, properties panel and drag handles all read the same values, so they cannot disagree. There is no synchronisation code.
- **`react-moveable` is isolated** in a single file, `SelectionOverlay.tsx`.

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the data flow, the Moveable compatibility workaround, and how animation, undo/redo, AI and MCP could be added later.

## Documentation

| Document | Contents |
|---|---|
| [docs/PRODUCT_SPEC.md](docs/PRODUCT_SPEC.md) | What the product does and how it should behave |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Layers, data flow, Moveable workaround, performance, bundle, extension points |
| [docs/DATA_MODEL.md](docs/DATA_MODEL.md) | Project and element shape, conventions, valid ranges |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Phases, known limitations, technical debt |
| [AGENTS.md](AGENTS.md), [CLAUDE.md](CLAUDE.md) | Rules for AI coding agents working in this repository |

## Current limitations

The full list, with technical debt and suggested fixes, is in [docs/ROADMAP.md](docs/ROADMAP.md). The ones you will notice:

- **Nothing is saved.** Reloading the page starts a new empty project.
- **No animation, playback, undo/redo, export, AI or backend.** Preview and Export are disabled placeholders.
- **Only position, size, rotation and opacity are editable.** Names, text and colours cannot be changed yet.
- **No zoom, snapping, multi-select or layer reordering.** The canvas is shown at 100 %; in a small window the workspace scrolls.
- **Drag handles are mouse and touch only.** Keyboard users edit values in the properties panel instead.
- **Bundle is 566 kB (178 kB gzip)**, so Vite prints a size warning. React DOM is 37 % of it, react-moveable and its helpers 40 %, Zod 15 %.
- Tested in Microsoft Edge only.

## Project layout

```
src/domain/    data model, schemas, pure operations (+ architecture test)
src/state/     stores and editor commands
src/ui/        components and pure UI helpers (+ architecture test)
src/testing/   test helpers
scripts/       browser verification, performance and bundle tools
docs/          documentation and screenshots
```
