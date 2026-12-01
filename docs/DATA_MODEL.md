# Data model

Written for: developers (and the future AI/MCP tooling authors) who need to know exactly what a Motion Studio project contains and which values are valid.

Source of truth in code: [`src/domain/types.ts`](../src/domain/types.ts) (shapes and conventions), [`src/domain/schema.ts`](../src/domain/schema.ts) (runtime validation and limits) and [`src/domain/projectValidation.ts`](../src/domain/projectValidation.ts) (rules that compare fields). If this document and the code disagree, the code wins and this document has a bug. A unit test (`src/domain/dataModelDoc.test.ts`) checks that the JSON example below is accepted by the real schema and that the limits stated here match `LIMITS`.

## 1. Shape

```
MotionProject
├─ schemaVersion  1
├─ id             string
├─ name           string
├─ canvas         { width, height, backgroundColor }
└─ elements[]     CanvasElement, ordered BACK → FRONT
     ├─ id, type, name
     ├─ x, y, width, height, rotation, opacity
     ├─ text?     (text and button elements)
     └─ style     { backgroundColor, color, borderRadius, fontSize, fontWeight }
```

### Example

```json
{
  "schemaVersion": 1,
  "id": "b7d1c9e2-5f0a-4c53-9d8e-2a6f4b1c7e90",
  "name": "Untitled Project",
  "canvas": { "width": 960, "height": 540, "backgroundColor": "#1b1e27" },
  "elements": [
    {
      "id": "0f8fad5b-d9cb-469f-a165-70867728950e",
      "type": "rectangle",
      "name": "Rectangle 1",
      "x": 380,
      "y": 210,
      "width": 200,
      "height": 120,
      "rotation": 0,
      "opacity": 1,
      "style": { "backgroundColor": "#6366f1", "color": "#ffffff", "borderRadius": 8, "fontSize": 16, "fontWeight": 400 }
    },
    {
      "id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
      "type": "text",
      "name": "Text 1",
      "x": 404,
      "y": 270,
      "width": 200,
      "height": 48,
      "rotation": -15,
      "opacity": 0.8,
      "text": "Text",
      "style": { "backgroundColor": "transparent", "color": "#ffffff", "borderRadius": 0, "fontSize": 32, "fontWeight": 600 }
    }
  ]
}
```

## 2. Conventions

These are fixed now so that animation, export and AI tools later all mean the same thing by the same numbers.

| Topic | Convention |
|---|---|
| Origin | `(0, 0)` is the **top-left** of the canvas. `+x` is right, `+y` is **down** (same as the browser). |
| Units | `x`, `y`, `width`, `height`: CSS pixels, relative to the canvas. |
| Position meaning | `(x, y)` is the top-left corner of the element's **unrotated** box. |
| Rotation | Degrees, positive = **clockwise**, around the element's **centre**. Not wrapped: `-450` is stored as `-450`. |
| Transform | Every element is drawn at `left: 0; top: 0` and moved only by `transform: translate(x, y) rotate(rotation)` with `transform-origin: 50% 50%`. Planned full order: translate → rotate → scale (also GSAP's order). |
| Opacity | Stored `0`–`1`. The UI shows `0`–`100 %` and converts. |
| Stacking | Array order **is** the stacking order. Index `0` is at the back, the last item at the front. The layers panel lists them reversed. |
| Time (future) | **Milliseconds**, stored as numbers. Not used in Phase 1. |
| Scale (future) | A multiplier: `1` is original size. Not used in Phase 1. |
| Colours | `#rrggbb` (6 hex digits, either case) or the word `transparent`. No named colours, no `#rgb`, no alpha. |
| IDs | `crypto.randomUUID()`. Never change, never reused. Elements are always referenced by id, never by array index. |
| Layer names | `"<Type> <n>"` where `n` is one more than the highest existing number for that type (so deleting `Rectangle 1` and adding one again never creates a duplicate). Names are labels only and are not required to be unique. |
| Elements per project | At most 1 000 (`LIMITS.elements.maxCount`), checked when a project is parsed and when an element is added. |
| Names and spaces | Surrounding spaces are **trimmed**, not rejected: `"  Hero "` is stored as `"Hero"`. What is left must be 1 – 100 characters. |

## 3. Fields and valid ranges

All limits live in one table, `LIMITS` in `schema.ts`. Change them there only. Numbers must be finite (`NaN` and `Infinity` are rejected).

### Project

| Field | Type | Rule |
|---|---|---|
| `schemaVersion` | literal `1` | Must be exactly `1`. Bumped when the shape changes (see §6). |
| `id` | string | Non-empty. |
| `name` | string | 1 – 100 characters, after trimming surrounding spaces. |
| `canvas.width`, `canvas.height` | number | 1 – 10 000. Default 960 × 540. |
| `canvas.backgroundColor` | colour | Default `#1b1e27`. |
| `elements` | array | Of `CanvasElement`. **No two elements may share an `id`.** |

### Element

| Field | Type | Rule |
|---|---|---|
| `id` | string | Non-empty. |
| `type` | `'text' \| 'rectangle' \| 'circle' \| 'button'` | |
| `name` | string | 1 – 100 characters, after trimming surrounding spaces. |
| `x`, `y` | number | −10 000 – 10 000. Negative is allowed (an element may sit partly off-canvas). |
| `width`, `height` | number | 1 – 10 000. |
| `rotation` | number | −3 600 – 3 600 (ten full turns each way). |
| `opacity` | number | 0 – 1. |
| `text` | string | 0 – 500 characters. **Required** on `text` and `button` elements and **forbidden** on `rectangle` and `circle`. Empty text (`""`) is allowed. |
| `style.backgroundColor` | colour | |
| `style.color` | colour | Text colour. |
| `style.borderRadius` | number | 0 – 10 000 px. **Ignored for `circle`**, which always renders fully round (`50 %`). |
| `style.fontSize` | number | 1 – 1 000 px. |
| `style.fontWeight` | number | 100 – 900, **in steps of 100** (100, 200 … 900). |

All objects are **strict**: an unknown key is an error, not silently dropped.

### Defaults per type (from `elementFactory.ts`)

| Type | Size | Text | Background | Notes |
|---|---|---|---|---|
| `text` | 200 × 48 | `"Text"` | `transparent`, white text, 32 px, weight 600 | |
| `rectangle` | 200 × 120 | none | `#6366f1`, radius 8 | |
| `circle` | 120 × 120 | none | `#ec4899` | |
| `button` | 160 × 48 | `"Button"` | `#22c55e`, dark-green text, radius 8, weight 600 | |

A new element is centred on the canvas, then shifted by 24 px per existing element (cycling every 8) so new ones do not hide exactly behind older ones. It is added at the **front**.

## 4. Changing an element: patches

The editor never replaces whole elements. It applies a **patch** to one element.

```ts
elementPatchSchema = strictObject({ x, y, width, height, rotation, opacity, name, text, style: partial(elementStyle) }).partial()
```

- Every key is optional, so a patch can change one value.
- Keys not listed are **rejected** (strict). That is how `id` and `type` are protected: they simply cannot appear in a patch.
- A key present with the value `undefined` is ignored; it does not overwrite the stored value.
- Invalid patch → `{ ok: false, error }` and the project is returned unchanged.
- A patch that is valid on its own is **still refused** if the element it would produce is invalid as a whole (for example, a patch can never leave a `rectangle` with `text`). `updateElementInProject` checks the resulting element against the full element schema.
- **`style` is a partial patch and is merged key by key.** `{ style: { fontSize: 20 } }` changes only the font size; the other four style values keep their values (and their object identity). `{ style: {} }` changes nothing.
- **`name`** is trimmed like everywhere else (`"  Hero "` becomes `"Hero"`) and must then be 1 to 100 characters. **`text`** may be empty and is at most 500 characters, and a patch that gives `text` to a rectangle or circle is refused as a whole ("A rectangle element cannot have text").
- Colours must be `#rrggbb` or `transparent`; font size is 1 to 1000; font weight is a multiple of 100 from 100 to 900; border radius is 0 to 10 000. These are the same `LIMITS` the element schema uses.
- Patchable today: geometry, opacity, `name`, `text` and the five `style` values. `id`, `type` and anything unknown are not.

## 5. Validation: where each check lives

| Check | Where |
|---|---|
| Is this value a valid element / project / patch? | Zod schemas in `schema.ts`. Used by the domain operations. |
| Rules that compare fields: unique ids, `text` only where it belongs | `projectValidation.ts` (plain functions), wired into the element and project schemas by `schema.ts`, so one parse checks them all. |
| Does this id exist? Is it a duplicate? | `projectOperations.ts` (`updateElementInProject`, `removeElementFromProject`, `addElementToProject`) for a single change; the project schema for a whole loaded project. |
| Is this file (JSON text, saved record, import) a valid project? | `parseProject` / `parseProjectJson` in `projectJson.ts`: the **single gate** for data that did not come from our own code. It migrates, then validates. |
| Is this text a number? | The UI (`propertyFields.ts`), before the domain is asked. |
| Is this number in range? | **Only** the domain. The UI never repeats a limit. |

Every operation that can fail returns `Result<T>` = `{ ok: true, value } | { ok: false, error }`. `error` is one short human-readable sentence, suitable for showing to a user or returning to an AI tool. For a whole project, the sentence starts with where the problem is, for example `elements[2].width: Width must be at least 1` or `elements[2].id: Duplicate element id "a"`.

### Rules that compare fields

A schema for one field cannot express these, so they live in `projectValidation.ts` and apply to every element and project the app accepts:

- **Unique ids.** Every repeat of an id is an error, pointing at the repeated entry (not the first use).
- **Text only where it belongs.** `text` is required on `text` and `button` and must be absent on `rectangle` and `circle`.

The rules are enforced for loaded files, imports and every change. No project saved by an earlier version exists, so tightening them breaks no one's data.

## 6. Versioning and migration

`schemaVersion` is the literal `1`, and `CURRENT_SCHEMA_VERSION` in `src/domain/migrations.ts` is the one place the app says which version it writes. Nothing has changed shape yet, so there are no migrations; the mechanism is built and tested so the first one is easy.

**What happens when data comes in (`parseProject`):**

1. **Migrate** (`migrateProject`). The file's `schemaVersion` is read first.
   - Missing or not a whole number ≥ 0 → refused ("Project has no valid schemaVersion").
   - **Newer** than the app understands → refused with a message that it was made with a newer version of Motion Studio. Nothing is guessed.
   - Older → upgraded one step at a time (N → N+1 → … → current) by the functions in the `MIGRATIONS` registry. A missing step, or a step that throws, is a clear failure, not a crash.
2. **Validate** the result with the strict schema (§3 and §5).

**When the shape changes** (for example adding animation tracks):

1. Update the types and schema, and bump `CURRENT_SCHEMA_VERSION` (and the `schemaVersion` literal).
2. Add `MIGRATIONS[oldVersion] = (data) => newData`: a **pure** function over untrusted plain data (it must not assume the old shape is valid). Do not set `schemaVersion` in it; the runner does. Write tests with a real old-version sample.
3. Never edit or delete a released migration, and never change the meaning of an existing field without a version bump.

The migration runner works on a private copy of the input, so a migration that edits its input in place cannot damage the caller's data.

### Files

**Export and import (Checkpoint 5).** An exported file is `serializeProject(project)`: exactly the project (`schemaVersion`, `id`, `name`, `canvas`, `elements`) as indented JSON, named `<project name>.motion.json`. It has no undo history, no selection and none of the storage metadata (`revision`, `updatedAt`). An imported file is judged by `parseProjectJson` like any outside data, must be at most 5 000 000 characters (`MAX_IMPORT_CHARACTERS`), and may hold at most 1 000 elements (`LIMITS.elements.maxCount`). `importProjectJson` then gives the project a NEW id: the file's own id belongs to the project it was exported from, and reusing it could replace that project. Element ids are kept.

**The two limits agree.** The largest project the schema allows is 1 000 elements with every name and text at its length limit, written as the most expensive characters for JSON (a control character costs six bytes) and with 17-digit numbers. Exported, that is about **4.1 MB**, under the 5 MB limit, so a project the editor can hold can always be exported and imported again (a unit test and a browser check build exactly that project). A typical 1 000-element project is about 0.4 MB. Non-Latin text and emoji are written as they are and use 2 to 4 bytes per character in UTF-8, which is also covered by tests. The browser checks the file's size in bytes before reading it and the domain checks characters, so the stricter of the two applies; both are above any legal project.

`serializeProject(project)` writes a project as indented JSON text, and `parseProjectJson(text)` reads it back, so a saved or exported project round-trips to an equal one (tested). Invalid JSON, a JSON value that is not a project, unknown keys, a newer version and every rule above are refused with one sentence. Project and element objects are **strict**, so a file with extra keys is rejected rather than silently stripped.

### Stored records (the browser's IndexedDB)

A project is not stored bare. Each record in the `projects` store is:

```ts
{ id: string, name: string, updatedAt: number, revision: number, project: MotionProject }
```

- `id` is the key and must equal `project.id`; a record that disagrees is treated as damaged.
- `revision` (a whole number from 1, one more with every save) and `updatedAt` (milliseconds) are **storage metadata**. They are deliberately outside `MotionProject`, so the project and its `schemaVersion` stay a clean document that can be exported or sent elsewhere unchanged. A save is accepted only if the stored `revision` is the one the writer last saw; that is how two tabs are kept from overwriting each other.
- `name` repeats `project.name` so a list can show a name without opening the project.
- On every read, `project` goes through `parseProject`, exactly like an imported file. An old `schemaVersion` is migrated in memory; the stored record is only rewritten by the next save.

**Two version numbers, not to be confused.** The project's `schemaVersion` (§6) is the version of the project FORMAT. The database version (`DATABASE_VERSION` in `src/persistence/indexedDbRepository.ts`, currently 1) is the version of the DATABASE LAYOUT: which object stores exist (`projects`, `settings`). Changing the project format needs a migration and no database upgrade; adding a store needs a database upgrade and no project migration.

## 7. What is deliberately not in the data model

- **Selection and undo history.** Which element is selected, and the undo and redo stacks, are temporary editor state. They are never saved or exported, so a reload starts with nothing selected and nothing to undo.
- **Zoom, scroll position, panel sizes.** Same reason.
- **Animation.** No tracks, keyframes or playhead yet. See ARCHITECTURE §9 for where they would go.
