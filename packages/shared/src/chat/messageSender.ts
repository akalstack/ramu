import type { MessageOrigin } from '../types/agent'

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

/**
 * The sender in plain words, for a screen reader and for copied text: "Message from Plan", "Report from Fix login",
 * "Ramu", "Routine · Daily".
 */
export function senderLabel(sender: Exclude<MessageSender, { kind: 'person' }>, say: Say): string {
  switch (sender.kind) {
    case 'thread':
      return sender.ramuChat ? say('Message from a project in Ramu') : say('Message from {0}', { '0': sender.title })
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

/** The sender as the message's own header names them, beside their mark. */
export function senderName(
  sender: Extract<MessageSender, { kind: 'thread' | 'channel' | 'routine' | 'ramu' }>,
  say: Say,
): string {
  if (sender.kind === 'routine') return sender.name
  if (sender.kind === 'thread') return sender.ramuChat ? say('A project in Ramu') : sender.title
  return senderLabel(sender, say)
}

/** What the clipboard gets: the sender first, so a pasted message never reads as the person's own. */
export const copiedMessage = (from: MessageOrigin, text: string, say: Say): string => {
  const sender = messageSender(from)
  return sender.kind === 'person' ? text : `${senderLabel(sender, say)}:\n\n${text}`
}

/** One name for whoever sent a message the person did not write; null for the person's own and for reports. */
function senderKey(from: MessageOrigin | undefined): string | null {
  const sender = messageSender(from)
  switch (sender.kind) {
    case 'person':
    case 'report':
      return null
    case 'thread':
      return `thread:${sender.host ?? ''}:${sender.taskId ?? sender.title}`
    case 'routine':
      return `routine:${sender.routineId ?? sender.name}`
    case 'channel':
      return `channel:${sender.channel}:${sender.conversation ?? ''}:${sender.personId ?? sender.sender}`
    case 'ramu':
      return 'ramu'
  }
}

/** Whether a message comes from the sender of the one right above it, so the header that names them is not repeated. */
export function sameSender(above: MessageOrigin | undefined, from: MessageOrigin | undefined): boolean {
  const key = senderKey(from)
  return key !== null && key === senderKey(above)
}
