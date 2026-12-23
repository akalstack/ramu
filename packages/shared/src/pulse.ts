import { PULSE } from './tokens'

/**
 * Where a pulse of `periodMs` stands at `nowMs` on the wall clock, 0 to 1. Every pulse of both apps reads its phase
 * here, so one that appears later, comes back after scrolling or sits in another window moves with those already there.
 */
export function pulsePhase(nowMs: number, periodMs: number = PULSE.periodMs): number {
  return (((nowMs % periodMs) + periodMs) % periodMs) / periodMs
}
