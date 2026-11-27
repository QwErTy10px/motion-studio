/**
 * The canvas workspace: a scrollable, dotted work area that holds the stage
 * (the 960×540 artboard) and draws every element from the project store.
 *
 * Data flow (read-only): project store → `elements` → one <CanvasElementView> each.
 * Elements are drawn in array order, so later ones paint on top. That IS the
 * back → front stacking rule from types.ts, with no extra z-index logic.
 *
 * Clicking the empty workspace or the stage clears the selection. Elements stop their
 * own pointer events, so clicking an element never reaches this handler.
 */
import { selectElement } from '../state/editorCommands'
import { useEditorStore } from '../state/editorStore'
import { useProjectStore } from '../state/projectStore'
import { CanvasElementView } from './CanvasElementView'
import { reportFailure } from './reportFailure'

export function CanvasWorkspace() {
  const canvas = useProjectStore((state) => state.project.canvas)
  const elements = useProjectStore((state) => state.project.elements)
  const selectedId = useEditorStore((state) => state.selectedElementId)

  return (
    <main
      data-testid="canvas-workspace"
      onPointerDown={() => reportFailure(selectElement(null))}
      className="relative min-w-0 flex-1 overflow-auto bg-app"
      style={{
        // A subtle dot grid, drawn with CSS so there is no image to load.
        backgroundImage: 'radial-gradient(var(--color-line) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }}
    >
      <div className="grid min-h-full w-max min-w-full place-items-center p-10">
        <div
          data-testid="canvas-stage"
          aria-label="Canvas"
          className="relative shrink-0 shadow-[0_0_0_1px_var(--color-line),0_24px_60px_-12px_rgba(0,0,0,0.6)]"
          style={{
            width: canvas.width,
            height: canvas.height,
            backgroundColor: canvas.backgroundColor,
          }}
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
      </div>
    </main>
  )
}
