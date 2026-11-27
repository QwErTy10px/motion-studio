/**
 * Timeline placeholder. Playback and keyframes are NOT part of Phase 1, so this only reserves
 * the space where the timeline will go and says so. It has a fixed height and sits inside the
 * editor layout, so the whole editor still fits the window without page-level scrolling.
 */
import { Clock } from 'lucide-react'

export function TimelinePlaceholder() {
  return (
    <section
      aria-label="Timeline"
      data-testid="timeline"
      className="flex h-[148px] shrink-0 flex-col border-t border-line bg-panel"
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        <Clock size={13} aria-hidden="true" className="text-muted" />
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Timeline</h2>
      </div>
      <div
        className="flex flex-1 items-center justify-center text-[12px] text-muted"
        style={{
          // Decorative ruler ticks every 40px; no real time data is implied.
          backgroundImage:
            'repeating-linear-gradient(90deg, var(--color-line) 0, var(--color-line) 1px, transparent 1px, transparent 40px)',
          backgroundSize: '100% 8px',
          backgroundRepeat: 'no-repeat',
        }}
      >
        Animation timeline and keyframes arrive in a later phase.
      </div>
    </section>
  )
}
