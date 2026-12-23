import { MOTION, MOTION_SPRING_CSS } from '@ramu/shared/tokens'
import { reducedMotion } from '../workspace/panelMotion'

/**
 * Ramu's script-started motion: one spring, played by the Web Animations API on `transform` and `opacity` only, so the
 * compositor draws it even while a thread switch or a streaming reply holds the main thread. What CSS can do on its own
 * (hover, menus, dialogs) stays in CSS with the same curve (`--spring`).
 *
 * Every move starts from where the element is on screen, so turning one around midway never jumps.
 */
const running = new WeakMap<Element, Animation>()

/** `x` can be a CSS length, so a move may depend on a size nobody has to measure. */
export type Offset = { x?: number | string; y?: number; scaleY?: number; opacity?: number }

const spring = (duration: number = MOTION.springMs): KeyframeAnimationOptions => ({
  duration,
  easing: MOTION_SPRING_CSS,
})

/** Whether nothing may move now: Reduce Motion, the system's or Ramu's, or a window nobody sees. */
export const motionOff = () => reducedMotion() || document.hidden

/** Whether a key press caused what happens now; such changes show at once (lib/keyboardIntent.ts). */
export const byKeyboard = () => document.documentElement.hasAttribute('data-keyboard-action')

/** How far a running move still has the element from its place. */
export function offsetNow(element: Element): { x: number; y: number } {
  if (!running.has(element)) return { x: 0, y: 0 }
  const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform)
  return { x: matrix.m41, y: matrix.m42 }
}

/** Puts an element in its place at once, ending its move. */
export function settle(element: Element) {
  running.get(element)?.cancel()
  running.delete(element)
}

const frameOf = ({ x = 0, y = 0, scaleY = 1, opacity }: Offset): Keyframe => ({
  transform: `translate(${typeof x === 'number' ? `${x}px` : x}, ${y}px)${scaleY === 1 ? '' : ` scaleY(${scaleY})`}`,
  ...(opacity === undefined ? {} : { opacity }),
})

function play(element: Element, frames: Keyframe[], options: KeyframeAnimationOptions): Animation {
  settle(element)
  const animation = element.animate(frames, options)
  running.set(element, animation)
  animation.addEventListener('finish', () => {
    if (running.get(element) === animation && options.fill !== 'forwards') running.delete(element)
  })
  return animation
}

/** Moves an element from an offset into its place, then runs `done` unless another move took over. */
export function springFrom(element: Element, from: Offset, done?: () => void) {
  if (motionOff()) {
    settle(element)
    return done?.()
  }
  // No opacity to end on: it fades to the element's own, which a dimmed row keeps.
  const animation = play(element, [frameOf(from), frameOf({})], spring())
  if (done)
    animation.addEventListener('finish', () => {
      if (!running.has(element)) done()
    })
}

/** Moves an element out to an offset, then runs `done`. The element holds there until `done` has hidden it. */
export function springOut(element: Element, to: Offset, done: () => void) {
  if (motionOff()) {
    settle(element)
    return done()
  }
  const from = offsetNow(element)
  const animation = play(element, [frameOf(from), frameOf(to)], { ...spring(MOTION.springOutMs), fill: 'forwards' })
  animation.addEventListener('finish', () => {
    if (running.get(element) !== animation) return
    done()
    settle(element)
  })
}
