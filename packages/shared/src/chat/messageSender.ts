import type { MessageOrigin } from '../types/agent'
import { EVENT_MARKS } from './eventMarks'

/**
 * Who sent a message a thread received as user input, as the transcript names them. Only the person's own words are
 * drawn as their bubble; every other sender is drawn as an incoming message with this sender line.
 */
export type MessageSender =
  /**
   * The person's own words. From a chat app of theirs, `via` names the app and `text` is what they wrote there, without
   * the framing the agent read.
   */
  | { kind: 'person'; via?: string; text?: string }
  /** Another thread or a chat wrote it: "From <title>", a link when the thread is on this host. */
  | { kind: 'thread'; title: string; taskId?: string; host?: string; ramuChat?: boolean }
  /** A thread's report back, or a digest of several: "Report from <title>". */
  | { kind: 'report'; title: string; taskId?: string; host?: string }
  /** Ramu itself: a check failed, work landed or bounced. `title` is a phrase to translate. */
  | { kind: 'ramu'; title: string; values?: Record<string, string> }
  /** A routine's run: "Routine · <name>". */
  | { kind: 'routine'; name: string; routineId?: string }
  /** Someone else in a linked chat app: "<sender> via <channel>". */
  | { kind: 'channel'; sender: string; channel: string; conversation?: string; personId?: string }

/**
 * Hosts before routines named their runs on the message only through its card title; their runs are still told apart
 * by it, so older transcripts show the routine too.
 */
const ROUTINE_TITLES = new Set(['Routine: {0}', 'Scheduled message: {0}'])

/** Reads who sent a message from the origin the host stored with it, never from its text. No origin is the person. */
export function messageSender(from: MessageOrigin | undefined): MessageSender {
  if (!from) return { kind: 'person' }
  switch (from.kind) {
    case 'thread-report':
      return { kind: 'report', title: from.title, taskId: from.taskId, host: from.host }
    case 'thread-message':
      return {
        kind: 'thread',
        title: from.title,
        taskId: from.taskId,
        host: from.host,
        ...(from.ramuChat ? { ramuChat: true } : {}),
      }
    case 'channel-message':
      if (from.owner) return { kind: 'person', via: from.channel, text: from.detail }
      return {
        kind: 'channel',
        sender: from.sender,
        channel: from.channel,
        conversation: from.conversation,
        personId: from.personId,
      }
    case 'ramu':
      if (from.routine) return { kind: 'routine', name: from.routine.name, routineId: from.routine.id }
      if (ROUTINE_TITLES.has(from.title) && from.values?.['0']) return { kind: 'routine', name: from.values['0'] }
      return { kind: 'ramu', title: from.title, values: from.values }
  }
}

type Say = (text: string, values?: Record<string, string>) => string

/** The sender line's words, translated with `say`: "From Plan", "Report from Fix login", "Ramu", "Routine · Daily". */
export function senderLabel(sender: Exclude<MessageSender, { kind: 'person' }>, say: Say): string {
  switch (sender.kind) {
    case 'thread':
      return sender.ramuChat ? say('From a project in Ramu') : say('From {0}', { '0': sender.title })
    case 'report':
      return say('Report from {0}', { '0': sender.title })
    case 'ramu':
      return 'Ramu'
    case 'routine':
      return say('Routine · {0}', { '0': sender.name })
    case 'channel':
      return say('{0} via {1}', { '0': sender.sender, '1': sender.channel })
  }
}

/**
 * The same line as a row draws it: the quiet label first, then who, so a long title never hides that it is a message.
 * A report's row names its thread's state instead, and Ramu's own says what happened.
 */
export function senderLine(
  sender: Extract<MessageSender, { kind: 'thread' | 'channel' | 'routine' }>,
  say: Say,
): { lead: string; name: string } {
  if (sender.kind === 'routine') return { lead: say('Routine'), name: sender.name }
  const lead = say(EVENT_MARKS.received.label)
  if (sender.kind === 'channel') return { lead, name: senderLabel(sender, say) }
  return { lead, name: sender.ramuChat ? say('A project in Ramu') : sender.title }
}
