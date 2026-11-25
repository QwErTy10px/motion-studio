/**
 * THROWAWAY SPIKE: proves react-moveable 0.56 works with React 19 + StrictMode.
 *
 * It mirrors the pattern the real editor will use:
 *  - React state is the single source of truth (the "box").
 *  - The element is positioned only with `transform: translate() rotate()`.
 *  - Moveable events write into state; React re-renders the element;
 *    then we call `updateRect()` so Moveable's handles follow the element.
 *
 * Delete this folder once the real SelectionOverlay exists (Checkpoint 3).
 */
import { StrictMode, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import Moveable from 'react-moveable'

interface Box {
  x: number
  y: number
  width: number
  height: number
  rotation: number
}

function Spike() {
  const [box, setBox] = useState<Box>({ x: 100, y: 80, width: 160, height: 100, rotation: 0 })
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  const moveableRef = useRef<Moveable>(null)

  // After React has applied the new geometry, tell Moveable to re-measure.
  useLayoutEffect(() => {
    moveableRef.current?.updateRect()
  }, [box])

  return (
    <div
      data-testid="canvas"
      style={{ position: 'relative', width: 960, height: 540, margin: 40, background: '#1b1e27' }}
    >
      <div
        ref={setTarget}
        data-testid="target"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: box.width,
          height: box.height,
          background: '#6366f1',
          transformOrigin: '50% 50%',
          transform: `translate(${box.x}px, ${box.y}px) rotate(${box.rotation}deg)`,
        }}
      />
      <Moveable
        ref={moveableRef}
        target={target}
        origin={false}
        draggable
        resizable
        rotatable
        throttleDrag={0}
        throttleResize={0}
        throttleRotate={0}
        // FINDING: by default Moveable measures the element's real DOM size right after
        // each resize event and fires a second, "corrective" onResize if it differs from
        // what it computed. React only applies our new size on the NEXT render, so
        // Moveable sees the stale DOM size and overwrites our state with it.
        // Because React state owns the geometry, we switch that check off.
        checkResizableError={false}
        onDragStart={(e) => {
          e.set([box.x, box.y])
        }}
        onDrag={(e) => {
          const [x, y] = e.beforeTranslate
          setBox((b) => ({ ...b, x: x ?? b.x, y: y ?? b.y }))
        }}
        onResizeStart={(e) => {
          e.setOrigin(['%', '%'])
          // `dragStart` is typed `false | OnDragStart`, so check it before use.
          if (e.dragStart) e.dragStart.set([box.x, box.y])
        }}
        onResize={(e) => {
          const [x, y] = e.drag.beforeTranslate
          setBox((b) => ({
            ...b,
            width: e.width,
            height: e.height,
            x: x ?? b.x,
            y: y ?? b.y,
          }))
        }}
        onRotateStart={(e) => {
          e.set(box.rotation)
        }}
        onRotate={(e) => {
          setBox((b) => ({ ...b, rotation: e.beforeRotation }))
        }}
      />
      <pre data-testid="readout" style={{ position: 'absolute', left: 0, bottom: -120 }}>
        {JSON.stringify(box)}
      </pre>
    </div>
  )
}

// `?nostrict` turns StrictMode off so we can compare behaviour with and without it.
const useStrictMode = !new URLSearchParams(location.search).has('nostrict')
const app = useStrictMode ? (
  <StrictMode>
    <Spike />
  </StrictMode>
) : (
  <Spike />
)
createRoot(document.getElementById('root')!).render(app)
