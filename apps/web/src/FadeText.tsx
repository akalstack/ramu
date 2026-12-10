import { reducedMotion } from './workspace/panelMotion'
import { useLayoutEffect, useRef } from 'react'

const ROW = '.project-row, .task-row'
/** Every title moves at this one speed, in pixels a second, however much of it is hidden. */
const SPEED = 60

/** How long revealing `overflow` hidden pixels takes, so a short and a long title slide at the same pace. */
export const slideDuration = (overflow: number) => (Math.max(0, overflow) / SPEED) * 1000

/**
 * One line of text that fades only at an edge that has more text beyond it, like every other scroll fade (`.fade-text` in styles.css).
 * While the row it sits in is hovered or focused, the text slides to reveal the rest, then back when the pointer leaves.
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
    let slide: Animation | null = null,
      shown = 0
    const fades = () => {
      el.toggleAttribute('data-fade-left', shown > 1)
      el.toggleAttribute('data-fade-right', shown + el.clientWidth < el.scrollWidth - 1)
    }
    const stop = () => {
      slide?.cancel()
      slide = null
    }
    const enter = () => {
      const overflow = el.scrollWidth - el.clientWidth
      if (overflow <= 1) return
      stop()
      shown = overflow
      if (reducedMotion()) {
        inner.style.transform = `translateX(${-overflow}px)`
        fades()
        return
      }
      // A transform runs on the compositor at an even pace, where stepping scrollLeft moved in whole pixels and stalled
      // whenever the app was busy, so the same title looked fast one time and slow the next.
      slide = inner.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-overflow}px)` }], {
        duration: slideDuration(overflow),
        delay: 350,
        easing: 'linear',
        fill: 'forwards',
      })
      el.setAttribute('data-fade-left', '')
      slide.onfinish = fades
    }
    // Going back is immediate: only the slide forward is animated.
    const leave = () => {
      stop()
      shown = 0
      inner.style.transform = ''
      fades()
    }
    // The first measurement lands with no transition: rows remount when another host comes on screen, and a name that
    // is already truncated must show its fade at once, not fade it in again.
    el.style.transition = 'none'
    fades()
    void el.offsetWidth
    el.style.transition = ''
    const observer = new ResizeObserver(fades)
    observer.observe(el)
    row?.addEventListener('mouseenter', enter)
    row?.addEventListener('mouseleave', leave)
    row?.addEventListener('focusin', enter)
    row?.addEventListener('focusout', leave)
    return () => {
      stop()
      observer.disconnect()
      row?.removeEventListener('mouseenter', enter)
      row?.removeEventListener('mouseleave', leave)
      row?.removeEventListener('focusin', enter)
      row?.removeEventListener('focusout', leave)
    }
  }, [text])
  return (
    <span
      ref={box}
      className={`fade-text block min-w-0 overflow-hidden whitespace-nowrap [text-overflow:clip] [--fade-l:0px] [--fade-r:0px] [mask-image:linear-gradient(to_right,_transparent_0,_#000_var(--fade-l),_#000_calc(100%_-_var(--fade-r)),_transparent_100%)] [transition:--fade-l_0.14s_ease-out,_--fade-r_0.14s_ease-out] ${className}`}
      title={tooltip ? text : undefined}
    >
      <span ref={line} className="inline-block will-change-transform">
        {text}
      </span>
    </span>
  )
}
