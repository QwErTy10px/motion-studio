/**
 * Properties panel: PLACEHOLDER for Checkpoint 2.
 *
 * It only shows which element is selected (read-only). The editable fields
 * (X, Y, size, rotation, opacity) with validation are built in Checkpoint 3.
 */
import { findElement } from '../domain/projectOperations'
import { useEditorStore } from '../state/editorStore'
import { useProjectStore } from '../state/projectStore'
import { ELEMENT_META } from './elementMeta'

export function PropertiesPanel() {
  const selectedId = useEditorStore((state) => state.selectedElementId)
  const selected = useProjectStore((state) =>
    selectedId === null ? undefined : findElement(state.project, selectedId),
  )

  return (
    <section aria-label="Properties" className="flex h-56 shrink-0 flex-col">
      <div className="flex h-9 shrink-0 items-center px-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Properties</h2>
      </div>
      <div className="px-3 text-[12px] leading-relaxed text-faint" data-testid="properties-summary">
        {selected ? (
          <>
            <p className="font-medium text-ink">{selected.name}</p>
            <p>{ELEMENT_META[selected.type].label}</p>
            <p className="mt-3">Property editing arrives in the next checkpoint.</p>
          </>
        ) : (
          <p>Select an element to see its properties.</p>
        )}
      </div>
    </section>
  )
}
