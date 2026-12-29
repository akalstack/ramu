type Seen = { enter: () => () => void; leave?: () => void }

const seen = new Map<Element, Seen>()
let observer: IntersectionObserver | undefined

/** Runs `enter` while `element` is in sight and what it returns once it is not, with one observer for every caller. */
export function whileInSight(element: Element | null, enter: () => () => void): (() => void) | undefined {
  if (!element || typeof IntersectionObserver === 'undefined') return
  observer ??= new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const each = seen.get(target)
      if (!each || isIntersecting === !!each.leave) continue
      if (isIntersecting) each.leave = each.enter()
      else {
        each.leave?.()
        each.leave = undefined
      }
    }
  })
  seen.set(element, { enter })
  observer.observe(element)
  return () => {
    observer?.unobserve(element)
    seen.get(element)?.leave?.()
    seen.delete(element)
  }
}
