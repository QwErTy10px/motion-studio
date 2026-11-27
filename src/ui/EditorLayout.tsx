/**
 * The editor shell: five regions.
 *
 *   ┌───────────────────────────────────────────────┐
 *   │ Toolbar                                       │
 *   ├─────────┬─────────────────────────┬───────────┤
 *   │ Toolbox │ Canvas workspace        │ Layers    │
 *   │         │                         ├───────────┤
 *   │         │                         │ Properties│
 *   └─────────┴─────────────────────────┴───────────┘
 *
 * This component only arranges the regions. It holds no state.
 */
import { CanvasWorkspace } from './CanvasWorkspace'
import { LayersPanel } from './LayersPanel'
import { PropertiesPanel } from './PropertiesPanel'
import { Toolbar } from './Toolbar'
import { Toolbox } from './Toolbox'

export function EditorLayout() {
  return (
    <div className="flex h-full flex-col bg-app text-ink">
      <Toolbar />
      <div className="flex min-h-0 flex-1">
        <Toolbox />
        <CanvasWorkspace />
        <aside className="flex w-[280px] shrink-0 flex-col border-l border-line bg-panel">
          <LayersPanel />
          <PropertiesPanel />
        </aside>
      </div>
    </div>
  )
}
