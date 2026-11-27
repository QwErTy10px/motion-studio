/**
 * Decides whether a pointer press on the canvas workspace should clear the selection.
 *
 * Pure function over plain numbers, so it is unit-tested. The workspace is a scrolling box, and a
 * press on its scrollbar arrives as a press on the workspace itself. Without this check, grabbing
 * a scrollbar, or right-clicking for a context menu, would deselect the element being edited.
 */
export interface WorkspacePress {
  /** 0 = primary (left) button, 1 = middle, 2 = secondary (right). */
  button: number
  /** Press position relative to the workspace's top-left corner, in px. */
  x: number
  y: number
  /** Size of the area that holds content. This EXCLUDES any scrollbars. */
  contentWidth: number
  contentHeight: number
}

export function shouldClearSelection(press: WorkspacePress): boolean {
  if (press.button !== 0) return false
  const onScrollbar = press.x >= press.contentWidth || press.y >= press.contentHeight
  return !onScrollbar
}
