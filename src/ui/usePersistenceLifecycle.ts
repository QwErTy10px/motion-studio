/**
 * Connects the page's lifecycle to autosave: save when the page is leaving, and warn when leaving
 * could lose work.
 *
 * Autosave normally waits about a second after the last edit. If the tab is hidden (switched away,
 * minimised, or being closed) in that second, the edit would wait forever, or be lost. So hiding the
 * page asks for an immediate write. `visibilitychange` is the dependable event for that, `pagehide`
 * covers browsers that skip it, and the browser still gets a moment to START the write. Starting is all
 * that can be asked: IndexedDB cannot guarantee it finishes if the page is already going away.
 *
 * `beforeunload` shows the browser's own "leave site?" prompt, but ONLY when work really is at risk
 * (a failed save, an unresolved conflict, a write still running). A prompt on every ordinary edit
 * would be noise, and the flush above already covers that case.
 */
import { useEffect } from 'react'
import { flushSave, hasUnsavedRisk } from '../state/persistenceCommands'

export function usePersistenceLifecycle(): void {
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') void flushSave()
    }
    const onPageHide = () => void flushSave()
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (hasUnsavedRisk()) event.preventDefault()
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [])
}
