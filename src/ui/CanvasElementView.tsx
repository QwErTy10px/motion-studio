/**
 * Draws ONE element on the canvas.
 *
 * It receives the element as a prop (data from the project store) and never changes it.
 * Clicking calls the `selectElement` command, so selection lives in the editor store
 * and the layers panel sees the same value.
 *
 * `memo` skips re-rendering when the element object is unchanged. That works because
 * the domain operations use Immer: changing one element leaves the others with the same
 * object identity.
 */
import { memo, type KeyboardEvent, type PointerEvent } from 'react'
import type { CanvasElement } from '../domain/types'
import { selectElement } from '../state/editorCommands'
import { elementCss } from './elementCss'
import { reportFailure } from './reportFailure'

interface Props {
  element: CanvasElement
  selected: boolean
}

function CanvasElementViewBase({ element, selected }: Props) {
  const select = () => reportFailure(selectElement(element.id))

  const handlePointerDown = (event: PointerEvent) => {
    // Stop the event here, otherwise the workspace behind would treat it as an
    // "empty area" click and immediately deselect.
    event.stopPropagation()
    select()
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      select()
    }
  }

  const hasLabel = element.type === 'text' || element.type === 'button'

  return (
    // A real <button> would be the better element, but this one is the Moveable target and is laid out only by
    // `transform`, width and height (see elementCss). Swapping the element would change text layout and risk the
    // verified Moveable behaviour (ROADMAP L-9), so it stays a focusable div with the button role and keys.
    <div
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- see the comment above
      role="button"
      tabIndex={0}
      aria-label={element.name}
      aria-pressed={selected}
      data-testid={`canvas-element-${element.id}`}
      data-element-id={element.id}
      data-selected={selected}
      onPointerDown={handlePointerDown}
      onKeyDown={handleKeyDown}
      style={elementCss(element)}
      // The selection box and handles are drawn by SelectionOverlay, so a selected element needs
      // no outline of its own. Unselected ones get a faint hover outline as a "you can click me" hint.
      className={selected ? 'cursor-move' : 'cursor-default hover:outline-1 hover:outline-accent/60'}
    >
      {hasLabel ? element.text : null}
    </div>
  )
}

export const CanvasElementView = memo(CanvasElementViewBase)
