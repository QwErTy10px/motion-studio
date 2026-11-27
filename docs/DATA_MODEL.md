# Data model

Written for: developers (and the future AI/MCP tooling authors) who need to know exactly what a Motion Studio project contains and which values are valid.

Source of truth in code: [`src/domain/types.ts`](../src/domain/types.ts) (shapes and conventions) and [`src/domain/schema.ts`](../src/domain/schema.ts) (runtime validation and limits). If this document and the code disagree, the code wins and this document has a bug. A unit test (`src/domain/dataModelDoc.test.ts`) checks that the JSON example below is accepted by the real schema.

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

## 3. Fields and valid ranges

All limits live in one table, `LIMITS` in `schema.ts`. Change them there only. Numbers must be finite (`NaN` and `Infinity` are rejected).

### Project

| Field | Type | Rule |
|---|---|---|
| `schemaVersion` | literal `1` | Must be exactly `1`. Bumped when the shape changes (see §6). |
| `id` | string | Non-empty. |
| `name` | string | Non-empty. |
| `canvas.width`, `canvas.height` | number | 1 – 10 000. Default 960 × 540. |
| `canvas.backgroundColor` | colour | Default `#1b1e27`. |
| `elements` | array | Of `CanvasElement`. |

### Element

| Field | Type | Rule |
|---|---|---|
| `id` | string | Non-empty. |
| `type` | `'text' \| 'rectangle' \| 'circle' \| 'button'` | |
| `name` | string | Non-empty. |
| `x`, `y` | number | −10 000 – 10 000. Negative is allowed (an element may sit partly off-canvas). |
| `width`, `height` | number | 1 – 10 000. |
| `rotation` | number | −3 600 – 3 600 (ten full turns each way). |
| `opacity` | number | 0 – 1. |
| `text` | string, optional | Shown by `text` and `button` elements. |
| `style.backgroundColor` | colour | |
| `style.color` | colour | Text colour. |
| `style.borderRadius` | number | 0 – 10 000 px. **Ignored for `circle`**, which always renders fully round (`50 %`). |
| `style.fontSize` | number | 1 – 1 000 px. |
| `style.fontWeight` | number | 100 – 900. |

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
elementPatchSchema = strictObject({ x, y, width, height, rotation, opacity }).partial()
```

- Every key is optional, so a patch can change one value.
- Keys not listed are **rejected** (strict). That is how `id` and `type` are protected: they simply cannot appear in a patch.
- A key present with the value `undefined` is ignored; it does not overwrite the stored value.
- Invalid patch → `{ ok: false, error }` and the project is returned unchanged.
- Today only geometry and opacity are patchable. `name`, `text` and `style` are **not** yet (see ROADMAP).

## 5. Validation: where each check lives

| Check | Where |
|---|---|
| Is this value a valid element / project / patch? | Zod schemas in `schema.ts`. Used by the domain operations. |
| Does this id exist? Is it a duplicate? | `projectOperations.ts` (`updateElementInProject`, `removeElementFromProject`, `addElementToProject`). |
| Is this text a number? | The UI (`propertyFields.ts`), before the domain is asked. |
| Is this number in range? | **Only** the domain. The UI never repeats a limit. |

Every operation that can fail returns `Result<T>` = `{ ok: true, value } | { ok: false, error }`. `error` is one short human-readable sentence, suitable for showing to a user or returning to an AI tool.

### Known gaps in validation (see ROADMAP, technical debt)

- `motionProjectSchema` does **not** check that element ids are unique. `addElementToProject` does, but a project loaded from a file would not be checked. Add a refinement before implementing load.
- The schema does not enforce that `text` exists only on `text` and `button` elements, or that it is present on them. The factory guarantees it today.
- `fontWeight` accepts any number from 100 to 900, not only multiples of 100.

## 6. Versioning and migration

`schemaVersion` is the literal `1`. When the shape changes (for example adding animation tracks):

1. Add `MotionProjectV2` and bump the literal.
2. Write `migrateV1toV2(project: MotionProjectV1): MotionProjectV2` as a pure function with tests.
3. On load, parse with a union of known versions, migrate older ones up to the current one, then use only the current type in the rest of the app.

Never edit the meaning of an existing field without a version bump.

## 7. What is deliberately not in the data model

- **Selection.** Which element is selected is temporary UI state (`editorStore`). It is never saved or exported.
- **Zoom, scroll position, panel sizes.** Same reason.
- **Animation.** No tracks, keyframes or playhead yet. See ARCHITECTURE §9 for where they would go.
