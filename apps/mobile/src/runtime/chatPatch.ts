import { applyThreadPatch, type ThreadPatch } from '@ramu/shared/chat/pendingChanges'
import type { ChatGoal } from '@ramu/shared/types'
import type { Chat, TranscriptItem } from './types'

type Request = Extract<TranscriptItem, { kind: 'permission' | 'question' | 'elicitation' | 'secret' }>

/**
 * What a tap in an open thread changes before its host answers. As with a thread's row (`ThreadPatch`), it stays over
 * what is read until the host has confirmed it, and a refusal takes it away again.
 */
export interface ChatPatch extends ThreadPatch {
  /** The person stopped the turn that began then; a later turn is not stopping. */
  stopping?: { turn: number | null | undefined }
  /** Ends the request `answered` names in the conversation, as its answer will. */
  resolve?: (item: Request) => Request
  /** What the goal the person saw is after Pause, Resume or Clear; the host's own newer one stands. */
  goalAfter?: { goal: ChatGoal; now: 'paused' | 'active' | 'cleared' }
  /** The waiting messages after one was removed, held, released or edited. */
  queueAfter?: (queue: Chat['queue']) => Chat['queue']
}

const asksPerson = (item: TranscriptItem): item is Request =>
  item.kind === 'permission' || item.kind === 'question' || item.kind === 'elicitation' || item.kind === 'secret'

export function applyChatPatch(chat: Chat, patch: ChatPatch): Chat {
  const { stopping, resolve, goalAfter, queueAfter, ...row } = patch
  const next = applyThreadPatch(chat, row)
  if (stopping && chat.status === 'running' && chat.turnStartedAt === stopping.turn) {
    next.stopping = true
    next.activityLabel = 'Stopping…'
    next.step = null
  }
  if (resolve) {
    // One the host has ended since says how it ended.
    const open = (item: TranscriptItem): item is Request =>
      asksPerson(item) && item.id === patch.answered && !item.outcome
    if (chat.items.some(open)) next.items = chat.items.map((item) => (open(item) ? resolve(item) : item))
  }
  if (goalAfter && chat.goal?.id === goalAfter.goal.id && chat.goal.updatedAt === goalAfter.goal.updatedAt) {
    const { pausedBy: _pausedBy, stall: _stall, ...goal } = chat.goal
    next.goal = goalAfter.now === 'cleared' ? null : { ...goal, status: goalAfter.now }
  }
  if (queueAfter) next.queue = queueAfter(chat.queue)
  return next
}

/** How a request reads once it was answered this way, in the words its host records. */
export const answeredWith =
  (outcome: string, answers?: Record<string, string>) =>
  (item: Request): Request => {
    if (item.kind === 'permission') return { ...item, outcome, decision: outcome === 'denied' ? 'deny' : 'allow' }
    if (item.kind !== 'question')
      return { ...item, outcome, ...(answers && item.kind === 'elicitation' ? { answers } : {}) }
    const given = { ...item.submitted, ...answers }
    const left = item.questions.filter((question) => !answers?.[question.id ?? question.question])
    // Separate questions are answered one by one: the rest still wait.
    return left.length && outcome === 'answered'
      ? { ...item, submitted: given, questions: left }
      : { ...item, outcome, answers: given }
  }
