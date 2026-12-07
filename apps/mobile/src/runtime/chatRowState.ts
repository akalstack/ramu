// What one row of the Chat list says: its status glyph, a coloured state word and the reason after it. No React Native
// in here, so it is unit tested.
import type { ThreadStatus } from '@ramu/shared/chat/threadStatus'
import type { StatusKind } from '@ramu/shared/tokens'
import type { ThreadInputRequest } from '@ramu/shared/types'
import type { AgentStep } from '@ramu/shared/chat/agentActivity'

export interface ChatRowState {
  glyph: StatusKind
  /** The state word, an English copy key, drawn in `tone` before the reason; absent when the row only has its reply. */
  word?: string
  values?: ThreadStatus['values']
  tone?: 'run' | 'need' | 'bad'
  /** The rest of the line, already in the host's words: what it asks, what it runs, or its latest reply. */
  reason: string
}

/**
 * A chat's row from its status (`chatRowStatus`) and its glyph, the first request waiting on the person and what its agent is doing:
 * Asks with the question, Approval with what it asks to do, Running with the command or file it is on, Failed, else
 * its latest reply in plain grey. A thread's arguments never reach a list, so an approval shows the request's own
 * title rather than its command; the sheet shows the command.
 */
export function chatRowState(input: {
  status: ThreadStatus | null
  /** The status's glyph (`statusKind`), worked out by the caller. */
  glyph: StatusKind
  request?: Pick<ThreadInputRequest, 'kind' | 'title'>
  step?: AgentStep | null
  reply: string
}): ChatRowState {
  const { status, glyph, request, step, reply } = input
  if (!status) return { glyph: 'idle', reason: reply }
  if (status.kind === 'approval')
    return { glyph, word: 'Approval', tone: 'need', reason: request?.kind === 'approval' ? request.title : reply }
  if (status.kind === 'input' || status.kind === 'blocked')
    return { glyph, word: 'Asks', tone: 'need', reason: request?.title ?? reply }
  if (status.kind === 'failed') return { glyph, word: 'Failed', tone: 'bad', reason: reply }
  if (glyph === 'running')
    return step?.detail
      ? { glyph, word: 'Running', tone: 'run', reason: step.detail }
      : { glyph, word: status.short, ...(status.values ? { values: status.values } : {}), tone: 'run', reason: '' }
  // Waits its turn, a limit, a paused goal: the status says it all, in the tone of what it asks of the person.
  return {
    glyph,
    word: status.short,
    ...(status.values ? { values: status.values } : {}),
    ...(glyph === 'needs-you' ? { tone: 'need' as const } : {}),
    reason: '',
  }
}
