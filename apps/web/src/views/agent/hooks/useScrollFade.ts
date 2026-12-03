import { useLanguage } from '../../../i18n'
import { useLayoutEffect, useRef } from 'react'

/**
 * Fades the edges of a scroll area that still has content beyond them, instead of cutting it off.
 * It writes data attributes straight to the element, so scrolling never re-renders React; the CSS
 * mask (`.fade-scroll`) animates the fade in and out.
 *
 * With `stick`, an area read to its end stays there as content is added, so the newest line of a growing list shows
 * without scrolling; scrolling up leaves it where the person put it, and scrolling back to the end follows again.
 */
export function useScrollFade<T extends HTMLElement>(stick = false) {
  useLanguage()
  const ref = useRef<T>(null)
  // Kept across renders: whether the person was at the end before the content last grew.
  const atEnd = useRef(true)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let frame = 0
    const update = () => {
      frame = 0
      if (el.getAnimations().length) {
        schedule()
        return
      }
      if (stick && atEnd.current && el.scrollTop + el.clientHeight < el.scrollHeight - 2) el.scrollTop = el.scrollHeight
      el.toggleAttribute('data-fade-top', el.scrollTop > 2)
      el.toggleAttribute('data-fade-bottom', el.scrollTop + el.clientHeight < el.scrollHeight - 2)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    const scrolled = () => {
      atEnd.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8
      schedule()
    }
    update()
    el.addEventListener('scroll', scrolled, { passive: true })
    const observer = new ResizeObserver(schedule)
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    return () => {
      el.removeEventListener('scroll', scrolled)
      observer.disconnect()
      if (frame) cancelAnimationFrame(frame)
    }
  })
  return ref
}
