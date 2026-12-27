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

/** What a row's swipe has to work with, in points. A side with no actions has no width. */
export interface SwipeRoom {
  /** The actions a left swipe opens. */
  trailing: number
  /** The action a right swipe opens. */
  leading: number
  row: number
  /** Whether a long left swipe runs its first action. A long right swipe always runs its one. */
  full: boolean
}

export type SwipeEnd = 'closed' | 'trailing' | 'leading' | 'run-trailing' | 'run-leading'

/** Speed, in points per second, at which a flick past the buttons runs the action. */
const FLICK = 1200

/** How far the finger must pull before letting go runs the action: past the buttons, and about halfway across the row. */
const runsAt = (width: number, row: number) => {
  'worklet'
  return Math.max(width + 48, row * 0.5)
}

/** The side a drag may open: a row already open only closes, so closing it hard never runs what is on the other side. */
const sides = (start: number, room: SwipeRoom) => {
  'worklet'
  return { trailing: start > 0 ? 0 : room.trailing, leading: start < 0 ? 0 : room.leading }
}

/** Whether letting go here runs the action. */
export function swipeArmed(start: number, moved: number, room: SwipeRoom): boolean {
  'worklet'
  const at = start + moved
  const { trailing, leading } = sides(start, room)
  if (at < 0) return room.full && trailing > 0 && -at > runsAt(trailing, room.row)
  return leading > 0 && at > runsAt(leading, room.row)
}

/** Where the row stands under the finger. Past an end it resists more the further it goes, instead of stopping dead. */
export function swipeOffset(start: number, moved: number, room: SwipeRoom): number {
  'worklet'
  const at = start + moved
  const span = room.row || 400
  const { trailing, leading } = sides(start, room)
  if (at < 0) {
    if (at >= -trailing) return at
    return room.full && trailing > 0 ? Math.max(at, -span) : -trailing + rubberband(at + trailing, span)
  }
  if (at <= leading) return at
  return leading > 0 ? Math.min(at, span) : rubberband(at, span)
}

/** What letting go does: where the flick was heading decides, so a quick short swipe opens and a slow drag back closes. */
export function swipeEnd(start: number, moved: number, velocity: number, room: SwipeRoom): SwipeEnd {
  'worklet'
  const at = start + moved
  const { trailing, leading } = sides(start, room)
  if (swipeArmed(start, moved, room)) return at < 0 ? 'run-trailing' : 'run-leading'
  if (room.full && trailing > 0 && at < -trailing && velocity < -FLICK) return 'run-trailing'
  if (leading > 0 && at > leading && velocity > FLICK) return 'run-leading'
  const heading = at + project(velocity)
  if (at <= 0 && trailing > 0 && heading < -trailing / 2) return 'trailing'
  if (at >= 0 && leading > 0 && heading > leading / 2) return 'leading'
  return 'closed'
}
