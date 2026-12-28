import { clearView } from './clearView'
import { glideStep } from '../views/agent/lib/disclosureReveal'
import { reducedMotion } from '../workspace/panelMotion'

/** Frames the place has to stay put before it counts as shown: rows are measured over a few frames. */
const STEADY_FRAMES = 20
/** The longest the view keeps correcting itself, and the longest it waits for the place to be drawn. */
const LONGEST_MS = 4000
const UNDRAWN_MS = 2500

/** What a person does that takes the view back. */
const TAKES = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const

/** Puts what is wider or taller than its own scroller, such as a line of code or a list of calls, in that scroller's view. */
function scrollInside(range: Range, viewport: HTMLElement) {
  for (let node = range.startContainer.parentElement; node && node !== viewport; node = node.parentElement) {
    const down = node.scrollHeight > node.clientHeight + 1
    const across = node.scrollWidth > node.clientWidth + 1
    if (!down && !across) continue
    const { overflowX, overflowY } = getComputedStyle(node)
    const box = node.getBoundingClientRect()
    const place = range.getBoundingClientRect()
    if (down && /auto|scroll/.test(overflowY) && (place.top < box.top || place.bottom > box.bottom))
      node.scrollTop += (place.top + place.bottom - box.top - box.bottom) / 2
    if (across && /auto|scroll/.test(overflowX) && (place.left < box.left || place.right > box.right))
      node.scrollLeft += (place.left + place.right - box.left - box.right) / 2
  }
}

/**
 * Brings a place in `viewport` to the middle of the part nothing covers, and keeps it there until the page around it
 * is steady: rows far away have guessed heights until they are drawn, and folds open a frame or more late, so where a
 * place is can only be known by looking again. `find` says where it is now; null while it is not drawn. The person
 * scrolling, pressing or typing in the conversation ends it. Returns what ends it early.
 */
export function showRange({
  viewport,
  covered,
  find,
  onLost,
  onEnd,
}: {
  viewport: HTMLElement
  /** The bottom of what floats over the view's top, such as the find bar. */
  covered?: () => number | undefined
  find: () => Range | null
  /** It was never drawn. */
  onLost?: () => void
  onEnd?: (taken: boolean) => void
}): () => void {
  const started = performance.now()
  const reduced = reducedMotion()
  let last = started
  let frame = 0
  let steady = 0
  let seen = false
  const stop = () => {
    cancelAnimationFrame(frame)
    for (const kind of TAKES) viewport.removeEventListener(kind, taken, true)
  }
  const taken = () => {
    stop()
    onEnd?.(true)
  }
  const step = () => {
    const now = performance.now()
    const range = find()
    const box = range?.getBoundingClientRect()
    if (!range || !box || (!box.height && !box.width)) {
      if (!seen && now - started > UNDRAWN_MS) {
        stop()
        onLost?.()
        return
      }
      steady = 0
    } else {
      seen = true
      scrollInside(range, viewport)
      const place = range.getBoundingClientRect()
      const view = clearView(viewport)
      const top = Math.max(view.top, covered?.() ?? view.top)
      const room = view.bottom - top
      // One taller than the room starts at its top.
      const left = place.height > room ? place.top - top : (place.top + place.bottom - top - view.bottom) / 2
      const from = viewport.scrollTop
      // Far away it jumps: a glide over rows not drawn yet lands on heights that were guessed.
      if (Math.abs(left) >= 1)
        viewport.scrollTop = from + (Math.abs(left) > room ? left : glideStep(left, now - last, reduced))
      // At either end of the conversation it can come no nearer.
      steady = viewport.scrollTop === from ? steady + 1 : 0
    }
    last = now
    if (steady >= STEADY_FRAMES || now - started > LONGEST_MS) {
      stop()
      if (seen) onEnd?.(false)
      else onLost?.()
      return
    }
    frame = requestAnimationFrame(step)
  }
  for (const kind of TAKES) viewport.addEventListener(kind, taken, { capture: true, passive: true })
  frame = requestAnimationFrame(step)
  return stop
}
