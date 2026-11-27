/**
 * The canvas workspace: a scrollable, dotted work area that holds the stage
 * (the 960×540 artboard) and draws every element from the project store.
 *
 * Data flow (read-only): project store → `elements` → one <CanvasElementView> each.
 * Elements are drawn in array order, so later ones paint on top. That IS the
 * back → front stacking rule from types.ts, with no extra z-index logic.
 *
 * CLIPPING vs HANDLES. Two nested boxes of the same size:
 *   frame  (not clipped)  ── holds the selection overlay, so its handles can sit outside the canvas
 *     └─ stage (clipped)  ── holds the elements; anything outside 0..width / 0..height is cut off
 * The overlay is a sibling of the stage, not a child, which is what keeps handles visible
 * where an element has been dragged partly off the canvas.
 *
 * Clicking the empty workspace or the stage clears the selection. Elements and the overlay stop
 * their own pointer events, so clicking them never reaches this handler.
 */
import { useState } from 'react'
import { selectElement } from '../state/editorCommands'
import { useEditorStore } from '../state/editorStore'
import { useProjectStore } from '../state/projectStore'
import { CanvasElementView } from './CanvasElementView'
import { shouldClearSelection } from './pointer'
import { reportFailure } from './reportFailure'
import { SelectionOverlay } from './SelectionOverlay'

export function CanvasWorkspace() {
  const canvas = useProjectStore((state) => state.project.canvas)
  const elements = useProjectStore((state) => state.project.elements)
  const selectedId = useEditorStore((state) => state.selectedElementId)

  // The frame's DOM node, handed to the overlay as Moveable's positioning container.
  // A state (set from a ref callback) so the overlay renders once the node exists.
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)

  return (
    <main
      data-testid="canvas-workspace"
      onPointerDown={(event) => {
        const box = event.currentTarget.getBoundingClientRect()
        const press = {
          button: event.button,
          x: event.clientX - box.left,
          y: event.clientY - box.top,
          contentWidth: event.currentTarget.clientWidth,
          contentHeight: event.currentTarget.clientHeight,
        }
        if (shouldClearSelection(press)) reportFailure(selectElement(null))
      }}
      className="relative min-h-0 min-w-0 flex-1 overflow-auto bg-app"
      style={{
        // A subtle dot grid, drawn with CSS so there is no image to load.
        backgroundImage: 'radial-gradient(var(--color-line) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }}
    >
      {/* The padding leaves room for handles (the rotation handle sits ~40px above an element). */}
      <div className="grid min-h-full w-max min-w-full place-items-center p-14">
        <div
          ref={setFrame}
          data-testid="canvas-frame"
          className="relative shrink-0"
          style={{ width: canvas.width, height: canvas.height }}
        >
          <div
            data-testid="canvas-stage"
            aria-label="Canvas"
            className="absolute inset-0 overflow-hidden shadow-[0_0_0_1px_var(--color-line),0_24px_60px_-12px_rgba(0,0,0,0.6)]"
            style={{ backgroundColor: canvas.backgroundColor }}
          >
            {elements.map((element) => (
              <CanvasElementView key={element.id} element={element} selected={element.id === selectedId} />
            ))}

            {elements.length === 0 ? (
              <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-[13px] text-faint">
                Add an element from the toolbox to get started
              </p>
            ) : null}
          </div>

          {frame ? <SelectionOverlay container={frame} /> : null}
        </div>
      </div>
    </main>
  )
}
