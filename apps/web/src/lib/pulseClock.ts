import { PULSE, WORKING_PULSE } from '@ramu/shared/tokens'
import { pulsePhase } from '@ramu/shared/pulse'

/** The keyframes held on the wall clock (styles.css), each with its cycle. */
const PULSES = new Map<string, number>([
  ['pulse', PULSE.periodMs],
  ['working-fade', WORKING_PULSE.periodMs],
  ['working-glow', WORKING_PULSE.periodMs],
])
/** The startup mark's dot breathes from full as its waking ends; it is alone on screen, so it keeps its own start. */
const OWN_START = '.startup-waiting'
/** How far the wall clock may move against the window's own before the pulses are set again: sleep, a corrected clock. */
const DRIFT_MS = 20

/**
 * Keeps every pulse in the window on the wall clock's phase. CSS starts an animation when its element appears, which
 * gives each mark its own phase; this moves the start of each one, once, to a pass of the shared clock. The animation
 * stays the compositor's, a re-render leaves it alone, and Reduce Motion, which starts none, has nothing to move.
 */
export function installPulseClock(
  doc: Pick<Document, 'addEventListener' | 'getAnimations' | 'visibilityState'> = document,
  win: Pick<Window, 'addEventListener'> = window,
): void {
  // Wall time at the zero of the timeline animations run on. Held until it drifts, so all of them share one exact value.
  let origin = NaN

  const align = (animation: Animation) => {
    const periodMs = PULSES.get((animation as CSSAnimation).animationName)
    if (!periodMs || animation.playState !== 'running') return
    const effect = animation.effect as KeyframeEffect | null
    if (effect?.target?.matches(OWN_START)) return
    // A negative delay is an element's own first guess at the phase; a positive one is a stagger, and stays.
    const guess = Math.min(0, Number(effect?.getTiming().delay ?? 0))
    animation.startTime = -pulsePhase(origin, periodMs) * periodMs - guess
  }
  /** Reads the clock again, and sets every pulse again when it has drifted. */
  const checkClock = () => {
    const now = Date.now() - performance.now()
    if (Math.abs(now - origin) <= DRIFT_MS) return
    origin = now
    doc.getAnimations().forEach(align)
  }

  doc.addEventListener(
    'animationstart',
    (event) => {
      const { animationName, target } = event as AnimationEvent
      if (!PULSES.has(animationName)) return
      checkClock()
      // Loading dots start one after another; the first brings all three, so none waits still and then jumps in.
      const mark = (target as Element).closest('.loading-dots') ?? (target as Element)
      mark.getAnimations({ subtree: true }).forEach(align)
    },
    true,
  )
  // The window's clock stops while the computer sleeps, and each window has its own.
  win.addEventListener('focus', checkClock)
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') checkClock()
  })
}
