import { useSectionActive } from '../navigation/SectionLayout'
import { usePaneLive } from '../workspace/workspace'
import { cn } from 'cn'

/**
 * Free space in a row at the top of the window that moves it. The window reads drag areas by their place on screen,
 * whatever is drawn over them, and takes every click there. A view kept mounted (`keptView`) still has its boxes, and
 * no style reaches them once it is hidden, so the area itself goes away while its page or pane is off screen.
 *
 * As the first thing in a `relative` row it fills the row, under controls that are `no-drag`.
 */
export function WindowDragArea({ className }: { className?: string }) {
  const section = useSectionActive()
  const pane = usePaneLive()
  if (!section || !pane) return null
  return (
    <div
      aria-hidden="true"
      data-window-drag=""
      className={cn('pointer-events-none absolute inset-0 [-webkit-app-region:drag]', className)}
    />
  )
}
