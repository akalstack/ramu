import type { AgentEvent, Attachment } from '@ramu/shared/types'
import type { Db } from '../db'
import { isLimitReply } from '../providers/usageLimit'

/** The events that say an agent did something: replied, called a tool, asked, or changed files. */
export const WORK_KINDS = [
  'text',
  'content',
  'plan',
  'tool-use',
  'turn-diff',
  'permission-request',
  'question',
  'secret-request',
] as const satisfies readonly AgentEvent['kind'][]

/** A message a thread was given that no agent has worked on yet. */
export interface UnsentBrief {
  text: string
  attachments: Attachment[]
}

/**
 * What a thread was asked when its agent did nothing with it, or null once it replied, called a tool or changed
 * something. Some runtimes give their limit notice as the reply, which is no work.
 */
export function unsentBrief(events: AgentEvent[]): UnsentBrief | null {
  const kinds: readonly string[] = WORK_KINDS
  const worked = events.some(
    (event) => kinds.includes(event.kind) && !(event.kind === 'text' && !event.agentId && isLimitReply(event.text)),
  )
  if (worked) return null
  const asked = events.filter((event) => event.kind === 'user')
  if (!asked.length) return null
  return {
    text: asked.map((event) => event.text).join('\n\n'),
    attachments: asked.flatMap((event) => event.attachments ?? []),
  }
}

/** Whether a usage limit stopped the thread: it waits on one, or one moved it. */
export const stoppedByLimit = (events: AgentEvent[]): boolean =>
  events.some(
    (event) =>
      (event.kind === 'provider-wait' && event.cause !== 'network') || (event.kind === 'settings' && event.limitMove),
  )

/** Whether another thread's agent started this one, so the person's rules for started threads apply to it. */
export const startedByAgent = (db: Db, taskId: string): boolean =>
  !!db.prepare('SELECT 1 FROM thread_links WHERE target_task_id = ? LIMIT 1').get(taskId)
