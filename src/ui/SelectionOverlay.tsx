/**
 * Selection overlay: the ONLY file that imports react-moveable (enforced by uiBoundary.test.ts).
 *
 * It draws drag / resize / rotate handles around the selected element and turns what the
 * user does with them into `updateElement` commands. Moveable never keeps its own copy of
 * the geometry: React state (the project store) is the single source of truth, so a number
 * typed in the properties panel and a handle dragged on the canvas always agree.
 *
 * Why this component is rendered OUTSIDE the clipped stage (see CanvasWorkspace):
 * the stage clips elements at the canvas edge, but handles must stay visible where an
 * element is dragged partly off-canvas. Moveable draws its handles next to this component
 * in the DOM, so it must live in an unclipped parent (the "frame").
 *
 * Gestures use the same transform convention as the data model (types.ts):
 *   transform: translate(x, y) rotate(rotation), origin 50% 50%.
 */
import { useLayoutEffect, useRef, type PointerEvent } from 'react'
import Moveable from 'react-moveable'
import { findElement } from '../domain/projectOperations'
import { updateElement } from '../state/editorCommands'
import { useEditorStore } from '../state/editorStore'
import { useProjectStore } from '../state/projectStore'
import { roundGeometryPatch, type GeometryPatch } from './geometry'

interface Props {
  /**
   * The unclipped frame that holds the stage. Moveable measures positions relative to its
   * container, so it must be told which element that is (see `container` below).
   */
  container: HTMLElement
}

export function SelectionOverlay({ container }: Props) {
  const selectedId = useEditorStore((state) => state.selectedElementId)
  const element = useProjectStore((state) =>
    selectedId === null ? undefined : findElement(state.project, selectedId),
  )

  // After React applies new geometry (from a gesture OR from the properties panel),
  // tell Moveable to re-measure so the handles follow the element.
  const moveableRef = useRef<Moveable>(null)
  useLayoutEffect(() => {
    moveableRef.current?.updateRect()
  }, [element])

  if (!element) return null

  // Moveable accepts a CSS selector and resolves it itself AFTER React has committed the DOM.
  // That matters for a freshly added element: its node does not exist yet while this component
  // renders, so looking it up here (or storing it in state from an effect) would be a render late.
  // The canvas components stay unaware of Moveable; they only expose `data-element-id`.
  const target = `[data-element-id="${CSS.escape(element.id)}"]`

  /**
   * Gestures send many updates per second. A rejected update (for example a width below the
   * minimum) simply leaves the element as it was, so the result is deliberately not logged:
   * that would flood the console while dragging past a limit.
   */
  const apply = (patch: GeometryPatch) => {
    updateElement(element.id, roundGeometryPatch(patch))
  }

  /**
   * Handles live inside the workspace, which treats a pointer-down on empty space as "deselect".
   * Stopping the event here (React-level only; Moveable listens natively) keeps the selection
   * alive while a handle is being dragged.
   */
  const keepSelection = (event: PointerEvent) => event.stopPropagation()

  return (
    // A zero-size box pinned to the frame's top-left corner. Its job is the event boundary above.
    // (Handle positions come from the `container` prop below, not from this box.)
    // It has no area, so it never blocks clicks on the elements beneath it.
    <div className="absolute left-0 top-0 h-0 w-0" onPointerDown={keepSelection}>
      <Moveable
        ref={moveableRef}
        target={target}
        // WITHOUT this, Moveable places its handles using page coordinates inside a parent that is
        // itself offset on the page, so every handle is drawn shifted by the frame's position and
        // rotation pivots around the wrong point. Found by the browser tests, not by unit tests.
        container={container}
        className="selection-overlay"
        origin={false}
        draggable
        resizable
        rotatable
        rotationPosition="top"
        throttleDrag={0}
        throttleResize={0}
        throttleRotate={0}
        // FINDING (verified in a browser spike, 23 of 23 checks): by default Moveable measures the
        // element's real DOM size right after each resize event and fires a second, "corrective"
        // onResize if it differs from what it computed. React only applies our new size on the NEXT
        // render, so Moveable sees the stale DOM size and overwrites our state with it.
        // Because React state owns the geometry, we switch that check off.
        checkResizableError={false}
        // --- Move ---
        onDragStart={(event) => {
          // Tell Moveable where the element currently is (our x, y), so its deltas start from the stored value.
          event.set([element.x, element.y])
        }}
        onDrag={(event) => {
          const [x, y] = event.beforeTranslate
          apply({ x, y })
        }}
        // --- Resize (works at any rotation) ---
        onResizeStart={(event) => {
          // Resize around the element's own (rotated) box, matching `transform-origin: 50% 50%`.
          event.setOrigin(['%', '%'])
          // Resizing from a left/top handle also moves the box. Moveable reports that move through
          // a nested drag, which needs the same starting translate as a plain drag. `dragStart` is
          // typed `false | OnDragStart`, so check it first.
          if (event.dragStart) event.dragStart.set([element.x, element.y])
        }}
        onResize={(event) => {
          const [x, y] = event.drag.beforeTranslate
          apply({ width: event.width, height: event.height, x, y })
        }}
        // --- Rotate ---
        onRotateStart={(event) => {
          event.set(element.rotation)
        }}
        onRotate={(event) => {
          apply({ rotation: event.beforeRotation })
        }}
      />
    </div>
  )
}
