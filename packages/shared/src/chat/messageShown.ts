import type { AgentEvent } from '../types/agent'
import { messageSender } from './messageSender'
import { ramuMessageShown } from './ramuMessages'
import { hasSentContext, sentContext } from './sentContext'
import { visibleMessage } from './visibleMessage'

/**
 * Whether the transcript draws a message the thread received. One with nothing for the person to read (Continue sends
 * the agent only Ramu's own words) draws no row, no buttons and no gap, on either app. Files and what else it carried,
 * such as review comments, are something to see without a word typed.
 */
export function userMessageShown({
  text,
  from,
  attachments,
}: Pick<Extract<AgentEvent, { kind: 'user' }>, 'text' | 'from' | 'attachments'>): boolean {
  if (from?.kind === 'ramu') return ramuMessageShown(from)
  const sender = messageSender(from)
  if (sender.kind !== 'person') return true
  return !!(sender.text ?? visibleMessage(text)).trim() || !!attachments?.length || hasSentContext(sentContext(text))
}
