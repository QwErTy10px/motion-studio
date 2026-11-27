/**
 * Layers panel: lists every element, front layer first, and shows which is selected.
 *
 * It reads the SAME `selectedElementId` as the canvas, from the editor store. That is the
 * whole "synchronisation": there is only one copy of the selection, so the canvas and
 * this list can never disagree. Clicking a row calls the same `selectElement` command
 * the canvas uses.
 */
import { useMemo } from 'react'
import { selectElement } from '../state/editorCommands'
import { useEditorStore } from '../state/editorStore'
import { useProjectStore } from '../state/projectStore'
import { ELEMENT_META } from './elementMeta'
import { layersFrontToBack } from './layerOrder'
import { reportFailure } from './reportFailure'

export function LayersPanel() {
  const elements = useProjectStore((state) => state.project.elements)
  const selectedId = useEditorStore((state) => state.selectedElementId)

  // `elements` only gets a new identity when the project changes, so the reversed copy
  // is rebuilt only then. (Creating a new array inside the selector itself would make
  // Zustand think the state changed on every render.)
  const layers = useMemo(() => layersFrontToBack(elements), [elements])

  return (
    <section aria-label="Layers" className="flex min-h-0 flex-1 flex-col border-b border-line">
      <div className="flex h-9 shrink-0 items-center justify-between px-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Layers</h2>
        <span className="text-[11px] tabular-nums text-faint">{layers.length}</span>
      </div>

      {layers.length === 0 ? (
        <p className="px-3 py-4 text-[12px] leading-relaxed text-faint">
          No layers yet. Elements you add appear here, front layer on top.
        </p>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2" data-testid="layers-list">
          {layers.map((element) => {
            const { icon: Icon, label } = ELEMENT_META[element.type]
            const selected = element.id === selectedId
            return (
              <li key={element.id}>
                <button
                  type="button"
                  aria-pressed={selected}
                  data-testid={`layer-${element.id}`}
                  data-selected={selected}
                  onClick={() => reportFailure(selectElement(element.id))}
                  className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-left transition-colors ${
                    selected ? 'bg-accent-soft text-ink' : 'text-muted hover:bg-hover hover:text-ink'
                  }`}
                >
                  <Icon
                    size={14}
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className={selected ? 'text-accent' : 'text-faint'}
                  />
                  <span className="min-w-0 flex-1 truncate text-[12px]">{element.name}</span>
                  <span className="text-[11px] text-faint">{label}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
