// A background command's output as an app reads it, again and again while the command runs.
import type { CommandOutput } from '../api'

/** How often a running command's output is read while it is on screen. */
export const COMMAND_POLL_MS = 2_000

export interface CommandRead {
  /** Null until something was read. A later failure keeps what was read before it. */
  output: string | null
  truncated: boolean
  /** `missing`: the host has none to give. `unsupported`: the host runs an older Ramu. */
  problem: 'missing' | 'unsupported' | 'failed' | null
}

export const NO_COMMAND_READ: CommandRead = { output: null, truncated: false, problem: null }

/** The state after the host answered; the same object when nothing changed, so nothing is drawn again. */
export function commandAnswered(before: CommandRead, answer: CommandOutput | null): CommandRead {
  const next: CommandRead = answer ? { ...answer, problem: null } : { ...before, problem: 'missing' }
  return next.output === before.output && next.truncated === before.truncated && next.problem === before.problem
    ? before
    : next
}

export function commandReadFailed(before: CommandRead, error: unknown): CommandRead {
  const problem = /unknown method/i.test(error instanceof Error ? error.message : String(error))
    ? 'unsupported'
    : 'failed'
  return before.problem === problem ? before : { ...before, problem }
}

/** Why there is no output, or no newer output, to show; null when there is nothing to say. */
export function commandReadNotice(read: CommandRead, running: boolean, online: boolean): string | null {
  if (!online) return 'Reconnect to see the latest output.'
  if (read.problem === 'unsupported') return 'Update Ramu on this host to see this command’s output.'
  if (read.problem === 'failed') return 'The output could not be loaded.'
  if (read.problem === 'missing')
    return running ? 'No output to show yet.' : 'This command’s output is not on the host any more.'
  if (read.output === null) return 'Loading output…'
  if (read.truncated) return 'Showing the latest output. Earlier output is left out.'
  return null
}
