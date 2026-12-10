import { reducedMotion } from '../workspace/panelMotion'
const EASING = 'cubic-bezier(0.2, 0, 0, 1)'
/** Beyond this height, animating height re-lays-out the whole section every frame and stutters. */
const CHEAP_HEIGHT = 320
/** Closing gets out of the way a little quicker than opening. */
const OPEN_MS = 160
const CLOSE_MS = 120
const current = new WeakMap<HTMLElement, Animation>()

/**
 * Opens or closes a section. Small sections slide (height + fade). Tall ones only fade and lift, which the compositor
 * handles without re-laying-out the content each frame, so they stay smooth however much is inside.
 * Turning it around mid-way starts from where it is on screen, so a quick close-then-open never jumps.
 * `done` runs once the animation has finished (or at once when motion is reduced).
 */
export function slide(el: HTMLElement, open: boolean, done?: () => void): void {
  const running = el.getAnimations()
  const style = running.length ? getComputedStyle(el) : null
  const from = style && {
    height: style.height,
    opacity: Number(style.opacity),
    transform: style.transform === 'none' ? 'translateY(0)' : style.transform,
  }
  running.forEach((animation) => animation.cancel())
  current.delete(el)
  if (reducedMotion()) {
    done?.()
    return
  }
  const height = open ? el.scrollHeight : el.offsetHeight
  const cheap = height <= CHEAP_HEIGHT
  const hidden = { opacity: 0, transform: 'translateY(-6px)' },
    shown = { opacity: 1, transform: 'translateY(0)' }
  const start = from
    ? { opacity: from.opacity, transform: from.transform, ...(cheap ? { height: from.height } : {}) }
    : { ...(open ? hidden : shown), ...(cheap ? { height: open ? '0px' : `${height}px` } : {}) }
  const end = { ...(open ? shown : hidden), ...(cheap ? { height: open ? `${height}px` : '0px' } : {}) }
  if (cheap) el.style.overflow = 'hidden'
  el.style.contain = 'layout style'
  const animation = el.animate([start, end], { duration: open ? OPEN_MS : CLOSE_MS, easing: EASING })
  current.set(el, animation)
  const settle = () => {
    // A cancelled run reports after its replacement has started; only the latest one may clear the styles it shares.
    if (current.get(el) !== animation) return false
    current.delete(el)
    el.style.overflow = ''
    el.style.contain = ''
    return true
  }
  animation.onfinish = () => {
    if (settle()) done?.()
  }
  animation.oncancel = settle
}
