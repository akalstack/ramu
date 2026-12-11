import { useLanguage } from '../../../i18n'
import { useLayoutEffect, useRef, useState } from 'react'
import { endFollow } from '../../../chat/endFollow'
import { layoutBatch, type LayoutRead } from '../../../lib/layoutBatch'

// Every scroll area in every open transcript measures in one pass, then writes in one pass.
const fades = layoutBatch()

/**
 * Fades the edges of a scroll area that still has content beyond them, instead of cutting it off.
 * It writes data attributes straight to the element, so scrolling never re-renders React; the CSS
 * mask (`.fade-scroll`) animates the fade in and out.
 *
 * With `stick`, an area read to its end stays there as content is added, so the newest line of a growing list shows
 * without scrolling; scrolling up, however little, leaves it where the person put it, and scrolling back to the end
 * follows again.
 *
 * The area is measured when it mounts and when it or its content changes size, before that frame paints, and on the
 * frame after a scroll; never on a render that changed neither, so a streaming transcript does not lay out each update.
 */
export function useScrollFade<T extends HTMLElement>(stick = false) {
  useLanguage()
  const ref = useRef<T>(null)
  // Kept across renders: whether the person was at the end before the content last grew.
  const [follow] = useState(endFollow)
  const attached = useRef<{ el: T; stick: boolean; detach: () => void } | null>(null)
  // Runs after every render but only compares: the element can mount later than the component (an opened body).
  useLayoutEffect(() => {
    const el = ref.current
    if (attached.current?.el === el && attached.current.stick === stick) return
    attached.current?.detach()
    attached.current = el ? { el, stick, detach: watchFade(el, follow, stick) } : null
  })
  useLayoutEffect(
    () => () => {
      attached.current?.detach()
      attached.current = null
    },
    [],
  )
  return ref
}

function watchFade(el: HTMLElement, follow: ReturnType<typeof endFollow>, stick: boolean): () => void {
  const read: LayoutRead = () => {
    // The fade is still easing from its last change: measure again once it settles.
    if (el.getAnimations().length) return () => fades.queue(read)
    const top = el.scrollTop
    const end = el.scrollHeight - el.clientHeight
    return () => {
      let at = top
      if (stick && top < end - 2) {
        follow.follow(el)
        if (follow.following) at = end
      }
      el.toggleAttribute('data-fade-top', at > 2)
      el.toggleAttribute('data-fade-bottom', at < end - 2)
    }
  }
  const resized = () => fades.queue(read, true)
  const scrolled = () => {
    follow.scrolled(el)
    fades.queue(read)
  }
  const wheeled = (event: WheelEvent) => follow.wheel(el, event.deltaY)
  fades.queue(read, true)
  el.addEventListener('scroll', scrolled, { passive: true })
  el.addEventListener('wheel', wheeled, { passive: true })
  const sizes = new ResizeObserver(resized)
  sizes.observe(el)
  for (const child of el.children) sizes.observe(child)
  // Lines added later are watched too: a capped area keeps its own size while its content grows.
  const lines = new MutationObserver((changes) => {
    for (const change of changes) for (const node of change.addedNodes) if (node instanceof Element) sizes.observe(node)
    resized()
  })
  lines.observe(el, { childList: true })
  return () => {
    el.removeEventListener('scroll', scrolled)
    el.removeEventListener('wheel', wheeled)
    sizes.disconnect()
    lines.disconnect()
    fades.cancel(read)
  }
}
