import type { StatusKind } from './tokens'
import type { RoutineRun } from './types'

/**
 * A run's state as one of the five status glyphs: a run under way is running, one waiting on the person needs them, a
 * broken one failed, a finished one is done, and one that never ran or was called off is idle.
 */
export function runGlyph(status: RoutineRun['status']): StatusKind {
  switch (status) {
    case 'running':
    case 'queued':
      return 'running'
    case 'needs-input':
      return 'needs-you'
    case 'failed':
    case 'interrupted':
      return 'failed'
    case 'completed':
      return 'done'
    default:
      return 'idle'
  }
}

export type RunTone = 'ok' | 'warn' | 'bad' | 'accent' | 'muted'

/**
 * The colour a routine run's state reads in, on the scale thread marks use on every device: accent while it is under
 * way, amber when it waits on the person or never ran, red when it broke, green once it finished, quiet when called off.
 */
export function runTone(status: RoutineRun['status']): RunTone {
  switch (status) {
    case 'completed':
      return 'ok'
    case 'failed':
    case 'interrupted':
      return 'bad'
    case 'needs-input':
    case 'missed':
      return 'warn'
    case 'running':
    case 'queued':
      return 'accent'
    default:
      return 'muted'
  }
}
