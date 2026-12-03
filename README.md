# Motion Studio

**A visual web animation editor powered by AI, designed for developers, designers and creative professionals.**

Motion Studio is an open-source, browser-based animation development platform designed to simplify the creation of interactive web animations. It combines visual canvas editing, a custom keyframe-based animation engine, timeline controls and AI-powered animation generation within a unified workspace.

The platform aims to bridge the gap between motion design and frontend engineering, allowing users to visually design, customise and preview animations without manually writing complex animation code, while providing export capabilities for integration into real-world web applications.

## Core Features

- **Visual Canvas Editor** — Create, position, resize, rotate and customise elements through an interactive workspace.
- **Custom Animation Engine** — Property-based animation system with keyframes, interpolation, easing and real-time playback.
- **Interactive Timeline** — Manage animation tracks, keyframes, timing and playback through a visual timeline.
- **Animation Presets** — Reusable animation patterns, staggered transitions and custom easing controls.
- **Code Generation** — Export visually created animations as reusable CSS, GSAP and JSON.
- **Project Management** — Local-first persistence, autosave, project recovery, undo/redo and project import/export.
- **AI-Powered Animation Generation** — Create and modify animations using natural-language instructions and validated structured outputs.
- **Model Context Protocol (MCP)** — Enable external AI agents to inspect, manipulate and export Motion Studio projects through dedicated tools.
- **Retrieval-Augmented Generation (RAG)** — Generate context-aware animations using relevant documentation, design principles and previously saved animation patterns.

## Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| State Management | Zustand, Immer |
| Canvas Interactions | React Moveable, CSS Transforms |
| Animation | Custom Animation Engine, requestAnimationFrame, GSAP |
| Data Validation | Zod |
| Persistence | IndexedDB, PostgreSQL |
| Backend | Node.js |
| Artificial Intelligence | LLM APIs, Structured Outputs, MCP SDK, RAG, Vector Embeddings |
| Testing | Vitest, Playwright, Oxlint |
| CI/CD | GitHub Actions |

## Architecture

Motion Studio follows a modular, layered architecture that separates the user interface, state management and framework-independent domain logic.

The architecture is designed to ensure that manual editing, AI-generated operations and external MCP integrations can interact with the same validated project operations, providing consistency, maintainability and extensibility.

## Project Vision

Motion Studio aims to make sophisticated web animations more accessible by combining the flexibility of visual design tools, the precision of traditional animation software and the capabilities of modern artificial intelligence.

Rather than functioning as a conventional animation editor or a simple AI wrapper, Motion Studio is designed to be an intelligent creative development tool that transforms visual ideas and natural-language instructions into functional, reusable frontend animations.

## Development Status

**Status: Phase 1 (editor foundation) and Phase 1.5 (editor infrastructure) are complete. Phase 2, the animation engine, is being built one checkpoint at a time: Checkpoint 1 (the animation data model, schema version 2) is complete and approved, and Checkpoint 2 (the animation engine: easing, interpolation and frame evaluation) is complete and approved. There is no playback or timeline yet.**

**What works today:** a 960 × 540 canvas with text, rectangle, circle and button elements that can be placed, moved, resized and rotated; layers and properties panels with validated fields (position, size, rotation, opacity, scale, name, text, colours, font size and weight, border radius); undo and redo; automatic saving in the browser (IndexedDB) with recovery after a reload and protection against two tabs overwriting each other; several projects with a Projects dialog (create, open, rename, duplicate, delete); and JSON export and import as a backup. Everything above is covered by unit tests and real-browser tests.

**Built in Phase 2 so far:** the animation data (project animation with tracks and keyframes, validated and saved, with a `scale` property on every element); projects saved by the earlier version open and upgrade automatically. The engine that works out an element's values at any time from its keyframes exists as pure, tested code; nothing can be animated in the editor yet.

**Planned, not built yet:** playback and the timeline, drawing animated elements, and editing keyframes; CSS and GSAP export; AI generation, MCP and RAG; a backend and accounts. The Preview and Export buttons and the timeline are placeholders.

See `docs/ARCHITECTURE.md` for how it works, `docs/PRODUCT_SPEC.md` for the requirements and `docs/ROADMAP.md` for limitations and technical debt.

Motion Studio is under active development. The features and technology stack described above represent the intended scope of the complete platform.
