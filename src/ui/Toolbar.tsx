/**
 * Top toolbar: app identity, the project name (a button that opens the Projects dialog), canvas size and the save status on the left,
 * and the Undo / Redo buttons and the Preview / Export placeholders on the right.
 *
 * Preview and Export are intentionally DISABLED: playback and code export are
 * not part of Phase 1. They are shown so the layout is final.
 */
import { Clapperboard, Download, FolderOpen, Play } from 'lucide-react'
import { useState } from 'react'
import { HistoryButtons } from './HistoryButtons'
import { ProjectsDialog } from './ProjectsDialog'
import { SaveStatus } from './SaveStatus'
import { useProjectStore } from './useStores'

const COMING_LATER = 'Coming in a later phase'

export function Toolbar() {
  const projectName = useProjectStore((state) => state.project.name)
  const canvasWidth = useProjectStore((state) => state.project.canvas.width)
  const canvasHeight = useProjectStore((state) => state.project.canvas.height)
  const [projectsOpen, setProjectsOpen] = useState(false)

  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-line bg-panel px-3">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-md bg-accent text-app">
            <Clapperboard size={16} strokeWidth={2.25} aria-hidden="true" />
          </span>
          <h1 className="m-0 text-[13px] font-semibold tracking-tight">Motion Studio</h1>
        </div>
        <span className="h-5 w-px bg-line" aria-hidden="true" />
        <button
          type="button"
          data-testid="projects-button"
          aria-haspopup="dialog"
          // The visible text is only the project name; the accessible name says what the button does and still contains it.
          aria-label={`Projects. Open project: ${projectName}`}
          title="Projects: open, create, rename, import and export"
          onClick={() => setProjectsOpen(true)}
          className="flex h-8 max-w-64 items-center gap-1.5 rounded-md px-2 text-[13px] text-muted transition-colors hover:bg-raised hover:text-ink"
        >
          <FolderOpen size={14} aria-hidden="true" className="shrink-0" />
          <span className="truncate" data-testid="project-name">
            {projectName}
          </span>
        </button>
        <span className="rounded bg-raised px-1.5 py-0.5 text-[11px] tabular-nums text-faint">
          {canvasWidth} × {canvasHeight}
        </span>
        <span className="h-5 w-px bg-line" aria-hidden="true" />
        <SaveStatus />
      </div>

      <div className="flex items-center gap-2">
        <HistoryButtons />
        <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
        <button
          type="button"
          disabled
          title={COMING_LATER}
          className="flex h-8 items-center gap-1.5 rounded-md border border-line px-3 text-[12px] font-medium text-faint disabled:cursor-not-allowed"
        >
          <Play size={14} aria-hidden="true" />
          Preview
        </button>
        <button
          type="button"
          disabled
          title={COMING_LATER}
          className="flex h-8 items-center gap-1.5 rounded-md bg-raised px-3 text-[12px] font-medium text-faint disabled:cursor-not-allowed"
        >
          <Download size={14} aria-hidden="true" />
          Export
        </button>
      </div>
      <ProjectsDialog open={projectsOpen} onClose={() => setProjectsOpen(false)} />
    </header>
  )
}
