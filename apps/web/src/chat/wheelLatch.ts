/** Wheel events closer together than this belong to one gesture, momentum included. */
const GESTURE_GAP_MS = 200
/** How many events in a row must slow down before a faster one counts as a new swipe rather than a wobble. */
const SLOWING_RUN = 3

/**
 * Where a wheel gesture goes, decided when it starts, as browsers do for an ordinary scroll box: a gesture that starts
 * where the box can still scroll stays in the box for its whole length, even after it reaches the end; a new gesture
 * that starts at the end moves what is behind the box.
 *
 * A trackpad's momentum keeps sending events with no pause, so a second swipe made while the first one coasts would
 * otherwise never start a new gesture and stay stuck at the end of the box. Momentum only ever slows down: a delta that
 * grows sharply after a run of slowing ones is a new swipe.
 */
export function wheelLatch() {
  let last = -Infinity
  let lastSize = 0
  let slowing = 0
  let inside = false
  return (event: { deltaY: number; timeStamp: number }, canScroll: (deltaY: number) => boolean): boolean => {
    const size = Math.abs(event.deltaY)
    const paused = event.timeStamp - last > GESTURE_GAP_MS
    const swiped = slowing >= SLOWING_RUN && size >= lastSize * 1.5 + 1
    if (paused || swiped) {
      inside = canScroll(event.deltaY)
      slowing = 0
    } else slowing = size <= lastSize ? slowing + 1 : 0
    last = event.timeStamp
    lastSize = size
    return inside
  }
}

export const elementCanScrollY = (
  el: Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight'>,
  deltaY: number,
) => {
  if (el.scrollHeight <= el.clientHeight + 1) return false
  return deltaY < 0 ? el.scrollTop > 0 : deltaY > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : false
}

const scrollableY = (el: HTMLElement) => {
  if (el.scrollHeight <= el.clientHeight + 1) return false
  const overflow = getComputedStyle(el).overflowY
  return overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay'
}

/**
 * Keeps a wheel gesture inside any nested scrollable box (tool output, code, thinking, tool group) until that gesture
 * ends, while letting gestures over unscrolling boxes or new gestures at a scroll end pass straight through.
 */
export function attachNestedWheelLatch(viewport: HTMLElement): () => void {
  const latches = new WeakMap<HTMLElement, ReturnType<typeof wheelLatch>>()
  const latchFor = (el: HTMLElement) => {
    let latch = latches.get(el)
    if (!latch) {
      latch = wheelLatch()
      latches.set(el, latch)
    }
    return latch
  }
  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey || event.deltaY === 0 || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return
    const start = event.target instanceof Element ? event.target : (event.target as Node | null)?.parentElement
    if (!start || start.closest('.monaco-editor')) return
    for (let el: HTMLElement | null = start as HTMLElement; el && el !== viewport; el = el.parentElement) {
      if (!scrollableY(el)) continue
      const can = (deltaY: number) => elementCanScrollY(el!, deltaY)
      if (!latchFor(el)(event, can)) continue
      if (!can(event.deltaY)) event.preventDefault()
      return
    }
  }
  viewport.addEventListener('wheel', onWheel, { passive: false })
  return () => viewport.removeEventListener('wheel', onWheel)
}
