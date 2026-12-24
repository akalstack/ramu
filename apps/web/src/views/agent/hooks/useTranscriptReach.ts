import { useCallback, useState, type RefObject } from 'react'
import { clearView } from '../../../lib/clearView'
import { releaseFollow } from './useTranscriptScroll'

/** Frames to wait for the list to draw every row; it draws them over a frame or two. */
const DRAW_FRAMES = 30
/**
 * How long every row stays drawn after the scroll to a target starts: past a smooth scroll's end (revealFound waits up
 * to 450ms). Rows far from the view folding back to estimated heights mid-glide move the target from under the scroll.
 */
const SETTLE_MS = 800

export type TranscriptReach = (request: {
  /** Looks for the target among the rows in the page. */
  find: () => HTMLElement | null
  /** Shows the target; what it returns runs when the request is cancelled. */
  reveal: (target: HTMLElement) => void | (() => void)
  /** The target is in no row the transcript has. */
  missing?: () => void
  /** Draws every row before looking, for a target the rows on screen could also match. */
  everywhere?: boolean
}) => () => void

/**
 * Reaching something in the transcript, which keeps only the rows near the view in the page: a target that is not
 * there is looked for again once every row is drawn, and the row it is in then stays drawn, so it is still there when
 * the scroll to it lands. The transcript stops following new output first, or it would return to the end from there.
 * Returns the request and what the list should draw for it.
 */
export function useTranscriptReach(scroller: RefObject<HTMLElement | null>) {
  const [drawing, setDrawing] = useState(0)
  const [pinned, setPinned] = useState<string | null>(null)
  const reach = useCallback<TranscriptReach>(
    ({ find, reveal, missing, everywhere }) => {
      let cancelled = false
      let frame = 0
      let settle: number | undefined
      let undo: (() => void) | undefined
      let drawingAll = false
      // Once the target was shown, where the view goes is the reader's: they may already be scrolling away from it.
      let turned = false
      const onTurn = () => (turned = true)
      const view = scroller.current
      const watch = () => {
        for (const kind of ['wheel', 'touchmove'] as const) view?.addEventListener(kind, onTurn, { passive: true })
      }
      const unwatch = () => {
        for (const kind of ['wheel', 'touchmove'] as const) view?.removeEventListener(kind, onTurn)
      }
      const stopDrawing = () => {
        if (drawingAll) setDrawing((count) => count - 1)
        drawingAll = false
      }
      const show = (target: HTMLElement) => {
        setPinned(target.closest<HTMLElement>('[data-transcript-row]')?.dataset.transcriptRow ?? null)
        const cleanup = reveal(target)
        if (cleanup) undo = cleanup
      }
      // Let go of the end before any row is drawn: a transcript still following would answer the rows drawn for the
      // search, and the scroll to the target, by snapping back to the end, which is where a reader at the bottom is.
      releaseFollow(scroller.current)
      const found = everywhere ? null : find()
      if (found) show(found)
      else {
        drawingAll = true
        setDrawing((count) => count + 1)
        const attempt = (left: number) => {
          if (cancelled) return
          const target = find()
          // One more frame once it is there, so the rows around it have their real heights before the scroll is aimed.
          if (target)
            frame = requestAnimationFrame(() => {
              show(target)
              watch()
              settle = window.setTimeout(() => {
                stopDrawing()
                // Once the far rows fold back, aim again if the target ended up out of view; looked up afresh, since
                // drawing fewer rows can replace its element.
                frame = requestAnimationFrame(() =>
                  requestAnimationFrame(() => {
                    unwatch()
                    const again = !cancelled && !turned && (find() ?? (target.isConnected ? target : null))
                    const view = scroller.current && clearView(scroller.current)
                    const box = again && again.getBoundingClientRect()
                    if (again && box && view && (box.bottom < view.top || box.top > view.bottom))
                      again.scrollIntoView({ block: 'center' })
                  }),
                )
              }, SETTLE_MS)
            })
          else if (left > 1) frame = requestAnimationFrame(() => attempt(left - 1))
          else {
            stopDrawing()
            missing?.()
          }
        }
        frame = requestAnimationFrame(() => attempt(DRAW_FRAMES))
      }
      return () => {
        cancelled = true
        cancelAnimationFrame(frame)
        window.clearTimeout(settle)
        unwatch()
        stopDrawing()
        undo?.()
      }
    },
    [scroller],
  )
  return { reach, everything: drawing > 0, pinned }
}
