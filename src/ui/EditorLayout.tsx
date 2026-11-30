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
 * This component only arranges the regions, plus registers the global keyboard shortcuts (Delete, Undo, Redo).
 */
import { CanvasWorkspace } from './CanvasWorkspace'
import { LayersPanel } from './LayersPanel'
import { PropertiesPanel } from './PropertiesPanel'
import { TimelinePlaceholder } from './TimelinePlaceholder'
import { Toolbar } from './Toolbar'
import { Toolbox } from './Toolbox'
import { useEditorShortcuts } from './useEditorShortcuts'

export function EditorLayout() {
  useEditorShortcuts()

  return (
    <div className="flex h-full flex-col overflow-hidden bg-app text-ink">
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
