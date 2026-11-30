/**
 * The editor shell: six regions that together fill the window exactly (no page scrolling).
 *
 *   ┌───────────────────────────────────────────────┐
 *   │ Toolbar                                       │
 *   ├─────────┬─────────────────────────┬───────────┤
 *   │ Toolbox │ Canvas workspace        │ Layers    │
 *   │         │ (scrolls inside itself) ├───────────┤
 *   │         │                         │ Properties│
 *   ├─────────┴─────────────────────────┴───────────┤
 *   │ Timeline (placeholder)                        │
 *   └───────────────────────────────────────────────┘
 *
 * The toolbar and timeline have fixed heights; the middle row takes the rest. Every region that
 * can overflow scrolls inside itself, so the page never does.
 *
 * This component only arranges the regions, registers the global keyboard shortcuts (Delete, Undo, Redo),
 * connects the page lifecycle to autosave, and locks the editor while the saved project is loading.
 */
import { CanvasWorkspace } from './CanvasWorkspace'
import { LayersPanel } from './LayersPanel'
import { PropertiesPanel } from './PropertiesPanel'
import { TimelinePlaceholder } from './TimelinePlaceholder'
import { Toolbar } from './Toolbar'
import { Toolbox } from './Toolbox'
import { useEditorShortcuts } from './useEditorShortcuts'
import { usePersistenceLifecycle } from './usePersistenceLifecycle'
import { usePersistenceStore } from './useStores'

export function EditorLayout() {
  useEditorShortcuts()
  usePersistenceLifecycle()
  // While the saved project is being opened the editor shows the empty starting project. Nothing may
  // be edited then, or the edit would be thrown away (or saved against the wrong project) the moment
  // the real one arrives. `inert` blocks pointer, keyboard and focus for everything inside.
  const loading = usePersistenceStore((state) => state.status === 'loading')

  return (
    <div inert={loading} aria-busy={loading} className="flex h-full flex-col overflow-hidden bg-app text-ink">
      <Toolbar />
      <div className="flex min-h-0 flex-1">
        <Toolbox />
        <CanvasWorkspace />
        <aside aria-label="Layers and properties" className="flex min-h-0 w-[280px] shrink-0 flex-col border-l border-line bg-panel">
          <LayersPanel />
          <PropertiesPanel />
        </aside>
      </div>
      <TimelinePlaceholder />
    </div>
  )
}
