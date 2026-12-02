/**
 * Builds brand-new elements with sensible defaults.
 *
 * Adding a new element type later means adding one entry to `TYPE_DEFAULTS`
 * (plus the type in `types.ts` and `schema.ts`).
 */
import type { CanvasElement, ElementStyle, ElementType, MotionProject } from './types'

interface TypeDefaults {
  /** Used in layer names: "Rectangle 1". */
  label: string
  width: number
  height: number
  text?: string
  style: ElementStyle
}

const TYPE_DEFAULTS: Record<ElementType, TypeDefaults> = {
  text: {
    label: 'Text',
    width: 200,
    height: 48,
    text: 'Text',
    style: { backgroundColor: 'transparent', color: '#ffffff', borderRadius: 0, fontSize: 32, fontWeight: 600 },
  },
  rectangle: {
    label: 'Rectangle',
    width: 200,
    height: 120,
    style: { backgroundColor: '#6366f1', color: '#ffffff', borderRadius: 8, fontSize: 16, fontWeight: 400 },
  },
  circle: {
    label: 'Circle',
    width: 120,
    height: 120,
    style: { backgroundColor: '#ec4899', color: '#ffffff', borderRadius: 0, fontSize: 16, fontWeight: 400 },
  },
  button: {
    label: 'Button',
    width: 160,
    height: 48,
    text: 'Button',
    style: { backgroundColor: '#22c55e', color: '#052e16', borderRadius: 8, fontSize: 16, fontWeight: 600 },
  },
}

/** How far (px) each new element is shifted so new ones don't hide exactly behind older ones. */
const CASCADE_STEP = 24
const CASCADE_LENGTH = 8

/**
 * Picks the next free layer name for a type, e.g. "Rectangle 3".
 *
 * It uses the highest existing number + 1 rather than counting elements,
 * so deleting "Rectangle 1" and adding another never creates a duplicate name.
 */
export function nextElementName(project: MotionProject, type: ElementType): string {
  const label = TYPE_DEFAULTS[type].label
  const pattern = new RegExp(`^${label} (\\d+)$`)
  let highest = 0
  for (const element of project.elements) {
    const match = pattern.exec(element.name)
    if (match?.[1]) highest = Math.max(highest, Number(match[1]))
  }
  return `${label} ${highest + 1}`
}

/**
 * Creates (but does NOT add) a new element, centred on the canvas and nudged
 * a little for each existing element.
 *
 * `id` is a parameter, not hard-wired, so tests can pass a fixed id.
 * By default we use `crypto.randomUUID()`, available in browsers and Node.
 */
export function createElement(
  project: MotionProject,
  type: ElementType,
  id: string = crypto.randomUUID(),
): CanvasElement {
  const defaults = TYPE_DEFAULTS[type]
  const cascade = CASCADE_STEP * (project.elements.length % CASCADE_LENGTH)

  const element: CanvasElement = {
    id,
    type,
    name: nextElementName(project, type),
    x: Math.round((project.canvas.width - defaults.width) / 2) + cascade,
    y: Math.round((project.canvas.height - defaults.height) / 2) + cascade,
    width: defaults.width,
    height: defaults.height,
    rotation: 0,
    opacity: 1,
    scale: 1,
    style: { ...defaults.style },
  }
  if (defaults.text !== undefined) element.text = defaults.text
  return element
}
