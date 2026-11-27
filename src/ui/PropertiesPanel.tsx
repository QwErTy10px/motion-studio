/**
 * Properties panel: edit X, Y, width, height, rotation and opacity of the selected element,
 * or delete it.
 *
 * Two-way sync needs no extra code: the inputs READ the element from the project store, and a
 * valid edit goes through the `updateElement` command, which writes to the same store the canvas
 * and the selection overlay use. Dragging a handle changes the store, which changes these numbers;
 * typing a number changes the store, which moves the element and its handles.
 */
import { Trash2 } from 'lucide-react'
import { findElement } from '../domain/projectOperations'
import { deleteElement } from '../state/editorCommands'
import { useEditorStore } from '../state/editorStore'
import { useProjectStore } from '../state/projectStore'
import { ELEMENT_META } from './elementMeta'
import { PropertyInput } from './PropertyInput'
import { PROPERTY_FIELDS } from './propertyFields'
import { reportFailure } from './reportFailure'

export function PropertiesPanel() {
  const selectedId = useEditorStore((state) => state.selectedElementId)
  const selected = useProjectStore((state) =>
    selectedId === null ? undefined : findElement(state.project, selectedId),
  )

  return (
    <section aria-label="Properties" className="flex shrink-0 flex-col" data-testid="properties-panel">
      <div className="flex h-9 shrink-0 items-center px-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Properties</h2>
      </div>

      {selected ? (
        <div className="px-3 pb-3" data-testid="properties-summary">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <p className="min-w-0 truncate text-[13px] font-medium text-ink">{selected.name}</p>
            <p className="text-[11px] text-muted">{ELEMENT_META[selected.type].label}</p>
          </div>

          {/* `key` makes React create fresh inputs (and so discard any draft) when the selection changes. */}
          <div key={selected.id} className="grid grid-cols-2 gap-x-2 gap-y-3">
            {PROPERTY_FIELDS.map((field) => (
              <PropertyInput
                key={field.key}
                elementId={selected.id}
                field={field}
                storedValue={selected[field.key]}
              />
            ))}
          </div>

          <button
            type="button"
            data-testid="delete-element"
            onClick={() => reportFailure(deleteElement(selected.id))}
            className="mt-4 flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-line text-[12px] font-medium text-muted transition-colors hover:border-danger hover:bg-danger/10 hover:text-danger"
          >
            <Trash2 size={14} aria-hidden="true" />
            Delete element
          </button>
        </div>
      ) : (
        <p className="px-3 pb-4 text-[12px] leading-relaxed text-muted" data-testid="properties-summary">
          Select an element to see its properties.
        </p>
      )}
    </section>
  )
}
