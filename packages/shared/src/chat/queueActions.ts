import type { AgentEvent, QueuedMessage, QueuedWait } from '../types'
import { parseTaskReport } from './agentTasks'
import { automaticCompactionOrigin } from './compaction'
import { userMessageShown } from './messageShown'
import { visibleMessage } from './visibleMessage'

/** What the person just did with a queued message: steer it into the turn, send it now, or keep it for after the turn. */
export type QueueAction = 'steer' | 'send' | 'queue'

/**
 * The queue with the person's taps applied before the host answers: each such message is already where it is going, the
 * conversation or the queue. Once the host refuses, its action is dropped and it is back where it was.
 */
export function withQueueActions(
  queue: QueuedMessage[],
  actions: Readonly<Record<string, QueueAction>>,
): QueuedMessage[] {
  if (!queue.some((message) => actions[message.id])) return queue
  return queue.map((message) => {
    const action = actions[message.id]
    if (!action) return message
    if (action === 'queue') return { ...message, mode: 'queue' }
    const { held: _held, ...rest } = message
    return { ...rest, mode: 'steer', ...(action === 'send' ? { sending: true as const } : {}) }
  })
}

/**
 * A waiting message as the transcript entry it becomes, so it is drawn by the same rules before and after the agent
 * takes it: who sent it, its words, its files.
 */
export function queuedAsSent(message: QueuedMessage): Extract<AgentEvent, { kind: 'user' }> {
  return {
    kind: 'user',
    text: message.text,
    ...(message.attachments?.length ? { attachments: message.attachments } : {}),
    ...(message.from ? { from: message.from } : {}),
  }
}

/** Whether the transcript will show a waiting message at all; some are news the person sees elsewhere. */
export function queuedShows(message: QueuedMessage): boolean {
  return !automaticCompactionOrigin(message.from) && userMessageShown(message)
}

type Say = (text: string, values?: Record<string, string>) => string

/** A waiting message's words, and who sent it when that is not the person writing here. */
function queuedParts(message: QueuedMessage, say: Say): { sender?: string; text: string } {
  const report = parseTaskReport(message.text)
  if (report) return { sender: report.name, text: report.body }
  const { from } = message
  if (from?.kind === 'ramu') return { text: say(from.title, from.values) }
  if (from?.kind === 'channel-message') return { sender: from.sender, text: from.detail }
  if (from?.kind === 'thread-report' || from?.kind === 'thread-message')
    return from.detail ? { sender: from.title, text: from.detail } : { text: from.title }
  return { text: visibleMessage(message.text).trim() }
}

/**
 * What a queued message says where only text fits: one the person did not write is named as its card will be, without
 * the wording meant for the agent.
 */
export function queuedText(message: QueuedMessage, say: Say) {
  const { sender, text } = queuedParts(message, say)
  return sender ? `${sender}: ${text}` : text
}

/** The same for its row, which names the sender apart from the words and only when the words do not already. */
export function queuedRowText(message: QueuedMessage, say: Say): { sender?: string; text: string } {
  const { sender, text } = queuedParts(message, say)
  return sender && !text.toLowerCase().includes(sender.toLowerCase()) ? { sender, text } : { text }
}

/**
 * What the header above the waiting messages says for all of them, so a row says only what differs: when they go, or
 * that they are paused.
 */
export function queueHeader({ running, paused, stopped }: { running: boolean; paused: boolean; stopped?: boolean }): {
  label: string
  hint?: string
} {
  if (paused)
    return {
      label: 'Paused',
      hint: stopped
        ? 'You stopped this thread. These messages wait until you resume them.'
        : 'These messages wait until you resume them.',
    }
  return {
    label: 'Send when done',
    ...(running ? { hint: 'These go out by themselves, in order, when the current turn ends.' } : {}),
  }
}

/** Whether Send now can deliver a waiting message: the host would only refuse the rest. */
export const sendable = ({ waits }: QueuedMessage) => !waits || waits.reason === 'branch'

/**
 * What Send all sends: every message waiting here that could go now. Empty with fewer than two, where Send now does the
 * same. One being edited, already on its way or waiting for its branch is left, as is one the person never sees.
 */
export function sendAllIds(queue: readonly QueuedMessage[]): string[] {
  const ids = queue
    .filter((message) => !message.held && !message.sending && !message.waits && queuedShows(message))
    .map((message) => message.id)
  return ids.length > 1 ? ids : []
}

/** What a press sends: `steer` waits for the running tools, `send` waits for nothing. */
export type SendAllKind = 'steer' | 'send'

/** The button above the waiting messages: what it does, its label and hint, and the choice in the menu beside it. */
export interface SendAllChoice {
  kind: SendAllKind
  label: string
  hint: string
  more?: SendAllChoice
}

/** For messages already steered, or beside Steer all. */
export const SEND_ALL_NOW: SendAllChoice = {
  kind: 'send',
  label: 'Send all now',
  hint: 'Send every waiting message now, in order',
}

/**
 * Which button sends everything that waits. Steer all needs a running agent that takes messages mid-turn. `steers` is
 * the host's word on that; an older host says nothing and knows only Send all now.
 */
export function sendAllChoice({
  running,
  paused,
  steers,
}: {
  running: boolean
  paused: boolean
  steers: boolean | undefined
}): SendAllChoice {
  const stops = running && steers === false
  const hint = stops ? 'Stop the turn, then send every waiting message in order' : SEND_ALL_NOW.hint
  if (!running || paused) return { kind: 'send', label: 'Send all', hint }
  if (!steers) return { ...SEND_ALL_NOW, hint }
  return {
    kind: 'steer',
    label: 'Steer all',
    hint: 'Send every waiting message after active tools finish, in order',
    more: SEND_ALL_NOW,
  }
}

/** What a row of feedback that cannot go out yet says: the short label, and what to do about it. */
export function queuedWaitText({ reason, branch, on = '' }: QueuedWait, say: Say): { label: string; detail: string } {
  const values = { 0: branch, 1: on }
  switch (reason) {
    case 'turn':
      return { label: say('Waits for this turn'), detail: say('Sends to {0} when the running turn ends.', values) }
    case 'changes':
      return {
        label: say('Changes not committed'),
        detail: say('Commit or discard the changes on {1}, then it sends to {0}.', values),
      }
    case 'elsewhere':
      return {
        label: say('Branch is in use'),
        detail: say('{0} is checked out in another folder. Switch that folder to another branch.', values),
      }
    case 'missing':
      return {
        label: say('Branch is gone'),
        detail: say('{0} no longer exists here. Restore it, or remove this message.', values),
      }
    case 'detached':
      return { label: say('No branch checked out'), detail: say('Check out {0} to send it.', values) }
    case 'folder':
      return { label: say('Folder was removed'), detail: say('Its folder no longer exists. Remove this message.') }
    case 'branch':
      return {
        label: say('Waits for its branch'),
        detail: say('Sends when this folder is on {0}. Send now asks the agent to switch to it first.', values),
      }
  }
}

/** A waiting message on one line, as its row draws it: line breaks and runs of spaces become one space. */
export const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** The one file a waiting message's row shows, a picture if it has any; the rest are counted beside it. */
export const glimpsedFile = <T extends { mimeType: string }>(files: readonly T[]): T | undefined =>
  files.find((file) => file.mimeType.startsWith('image/')) ?? files[0]
