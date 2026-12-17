import { PULSE } from '@ramu/shared/tokens'
import { MOTION } from '@ramu/shared/tokens'

/**
 * The phone's gesture physics, shared by every drag that lets go: where a flick was heading, how an edge resists, and
 * the springs a release settles on. Pure worklets, so they run on the UI thread and can be tested without a device.
 */

/** Where a finger moving at `velocity` (points per second) would come to rest, as UIScrollView decelerates. */
export function project(velocity: number, decelerationRate = 0.998): number {
  'worklet'
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate)
}

/** How far an element follows a finger `overshoot` past its edge: less the further it goes, never a dead stop. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  'worklet'
  if (dimension <= 0) return 0
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot))
}

/** Whether a drag toward dismissal commits: where the flick was heading counts, so a quick short swipe is enough. */
export function flickPasses(offset: number, velocity: number, threshold: number): boolean {
  'worklet'
  return offset + project(velocity) > threshold
}

/** Settles with no overshoot: snapping open or closed by a button, or anything that must stop at a hard edge. */
export const SETTLE_SPRING = { duration: MOTION.sheetMs, dampingRatio: 1, overshootClamping: true } as const
/** After a drag: carries the finger's speed and gives it a slight give at the end, as a thrown thing has. */
export const RELEASE_SPRING = { duration: MOTION.sheetMs, dampingRatio: 0.8 } as const

/** Leaving is a little quicker than arriving: the person has already moved on. */
export const EXIT_MS = Math.round(MOTION.enterMs * 0.8)

/** A duration that drops to nothing under Reduce Motion. */
export function motionMs(ms: number, reduced: boolean): number {
  'worklet'
  return reduced ? 0 : ms
}

/**
 * Where a looping pulse of `periodMs` stands at `nowMs`, 0 to 1, read off the clock as the desktop's `WorkingText` does:
 * a pulse that stops (its last label left) and starts again (the next tool's label) carries on where the clock is,
 * rather than restarting from dark at every new label.
 */
export function pulsePhase(nowMs: number, periodMs: number): number {
  'worklet'
  if (periodMs <= 0) return 0
  return (((nowMs % periodMs) + periodMs) % periodMs) / periodMs
}

/** A pulse's brightness at `phase`: 0 at the start, 1 halfway, eased in and out like the desktop's `ease-in-out`. */
export function pulseLevel(phase: number): number {
  'worklet'
  return 0.5 - 0.5 * Math.cos(2 * Math.PI * phase)
}

/** The shared pulse's opacity at `phase` of its cycle: full at the loop point, `minOpacity` halfway. */
export function pulseOpacity(phase: number): number {
  'worklet'
  return 1 - (1 - PULSE.minOpacity) * pulseLevel(phase)
}
