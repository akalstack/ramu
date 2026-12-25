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
/** How often a pulse changes. Slow enough fades look the same at this rate as at a display's own 60 or 120. */
const CHANGES_PER_SECOND = 30

/** `ease-in-out`, cubic-bezier(0.42, 0, 0.58, 1), at `x`. */
function easeInOut(x: number): number {
  let low = 0
  let high = 1
  for (let i = 0; i < 30; i++) {
    const t = (low + high) / 2
    if (3 * 0.42 * t * (1 - t) ** 2 + 3 * 0.58 * t * t * (1 - t) + t ** 3 < x) low = t
    else high = t
  }
  return 3 * low * low * (1 - low) + low ** 3
}

/**
 * `ease-in-out` for one half of a pulse, held between changes. A smooth curve gives every frame a new opacity, so one
 * running mark made a 120 Hz display redraw the window 120 times a second for as long as an agent worked.
 */
export function pulseCurve(periodMs: number): string {
  const count = Math.round((periodMs / 2000) * CHANGES_PER_SECOND)
  const at = (step: number) => `${+((step / count) * 100).toFixed(3)}%`
  const stairs = Array.from(
    { length: count },
    (_, step) => `${easeInOut((step + 0.5) / count).toFixed(4)} ${at(step)} ${at(step + 1)}`,
  )
  return `linear(${stairs.join(', ')})`
}

/**
 * Keeps every pulse in the window on the wall clock's phase. CSS starts an animation when its element appears, which
 * gives each mark its own phase; this moves the start of each one, once, to a pass of the shared clock. The animation
 * stays the compositor's, a re-render leaves it alone, and Reduce Motion, which starts none, has nothing to move.
 */
export function installPulseClock(
  doc: Pick<Document, 'addEventListener' | 'getAnimations' | 'visibilityState'> = document,
  win: Pick<Window, 'addEventListener'> = window,
  root: Pick<CSSStyleDeclaration, 'setProperty'> = document.documentElement.style,
): void {
  root.setProperty('--pulse-ease', pulseCurve(PULSE.periodMs))
  root.setProperty('--working-ease', pulseCurve(WORKING_PULSE.periodMs))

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
