# Data model

Written for: developers (and the future AI/MCP tooling authors) who need to know exactly what a Motion Studio project contains and which values are valid.

Source of truth in code: [`src/domain/types.ts`](../src/domain/types.ts) (shapes and conventions), [`src/domain/schema.ts`](../src/domain/schema.ts) (runtime validation and limits), [`src/domain/projectValidation.ts`](../src/domain/projectValidation.ts) (rules that compare fields) and [`src/domain/animationOperations.ts`](../src/domain/animationOperations.ts) (changing the animation). If this document and the code disagree, the code wins and this document has a bug. A unit test (`src/domain/dataModelDoc.test.ts`) checks that the JSON example below is accepted by the real schema and that the limits stated here match `LIMITS`.

## 1. Shape

```
MotionProject
├─ schemaVersion  2
├─ id             string
├─ name           string
├─ canvas         { width, height, backgroundColor }
├─ elements[]     CanvasElement, ordered BACK → FRONT
│    ├─ id, type, name
│    ├─ x, y, width, height, rotation, opacity, scale
│    ├─ text?     (text and button elements)
│    └─ style     { backgroundColor, color, borderRadius, fontSize, fontWeight }
└─ animation      ProjectAnimation
     ├─ durationMs   whole milliseconds
     └─ tracks[]     AnimationTrack: one property of one element
          ├─ id, elementId, property   (x | y | rotation | scale | opacity)
          └─ keyframes[]   Keyframe, in time order
               └─ id, time (ms), value, easing
```

### Example

This project has two elements. The rectangle slides (its `x` goes from 380 to 600 over two seconds, easing out) and the text fades in and out (opacity 0 → 0.8 → 0, with the second easing in).

```json
{
  "schemaVersion": 2,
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
      "scale": 1,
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
      "scale": 1,
      "text": "Text",
      "style": { "backgroundColor": "transparent", "color": "#ffffff", "borderRadius": 0, "fontSize": 32, "fontWeight": 600 }
    }
  ],
  "animation": {
    "durationMs": 5000,
    "tracks": [
      {
        "id": "3b241101-e2bb-4255-8caf-4136c566a962",
        "elementId": "0f8fad5b-d9cb-469f-a165-70867728950e",
        "property": "x",
        "keyframes": [
          { "id": "9a1f6d3c-6f0e-4b7a-9b21-0c5d7e8f1a22", "time": 0, "value": 380, "easing": "easeOut" },
          { "id": "c4d2e8a0-1b3f-4e5a-8c6d-7f9a0b1c2d33", "time": 2000, "value": 600, "easing": "linear" }
        ]
      },
      {
        "id": "5e7f9a1b-3c4d-4e6f-8a9b-0c1d2e3f4a44",
        "elementId": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
        "property": "opacity",
        "keyframes": [
          { "id": "6a8b0c2d-4e5f-4a7b-9c0d-1e2f3a4b5c55", "time": 0, "value": 0, "easing": "linear" },
          { "id": "7b9c1d3e-5f6a-4b8c-8d1e-2f3a4b5c6d66", "time": 1000, "value": 0.8, "easing": "easeIn" },
          { "id": "8c0d2e4f-6a7b-4c9d-9e2f-3a4b5c6d7e77", "time": 3000, "value": 0, "easing": "linear" }
        ]
      }
    ]
  }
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
| Transform | Every element is drawn at `left: 0; top: 0` and moved only by `transform: translate(x, y) rotate(rotation) scale(scale)` with `transform-origin: 50% 50%`. The order is translate → rotate → scale (also GSAP's order). |
| Opacity | Stored `0`–`1`. The UI shows `0`–`100 %` and converts. |
| Stacking | Array order **is** the stacking order. Index `0` is at the back, the last item at the front. The layers panel lists them reversed. |
| Time | **Whole milliseconds** from the start of the animation (`0`). Never fractions of a millisecond, never seconds or frames. |
| Scale | A multiplier around the element's centre: `1` is original size, `0.5` half, `2` double. A real element field (from schema version 2) that can also be animated. `width` and `height` stay the unscaled size. |
| Colours | `#rrggbb` (6 hex digits, either case) or the word `transparent`. No named colours, no `#rgb`, no alpha. |
| IDs | `crypto.randomUUID()` (36 characters). An element, track or keyframe id is 1 – 48 characters of `A–Z a–z 0–9 . _ : -` only; a project id is 1 – 128 characters of any kind (see "Ids" below). Never change, never reused. Elements are always referenced by id, never by array index or by name. Tracks point at their element by id. |
| Layer names | `"<Type> <n>"` where `n` is one more than the highest existing number for that type (so deleting `Rectangle 1` and adding one again never creates a duplicate). Names are labels only and are not required to be unique. |
| Elements per project | At most 1 000 (`LIMITS.elements.maxCount`), checked when a project is parsed and when an element is added. |
| Names and spaces | Surrounding spaces are **trimmed**, not rejected: `"  Hero "` is stored as `"Hero"`. What is left must be 1 – 100 characters. |

## 3. Fields and valid ranges

All limits live in one table, `LIMITS` in `schema.ts`. Change them there only. Numbers must be finite (`NaN` and `Infinity` are rejected).

### Project

| Field | Type | Rule |
|---|---|---|
| `schemaVersion` | literal `2` | Must be exactly `2` after migration. Bumped when the shape changes (see §6). |
| `id` | string | 1 – 128 characters, **any characters** (the storage key; see "Ids" below). |
| `name` | string | 1 – 100 characters, after trimming surrounding spaces. |
| `canvas.width`, `canvas.height` | number | 1 – 10 000. Default 960 × 540. |
| `canvas.backgroundColor` | colour | Default `#1b1e27`. |
| `elements` | array | Of `CanvasElement`. **No two elements may share an `id`.** |
| `animation` | object | The animation: see "Animation" below. Always present (an empty one has no tracks). |

### Element

| Field | Type | Rule |
|---|---|---|
| `id` | string | 1 – 48 characters from `A–Z a–z 0–9 . _ : -` (see "Ids" below). |
| `type` | `'text' \| 'rectangle' \| 'circle' \| 'button'` | |
| `name` | string | 1 – 100 characters, after trimming surrounding spaces. |
| `x`, `y` | number | −10 000 – 10 000. Negative is allowed (an element may sit partly off-canvas). |
| `width`, `height` | number | 1 – 10 000. |
| `rotation` | number | −3 600 – 3 600 (ten full turns each way). |
| `opacity` | number | 0 – 1. |
| `scale` | number | 0.01 – 100. Never 0 or negative, so an element cannot vanish or flip by accident. Default `1`. |
| `text` | string | 0 – 500 characters. **Required** on `text` and `button` elements and **forbidden** on `rectangle` and `circle`. Empty text (`""`) is allowed. |
| `style.backgroundColor` | colour | |
| `style.color` | colour | Text colour. |
| `style.borderRadius` | number | 0 – 10 000 px. **Ignored for `circle`**, which always renders fully round (`50 %`). |
| `style.fontSize` | number | 1 – 1 000 px. |
| `style.fontWeight` | number | 100 – 900, **in steps of 100** (100, 200 … 900). |

### Ids

There are two kinds of id, with different rules, because they are written a very different number of times.

| Kind | Rule | Why |
|---|---|---|
| **Element, track and keyframe ids**, and a track's `elementId` | 1 – 48 characters, only `A–Z a–z 0–9 . _ : -` (ASCII letters, digits, period, underscore, colon, hyphen). A UUID fits. | In the largest legal project an id is written about 31 000 times. These characters are never escaped in JSON and are always exactly 1 byte in UTF-8, so the size of the largest legal project is a known number (see "The two limits agree"). |
| **Project id** | 1 – 128 characters, **any characters**. | It is written once, and it is the key of the stored record, so it cannot be rewritten. It keeps the freedom version 1 gave it, with a length limit above any id the app ever made. |

Only ids are restricted. **Layer names, project names and element text are free Unicode** (emoji, CJK, right-to-left text, quotes, slashes, spaces); a name can look nothing like its id. An id is the invisible handle the program uses to find an element.

A refused id reports which rule it broke: `An id must not be empty`, `An id must be at most 48 characters` or `An id may contain only letters, digits and the characters . _ : -`, for the project id `A project id must be at most 128 characters`.

### Animation

| Field | Type | Rule |
|---|---|---|
| `animation.durationMs` | whole number | 100 – 600 000 (ten minutes). A new project: 5 000. |
| `animation.tracks` | array | Of `AnimationTrack`. At most **20 000 keyframes in the whole project**, counted across all tracks. |
| `track.id` | string | 1 – 48 characters from the id alphabet. Unique among tracks. |
| `track.elementId` | string | 1 – 48 characters from the id alphabet. **Must be the `id` of an element in the same project.** |
| `track.property` | `'x' \| 'y' \| 'rotation' \| 'scale' \| 'opacity'` | **At most one track per element and property.** |
| `track.keyframes` | array | **At least 1** (a track is never empty) and at most 1 000, in **strict time order** (earliest first, no two at the same time). |
| `keyframe.id` | string | 1 – 48 characters from the id alphabet. Unique among all keyframes of the project. |
| `keyframe.time` | whole number | 0 up to `durationMs`, in milliseconds. |
| `keyframe.value` | number | Within the range of the property it animates: `x`, `y` −10 000 – 10 000; `rotation` −3 600 – 3 600; `scale` 0.01 – 100; `opacity` 0 – 1. The same ranges as the element fields. |
| `keyframe.easing` | `'linear' \| 'easeIn' \| 'easeOut' \| 'easeInOut' \| 'hold'` | Only the name is stored. See below. |

**Easing direction.** A keyframe's `easing` describes how the value travels **from that keyframe to the next one**. In the example, the rectangle's first keyframe (`easeOut`) shapes the whole slide from 380 to 600; the last keyframe of a track has no next keyframe, so its easing is stored but not used. `linear` is constant speed, `easeIn` starts slowly and speeds up, `easeOut` starts quickly and slows down, `easeInOut` is slow at both ends, and `hold` keeps the keyframe's value until the next keyframe and then jumps. None of them overshoots, so a value between two keyframes never leaves the range of the two. (The calculation is described under "Evaluating the animation" below; the data model only stores the names.)

**A track replaces the base value.** The element's own `x`, `y`, `rotation`, `scale` or `opacity` is its **base value**. While a track animates that property, the track alone decides the value at every time, and the base value is not used for drawing. Before a track's first keyframe the value is the first keyframe's value, and after the last keyframe it is the last one's (held).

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
elementPatchSchema = strictObject({ x, y, width, height, rotation, opacity, scale, name, text, style: partial(elementStyle) }).partial()
```

- Every key is optional, so a patch can change one value.
- Keys not listed are **rejected** (strict). That is how `id` and `type` are protected: they simply cannot appear in a patch.
- A key present with the value `undefined` is ignored; it does not overwrite the stored value.
- Invalid patch → `{ ok: false, error }` and the project is returned unchanged.
- A patch that is valid on its own is **still refused** if the element it would produce is invalid as a whole (for example, a patch can never leave a `rectangle` with `text`). `updateElementInProject` checks the resulting element against the full element schema.
- **`style` is a partial patch and is merged key by key.** `{ style: { fontSize: 20 } }` changes only the font size; the other four style values keep their values (and their object identity). `{ style: {} }` changes nothing.
- **`name`** is trimmed like everywhere else (`"  Hero "` becomes `"Hero"`) and must then be 1 to 100 characters. **`text`** may be empty and is at most 500 characters, and a patch that gives `text` to a rectangle or circle is refused as a whole ("A rectangle element cannot have text").
- Colours must be `#rrggbb` or `transparent`; font size is 1 to 1000; font weight is a multiple of 100 from 100 to 900; border radius is 0 to 10 000. These are the same `LIMITS` the element schema uses.
- Patchable today: geometry, opacity, `scale`, `name`, `text` and the five `style` values. `id`, `type` and anything unknown are not.
- **A patch changes the base value only.** `updateElementInProject` never touches the animation. An edit that should become a keyframe goes through `applyElementEditAtTime` (see "Changing the animation" below).

## 5. Validation: where each check lives

| Check | Where |
|---|---|
| Is this value a valid element / project / patch? | Zod schemas in `schema.ts`. Used by the domain operations. |
| Rules that compare fields: unique ids, `text` only where it belongs, the animation rules | `projectValidation.ts` (plain functions), wired into the element, track and project schemas by `schema.ts`, so one parse checks them all. |
| Does this id exist? Is it a duplicate? | `projectOperations.ts` (`updateElementInProject`, `removeElementFromProject`, `addElementToProject`) for a single change; the project schema for a whole loaded project. |
| Is this file (JSON text, saved record, import) a valid project? | `parseProject` / `parseProjectJson` in `projectJson.ts`: the **single gate** for data that did not come from our own code. It migrates, then validates. |
| Is this text a number? | The UI (`propertyFields.ts`), before the domain is asked. |
| Is this number in range? | **Only** the domain. The UI never repeats a limit. |

Every operation that can fail returns `Result<T>` = `{ ok: true, value } | { ok: false, error }`. `error` is one short human-readable sentence, suitable for showing to a user or returning to an AI tool. For a whole project, the sentence starts with where the problem is, for example `elements[2].width: Width must be at least 1` or `elements[2].id: Duplicate element id "a"`.

### Rules that compare fields

A schema for one field cannot express these, so they live in `projectValidation.ts` and apply to every element and project the app accepts:

- **Unique ids.** Every repeat of an id is an error, pointing at the repeated entry (not the first use).
- **Text only where it belongs.** `text` is required on `text` and `button` and must be absent on `rectangle` and `circle`.
- **Animation.**
  - A track's `elementId` must exist, so a file with a track for a missing element is refused.
  - Track ids are unique, and keyframe ids are unique across the whole project.
  - At most one track per element and property.
  - Keyframes are in strict time order, and none is later than `durationMs`.
  - Each keyframe value is within the range of its property.
  - A track has at least one keyframe.
  - The keyframe limits in §3 hold.

The single gate **refuses** broken animation data; it never repairs it. (For example, it does not drop a track whose element is missing: the file is refused with a message that says where the problem is, such as `animation.tracks[0].elementId: Track refers to an element that does not exist ("zzz")`.)

The rules are enforced for loaded files, imports and every change.

## 6. Versioning and migration

`schemaVersion` is the literal `2`, and `CURRENT_SCHEMA_VERSION` in `src/domain/migrations.ts` is the one place the app says which version it writes. Version 1 was the static editor (Phase 1 and 1.5); version 2 adds animation (Phase 2). `MIGRATIONS[1]` upgrades version 1 to 2.

**What happens when data comes in (`parseProject`):**

1. **Migrate** (`migrateProject`). The file's `schemaVersion` is read first.
   - Missing or not a whole number ≥ 0 → refused ("Project has no valid schemaVersion").
   - **Newer** than the app understands → refused with a message that it was made with a newer version of Motion Studio. Nothing is guessed.
   - Older → upgraded one step at a time (N → N+1 → … → current) by the functions in the `MIGRATIONS` registry. A missing step, or a step that throws, is a clear failure, not a crash.
2. **Validate** the result with the strict schema (§3 and §5).

**The version 1 to 2 migration.** For a project saved by the static editor it:

- adds `scale: 1` to every element, so every element looks exactly as before;
- adds `animation: { durationMs: 5000, tracks: [] }`, so nothing moves;
- **replaces an element id that version 2 refuses** (version 1 accepted any non-empty id: too long, or with spaces, slashes, accents, emoji and so on) and keeps every other id, name, value and the element order unchanged.

*Why replacing an element id is safe.* In a version 1 project nothing refers to an element id: there are no tracks, and the selection and undo history are never saved. So no reference can break (a test proves the fixture's ids occur exactly once). The **project id** is different, because it is the storage key; it is never changed (see "Legacy project ids" below).

*How the replacement is chosen* (`replacementId`, `src/domain/ids.ts`):

1. **Reserve first.** Before anything is replaced, every element id that is already valid is reserved. A valid id is preserved **exactly**, wherever it sits in the list, and no replacement can ever take it.
2. **Then replace**, element by element in order. A replacement keeps what fits of the original (every character outside the alphabet becomes `-`, one per character), then `-` and 8 hex digits of a hash (FNV-1a) of the **whole** original id, in at most 48 characters. For example `my element / 1` becomes `my-element---1-` followed by the 8 hex digits. Two long ids that differ only at the end therefore stay different.
3. **Collisions.** A replacement is never an id that is reserved or was already generated; on a clash a counter is appended (`...-1`, `...-2`), so every migrated element ends with a unique id.
4. **Deterministic.** The same file always migrates to the same ids, so reading a stored project twice, on two machines or in two tabs, gives the same ids, and the replaced ids are what the next save stores.
5. **Not a repair.** If a damaged file repeats an invalid id, both elements get the same replacement and the schema still refuses the duplicate. A value that is not text is left for the schema to refuse.

The migration never modifies its input and changes nothing but the ids that must change: names, text, content, geometry, style and order are untouched.

**Legacy project ids.** A version 1 project id could be any length. A stored record whose project id is **longer than 128 characters** cannot be opened by version 2. This is the one residual compatibility limitation: the app only ever made 36-character ids, and an imported file always got a new id, so it needs a hand-planted record. Such a record is **never changed or deleted by the editor**: it stays in storage exactly as written, is listed as "Cannot be opened" with the reason, and can be downloaded exactly as stored. (A file with such a project id is refused on import, even though import would give it a new id.)

Older projects keep working everywhere data enters: a saved record in IndexedDB is migrated in memory when it is read (and written back as version 2 by the next save, never before), and an imported file is migrated before it is validated. **A file exported from this version is version 2, and an older build of the app refuses it** with the "newer version" message; that is expected.

**When the shape changes again:**

1. Update the types and schema, and bump `CURRENT_SCHEMA_VERSION` (the schema's `schemaVersion` literal follows it).
2. Add `MIGRATIONS[oldVersion] = (data) => newData`: a **pure** function over untrusted plain data (it must not assume the old shape is valid). Do not set `schemaVersion` in it; the runner does. Write tests with a real old-version sample.
3. Never edit or delete a released migration, and never change the meaning of an existing field without a version bump.

The migration runner works on a private copy of the input, so a migration that edits its input in place cannot damage the caller's data.

### Files

**Export and import (Checkpoint 5).** An exported file is `serializeProject(project)`: exactly the project (`schemaVersion`, `id`, `name`, `canvas`, `elements`, `animation`) as indented JSON, named `<project name>.motion.json`. It has no undo history, no selection and none of the storage metadata (`revision`, `updatedAt`). An imported file is judged by `parseProjectJson` like any outside data, must be at most 10 000 000 characters (`MAX_IMPORT_CHARACTERS`), and may hold at most 1 000 elements (`LIMITS.elements.maxCount`). `importProjectJson` then gives the project a NEW id: the file's own id belongs to the project it was exported from, and reusing it could replace that project. Element ids are kept.

**The two limits agree.** A project the editor can hold can always be exported and imported again, because the largest legal project is smaller than the import limit. The evidence is of two different kinds (`src/domain/projectSize.test.ts`), measured in UTF-8 bytes as well as in characters:

| | What it is | Size |
|---|---|---|
| **Measured fixture: ASCII worst case** | A real project built to be as large as possible: 1 000 elements with names and text of 100 and 500 control characters (each written as `\u0001`, 6 bytes), the longest number forms (`1.23e-300`, 17-digit decimals), 5 000 tracks (all five properties of every element) sharing 20 000 keyframes, 48-character ids, the longest easing, duration and colour words, and a 128-character project id. Parsed and serialized by the real code. | **9 355 630 bytes** (9.36 MB) |
| **Measured fixture: Unicode worst case** | The same, with emoji, CJK, accented and Arabic text in every name, text and the project name and id. | 7 074 784 bytes (7.07 MB) |
| **Computed upper bound** | The same shape with **every** value replaced by the largest thing the format can write for it, serialized by the same serializer. Every legal project is no larger. | **9 427 642 bytes** (9.43 MB) |
| **Import limit** | `MAX_IMPORT_CHARACTERS` | 10 000 000 |

*What each proves.* A measured fixture shows that **that** project fits; it cannot show that nothing bigger exists. The upper bound is an argument, not a measurement: a legal project has at most 1 000 elements, 5 000 tracks and 20 000 keyframes; a number is never written longer than 24 characters; a string unit costs at most 6 bytes in JSON (a control character or a lone surrogate written as `\uXXXX`; the test checks all 65 536 units); an id is 1 byte per character because the alphabet is ASCII and never escaped; a word is at most the longest word of its list. The test checks each of those facts and checks that the bound is not below either fixture. The bound is **5.7 % below the limit**, and a typical 1 000-element project is about 0.4 MB.

The same tests check the limit to the byte: a file of exactly 10 000 000 characters is accepted and one more is refused as too large, in the domain (characters) and in a real browser (bytes). Non-Latin text and emoji are written as they are and use 2 to 4 bytes per character in UTF-8. The browser checks the file's size in bytes before reading it and the domain checks characters, so the stricter of the two applies; both are above any legal project.

**Changing a limit.** The limit was 5 MB before animation (the project alone is about 4.1 MB). Raising `LIMITS.keyframes`, `LIMITS.elements`, `LIMITS.id` or the name and text lengths can push the bound over `MAX_IMPORT_CHARACTERS`; the bound test fails if so, and the import limit must then be raised too. Version 1 accepted any id; making ids restrictive is what turned "the largest project fits" from a measurement of ASCII ids into a bound.

`serializeProject(project)` writes a project as indented JSON text, and `parseProjectJson(text)` reads it back, so a saved or exported project round-trips to an equal one (tested). Invalid JSON, a JSON value that is not a project, unknown keys, a newer version and every rule above are refused with one sentence. Project and element objects are **strict**, so a file with extra keys is rejected rather than silently stripped.

### Stored records (the browser's IndexedDB)

A project is not stored bare. Each record in the `projects` store is:

```ts
{ id: string, name: string, updatedAt: number, revision: number, project: MotionProject }
```

- `id` is the key and must equal `project.id`; a record that disagrees is treated as damaged.
- `revision` (a whole number from 1, one more with every save) and `updatedAt` (milliseconds) are **storage metadata**. They are deliberately outside `MotionProject`, so the project and its `schemaVersion` stay a clean document that can be exported or sent elsewhere unchanged. A save is accepted only if the stored `revision` is the one the writer last saw; that is how two tabs are kept from overwriting each other.
- `name` repeats `project.name` so a list can show a name without opening the project.
- On every read, `project` goes through `parseProject`, exactly like an imported file. An old `schemaVersion` is migrated in memory (a version 1 record opens as version 2); the stored record is only rewritten by the next save, and a record that cannot be read is never overwritten.

**Two version numbers, not to be confused.** The project's `schemaVersion` (§6) is the version of the project FORMAT. The database version (`DATABASE_VERSION` in `src/persistence/indexedDbRepository.ts`, currently 1) is the version of the DATABASE LAYOUT: which object stores exist (`projects`, `settings`). Changing the project format needs a migration and no database upgrade; adding a store needs a database upgrade and no project migration.

## 7. Changing the animation

The functions in `src/domain/animationOperations.ts` are the only way the editor changes tracks and keyframes. Like the element operations they are pure, return a new project inside a `Result`, never modify their input, and check everything that may come from outside with the schemas, so no call can produce a project the schema would refuse.

| Operation | What it does |
|---|---|
| `addKeyframe` | Sets a property's value at a time. Creates the track if there is none. If a keyframe is already at that exact time it is **updated** (never duplicated). Otherwise the keyframe is inserted in time order. A new keyframe's easing is `linear` unless one is given. |
| `moveKeyframe` | Changes a keyframe's time, keeping the order right. Moving onto a time where **another** keyframe is is refused (merging would lose one). |
| `setKeyframeValue`, `setKeyframeEasing` | Change one thing about a keyframe. |
| `deleteKeyframe` | Deletes a keyframe. Deleting the **last** one deletes the track, and writes that keyframe's value into the element's own property, so the element does not jump to an old stored value. |
| `deleteTrack` | Deletes a track. The element's own value is kept as it is, unless a `bakeValue` is given (the timeline will pass the value at the playhead). |
| `toggleKeyframeAt` | The diamond button: removes the keyframe at the time if there is one, otherwise adds one. The caller passes the value for a new keyframe. |
| `setDuration` | Changes the length. **Shortening** to before some keyframes is refused with a count unless `deleteKeyframesAfter: true` is given (the UI asks the user first). Then those keyframes are deleted as one change. What the user sees afterwards is described under "Shortening the animation" below. |
| `applyElementEditAtTime` | An edit made with the playhead at a time (auto-key). In a patch, each of `x`, `y`, `rotation`, `scale`, `opacity` that has a track becomes a keyframe at the time; everything else is an ordinary edit. All or nothing. |
| `removeElementFromProject` | (In `projectOperations.ts`.) Deleting an element deletes its tracks in the **same** step, so undo brings both back together. |

### Shortening the animation: what stays the same and what does not

`setDuration` with `deleteKeyframesAfter: true` deletes every keyframe later than the new end. What the user sees over the part of the timeline that remains (0 to the new end) depends on the track:

| Case | Result | Why |
|---|---|---|
| A keyframe lies **exactly at** the new end | **Identical** over the whole remaining timeline. | Nothing the remaining segments depend on was deleted. |
| A track keeps **all** its keyframes | Identical. | Nothing was deleted. |
| A track loses **all** its keyframes (its first keyframe is after the new end) | **Identical** over the whole remaining timeline. The track is removed and the first keyframe's value is written into the element. | Before its first keyframe a track holds the first keyframe's value, so over 0 to the new end the property showed that one constant value. The element now shows the same constant value. (Leaving the element's old stored value would make it jump.) |
| A track keeps **some** keyframes, and the last kept one is before the new end | Identical up to the last kept keyframe. **After it the value is held** at that keyframe's value. | The segment that crossed the new end travelled towards a keyframe that no longer exists, so it cannot be kept. After the last keyframe a track holds its value. |

The last row is a real, deliberate change to the look of the animation, which is why shortening asks for confirmation. The confirmation the UI shows (Checkpoint 4) should say that keyframes will be deleted and that motion running past the new end will stop at the last remaining keyframe. A keyframe is never added at the new end automatically (that would need the interpolated value, which is the engine's job).

A regression test (`animationOperations.test.ts`, "setDuration keeps what the user sees") checks the first three cases at many points in time with the real engine (`evaluateElementAtTime`), and states the fourth.

None of these works out a value between keyframes; that is the engine (next section). Where an operation needs "the value at the playhead", the caller supplies it (`evaluateElementAtTime` gives it).

## 8. Evaluating the animation (the engine)

Pure functions in `src/domain/easing.ts`, `interpolation.ts` and `frame.ts` turn the stored keyframes into values. They read the project and never change it, know nothing about time passing, React, stores or the browser, and give the same answer for the same arguments. *When* to evaluate (playback, scrubbing) is a later checkpoint; the engine is only asked "what is the value at this time?".

### The easing formulas

Each easing maps straight-line **progress** `t` (0 at the earlier keyframe, 1 at the later one) to **eased progress**. The value is then `earlier × (1 − eased) + later × eased`.

| Name | Eased progress | In words |
|---|---|---|
| `linear` | `t` | constant speed |
| `easeIn` | `t³` | starts slowly, speeds up |
| `easeOut` | `1 − (1 − t)³` | starts quickly, slows down |
| `easeInOut` | `4t³` if `t < 0.5`, otherwise `1 − (2 − 2t)³ / 2` | slow at both ends, fastest in the middle |
| `hold` | `0` if `t < 1`, `1` at `t = 1` | keeps the earlier value, then jumps at the next keyframe |

Guarantees (each is tested): every easing is exactly 0 at `t = 0` and exactly 1 at `t = 1` (`hold` is 0 for every `t` below 1); none ever decreases; none leaves 0 to 1, so **nothing overshoots** and an interpolated value always stays between its two keyframe values; `easeOut(t) = 1 − easeIn(1 − t)`; `easeInOut` is symmetric about the middle; and for any input, even `NaN` or `Infinity`, the result is a finite number (below 0 counts as 0, above 1 as 1, `NaN` as 0).

### Evaluating one track

The value of a track at time `time` (any number, fractions allowed):

1. **Before the first keyframe** (`time` at or below it, or `NaN`): the first keyframe's value, **held**. Nothing is extrapolated backwards.
2. **At or after the last keyframe:** the last keyframe's value, held.
3. **Exactly at a keyframe:** that keyframe's stored value, untouched (no arithmetic, so no rounding).
4. **Between two keyframes `a` and `b`:** `progress = (time − a.time) / (b.time − a.time)`, `eased = easing of a (progress)`, `value = a.value × (1 − eased) + b.value × eased`, then limited to the range between `a.value` and `b.value`.
5. A **single-keyframe** track has that one value at every time.

*The segment is found by binary search* (about log₂ of the keyframe count steps: 10 for a 1 000-keyframe track), not by scanning.

*Worked example.* The `x` track of the example above has keyframes `0 ms: 100 (easeOut)`, `1000 ms: 300 (linear)`, `2000 ms: 200 (linear)`.

| Time | Which rule | Calculation | Value |
|---|---|---|---|
| −50 ms | before the first keyframe | held | **100** |
| 0 ms | exactly a keyframe | stored value | **100** |
| 500 ms | segment 0 to 1000, easing of the keyframe at 0 (`easeOut`) | progress = 500 / 1000 = 0.5; easeOut(0.5) = 1 − 0.5³ = 0.875; value = 100 × 0.125 + 300 × 0.875 = 12.5 + 262.5 | **275** |
| 1000 ms | exactly a keyframe | stored value | **300** |
| 1500 ms | segment 1000 to 2000, `linear` | progress 0.5; value = 300 × 0.5 + 200 × 0.5 | **250** |
| 2500 ms | after the last keyframe | held | **200** |

At 500 ms a `linear` first segment would give 200. `easeOut` has already covered 87.5 % of the distance by the half-way time, so the element is at 275.

*Properties of the evaluation.*
- **The easing of the earlier keyframe shapes each segment** (outgoing semantics). The last keyframe's easing is stored but never used.
- **`hold` never jumps early.** The earlier value is kept for every time below the next keyframe, even a hair below it, and the new value appears exactly at the keyframe's time.
- **Rotation is never wrapped.** A track from 0 to 720 turns the element twice: the value passes 360 and goes on.
- **Fractional times** work (playback asks for 16.67 ms steps); the stored keyframe times stay whole milliseconds.
- **Numerically stable.** The blend is written `a(1 − e) + b·e`, so it is exactly `a` and exactly `b` at the ends, and the result is clamped between the two keyframe values, so it can never fall outside the property's legal range even by one rounding error. Equal keyframe values give exactly that value at every time.

*The input contract.* The evaluator trusts its input so that it can run every frame: the track must have **at least one keyframe, in strictly ascending time order, with finite values and a known easing, and whole-millisecond times**. That is exactly what the schema guarantees, so any track from a parsed or operated-on project qualifies. It does not validate, sort, copy or change the track; results for a track that breaks the contract are unspecified.

### Evaluating an element and a frame

- `evaluateElement(element, tracksOfThatElement, time)` returns the element with its **animated** properties replaced by their values at `time`. A property with a track takes its value from the track alone (the stored value is ignored for it); a property without one keeps the stored value; width, height, id, name, text and style are never animated.
- `evaluateFrame(project, time)` does that for every element and returns a map from element id to evaluated element, **in the project's element order**.
- `evaluateElementAtTime(project, id, time)` does it for one element (for example to get "the value at the playhead").
- **Object identity.** An element with no tracks is returned as the **very same object**; so is an animated element whose values happen to equal its stored ones; otherwise a new element is made with only the changed numbers replaced, sharing `style` and everything else with the original. Nothing is changed in place. This is what lets a UI skip work for elements that did not change.
- **The index.** `tracksByElement(project)` groups the tracks by element once and remembers it, keyed by the project's `tracks` array: the same array (the animation is unchanged, only an element's stored value or the duration changed) gives the same index object, and a changed track gives a new one.

### The engine is the specification for export

A future CSS or GSAP export must reproduce the engine's easing mathematics ACCURATELY: the exported animation has to give the same values at the same times as the editor's own preview, so the formulas in `src/domain/easing.ts` (linear `t`, easeIn `t³`, easeOut `1 − (1 − t)³`, easeInOut `4t³` / `1 − (2 − 2t)³ / 2`, and hold as a step that stays at the earlier value until the next keyframe), the outgoing-keyframe semantics, held values before the first and after the last keyframe, and unwrapped rotation are the specification. Mapping them to a built-in named ease (a CSS `ease-in`, a GSAP `power2.in`) is NOT enough unless it is proved to match: export them as explicit cubic-bezier curves or generated keyframes, and test the exported values against `evaluateTrack` at many times.

### Cost

The engine's cost is measured on its own by `npm run perf:engine` (method in the script's header; figures in ARCHITECTURE section 10). In short, on the development machine: about 10 to 80 ns for one track, 0.4 to 0.5 ms for a frame of the legal maximum (1 000 elements, 5 000 tracks, 20 000 keyframes), and about 1.2 to 1.5 ms for a stress frame with five times that many keyframes.

## 9. What is deliberately not in the data model

- **Selection and undo history.** Which element is selected, and the undo and redo stacks, are temporary editor state. They are never saved or exported, so a reload starts with nothing selected and nothing to undo.
- **Zoom, scroll position, panel sizes.** Same reason.
- **The playhead and playback state.** The current time, whether the animation is playing and whether it loops are temporary editor state (a later checkpoint), never saved or exported. Playing an animation never changes the project.
