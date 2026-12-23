import { MOTION, MOTION_EASING_CSS } from '@ramu/shared/tokens'
import { reducedMotion } from '../workspace/panelMotion'
import { byKeyboard } from './spring'

/**
 * How every dialog opens and closes (components/dialog.tsx). The Web Animations API plays `opacity`, `scale` and
 * `transform` only, so the compositor keeps drawing while a page such as Settings loads its content.
 *
 * A dialog is gone as soon as it closes: focus is back, the app beneath takes clicks, and its content can no longer
 * change. What fades is a shell holding the same elements, so closing works however a dialog is taken away, also when
 * its parent simply stops drawing it.
 */
interface Pose {
  opacity: string
  scale: string
  transform: string
}
const OPEN: Pose = { opacity: '1', scale: '1', transform: 'none' }
/** Reduce Motion keeps a very short fade, so a window over the whole app does not blink in and out. */
const REDUCED_MS = 80

interface Leaving {
  key: string
  layer: HTMLElement
  shell: HTMLElement
  dim: HTMLElement | null
}
const leaving = new Set<Leaving>()

/** The pose a dialog comes from and goes to. A large one covers most of the window, so the same scale would move it further. */
function away(popup: Element): Pose {
  if (reducedMotion()) return { ...OPEN, opacity: '0' }
  return popup.hasAttribute('data-large')
    ? { opacity: '0', scale: '0.99', transform: 'translateY(6px)' }
    : { opacity: '0', scale: '0.98', transform: 'none' }
}

/** A list the keyboard opens many times a day (`quick`) comes and goes at once when a key asked for it. */
const still = (popup: Element) => document.hidden || (popup.hasAttribute('data-quick') && byKeyboard())

const poseOf = (element: Element): Pose => {
  const { opacity, scale, transform } = getComputedStyle(element)
  return { opacity: opacity || '1', scale: !scale || scale === 'none' ? '1' : scale, transform: transform || 'none' }
}

/** The dim beside a dialog. One opened from another dialog has none of its own. */
const dimOf = (popup: Element) =>
  popup.parentElement?.querySelector<HTMLElement>(
    ':scope > :is([data-slot="dialog-overlay"], [data-slot="alert-dialog-overlay"])',
  ) ?? null

/** What tells one dialog from another, so opening the one still fading takes over from it. */
const keyOf = (popup: Element) =>
  `${popup.className}\n${popup.querySelector('[data-slot="dialog-title"], [data-slot="alert-dialog-title"]')?.textContent ?? ''}`

const timing = (ms: number): KeyframeAnimationOptions => ({
  duration: reducedMotion() ? REDUCED_MS : ms,
  easing: MOTION_EASING_CSS,
})

function remove(entry: Leaving) {
  leaving.delete(entry)
  entry.layer.remove()
}

/** Opens a dialog that was just added to the page, from where it is on screen when it was still closing. */
export function openDialog(popup: HTMLElement) {
  const key = keyOf(popup)
  const before = [...leaving].find((entry) => entry.key === key)
  const from = before ? poseOf(before.shell) : away(popup)
  const dimmed = before?.dim ? getComputedStyle(before.dim).opacity : '0'
  if (before) remove(before)
  if (still(popup) || !popup.animate) return
  popup.animate([{ ...from }, { ...OPEN }], timing(MOTION.enterMs))
  dimOf(popup)?.animate([{ opacity: dimmed }, { opacity: 1 }], timing(MOTION.enterMs))
}

/** Closes a dialog that is about to be removed: called while its elements are still on the page. */
export function closeDialog(popup: HTMLElement) {
  // Moving elements without `moveBefore` would scroll every list back to its top and reload every frame.
  if (still(popup) || !popup.isConnected || !popup.moveBefore || !popup.animate) return
  const key = keyOf(popup)
  const from = poseOf(popup)
  const to = away(popup)
  const dim = dimOf(popup)
  const dimmed = dim && getComputedStyle(dim).opacity
  // The focus manager gives focus back only when it was in the dialog or nowhere.
  if (popup.contains(document.activeElement)) (document.activeElement as HTMLElement).blur()

  const layer = document.createElement('div')
  layer.inert = true
  layer.setAttribute('aria-hidden', 'true')
  layer.dataset.leavingDialog = ''
  const shell = popup.cloneNode(false) as HTMLElement
  for (const name of ['id', 'role', 'tabindex', 'aria-modal', 'aria-labelledby', 'aria-describedby'])
    shell.removeAttribute(name)
  shell.style.animation = 'none'
  const leavingDim = dim ? (dim.cloneNode(false) as HTMLElement) : null
  if (leavingDim) layer.append(leavingDim)
  layer.append(shell)
  document.body.append(layer)
  for (const child of [...popup.childNodes]) shell.moveBefore(child, null)

  const entry: Leaving = { key, layer, shell, dim: leavingDim }
  leaving.add(entry)
  const options: KeyframeAnimationOptions = { ...timing(MOTION.dialogOutMs), easing: 'ease-out', fill: 'forwards' }
  leavingDim?.animate([{ opacity: dimmed ?? '1' }, { opacity: 0 }], options)
  const animation = shell.animate([{ ...from }, { ...to }], options)
  // The timer covers a window hidden meanwhile, whose animations wait until it is seen again.
  const done = () => remove(entry)
  animation.addEventListener('finish', done)
  window.setTimeout(done, MOTION.dialogOutMs * 3)
}
