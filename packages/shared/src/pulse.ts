import { PULSE } from './tokens'

/**
 * Where the shared pulse stands at `nowMs` on the wall clock, 0 to 1. Every pulse of both apps reads its phase here, so
 * a mark that appears later, comes back after scrolling or sits in another window moves with the ones already there.
 */
export function pulsePhase(nowMs: number): number {
  return (((nowMs % PULSE.periodMs) + PULSE.periodMs) % PULSE.periodMs) / PULSE.periodMs
}
