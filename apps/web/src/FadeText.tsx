import { reducedMotion } from './workspace/panelMotion'
import { useLayoutEffect, useRef } from 'react'

const ROW = '.task-row'
/** Every title moves at this one speed, in pixels a second, however much of it is hidden. */
const SPEED = 60
/** A pointer passing over the list moves no titles. */
const HOVER_DELAY = 350

const unmeasured: { el: HTMLElement; fades: () => void }[] = []

/**
 * Shows the first fades of every line drawn together, once all of them were measured: a list of a hundred rows that
 * each measured and then changed itself had the page laid out again for every row. It still comes before the paint.
 * It lands with no transition: rows remount when another host comes on screen, and a name that is already truncated
 * must show its fade at once, not fade it in again.
 */
function showFirstFades(el: HTMLElement, fades: () => void) {
  if (unmeasured.push({ el, fades }) > 1) return
  queueMicrotask(() => {
    const lines = unmeasured.splice(0)
    for (const line of lines) {
      line.el.style.transition = 'none'
      line.fades()
    }
    void lines[0]?.el.offsetWidth
    for (const line of lines) line.el.style.transition = ''
  })
}

/** How long revealing `overflow` hidden pixels takes, so a short and a long title slide at the same pace. */
export const slideDuration = (overflow: number) => (Math.max(0, overflow) / SPEED) * 1000

/**
 * One line of text that fades only at an edge that has more text beyond it, like every other scroll fade (`.fade-text` in styles.css).
 * While the row it sits in is hovered or focused, the text slides to reveal the rest, then back when the pointer leaves.
 * The fades follow what is on screen at each moment: the right one stays until the end of the text is in view.
 */
export function FadeText({
  text,
  className = '',
  tooltip = true,
}: {
  text: string
  className?: string
  /** Off where a richer preview already shows the whole text, such as a thread row's hover card. */
  tooltip?: boolean
}) {
  const box = useRef<HTMLSpanElement>(null)
  const line = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = box.current,
      inner = line.current
    if (!el || !inner) return
    const row = el.closest<HTMLElement>(ROW)
    let slide: { animation: Animation; from: number; to: number } | null = null,
      waiting: ReturnType<typeof setTimeout> | undefined,
      // The hidden pixels passed so far when nothing moves.
      rest = 0,
      revealing = false
    // The line's own width: the box's scrollWidth shrinks while the line is moved to the left.
    const overflow = () => Math.max(0, inner.offsetWidth - el.clientWidth)
    const shown = () => {
      if (!slide) return rest
      const { animation, from, to } = slide
      const progress = Number(animation.currentTime ?? 0) / slideDuration(Math.abs(to - from))
      return from + (to - from) * Math.min(1, progress)
    }
    const fades = (hidden = overflow()) => {
      const at = shown()
      el.toggleAttribute('data-fade-left', Math.max(at, slide?.to ?? 0) > 1)
      el.toggleAttribute('data-fade-right', hidden - at > 1)
    }
    const settle = (at: number) => {
      slide?.animation.cancel()
      slide = null
      rest = at
      inner.style.transform = at ? `translateX(${-at}px)` : ''
      fades()
    }
    // Goes on from wherever the line is now, so buttons that narrow the box mid-slide only move the end further.
    const reveal = () => {
      const to = overflow() > 1 ? overflow() : 0
      if (to === (slide ? slide.to : rest)) return fades()
      if (reducedMotion()) return settle(to)
      const from = shown()
      slide?.animation.cancel()
      // A transform runs on the compositor at an even pace, where stepping scrollLeft moved in whole pixels and stalled
      // whenever the app was busy, so the same title looked fast one time and slow the next.
      const animation = inner.animate(
        [{ transform: `translateX(${-from}px)` }, { transform: `translateX(${-to}px)` }],
        { duration: slideDuration(Math.abs(to - from)), easing: 'linear', fill: 'forwards' },
      )
      animation.onfinish = () => settle(to)
      slide = { animation, from, to }
      fades()
    }
    const enter = () => {
      if (revealing || waiting !== undefined) return
      const start = () => {
        waiting = undefined
        revealing = true
        reveal()
      }
      if (reducedMotion()) start()
      else waiting = setTimeout(start, HOVER_DELAY)
    }
    // Going back is immediate: only the slide forward is animated.
    const leave = () => {
      clearTimeout(waiting)
      waiting = undefined
      revealing = false
      settle(0)
    }
    // Focus moving between the row and its buttons, or leaving a row still under the pointer, is not leaving the row.
    const blur = (event: FocusEvent) => {
      if (!row?.contains(event.relatedTarget as Node | null) && !row?.matches(':hover')) leave()
    }
    const hidden = overflow()
    showFirstFades(el, () => fades(hidden))
    const observer = new ResizeObserver(() => (revealing ? reveal() : fades()))
    observer.observe(el)
    row?.addEventListener('mouseenter', enter)
    row?.addEventListener('mouseleave', leave)
    row?.addEventListener('focusin', enter)
    row?.addEventListener('focusout', blur)
    return () => {
      clearTimeout(waiting)
      slide?.animation.cancel()
      inner.style.transform = ''
      observer.disconnect()
      row?.removeEventListener('mouseenter', enter)
      row?.removeEventListener('mouseleave', leave)
      row?.removeEventListener('focusin', enter)
      row?.removeEventListener('focusout', blur)
    }
  }, [text])
  return (
    <span
      ref={box}
      className={`fade-text block min-w-0 overflow-hidden whitespace-nowrap [text-overflow:clip] [--fade-l:0px] [--fade-r:0px] [mask-image:linear-gradient(to_right,_transparent_0,_#000_var(--fade-l),_#000_calc(100%_-_var(--fade-r)),_transparent_100%)] [transition:--fade-l_0.14s_ease-out,_--fade-r_0.14s_ease-out] ${className}`}
      title={tooltip ? text : undefined}
    >
      <span ref={line} className="inline-block">
        {text}
      </span>
    </span>
  )
}
