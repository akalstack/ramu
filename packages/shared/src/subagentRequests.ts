import { visibleMessage } from './chat/visibleMessage'
import type { MessageOrigin } from './types/agent'

const MENTION = new RegExp(
  [
    String.raw`\bsub-?\s?agen(?:t|ts|s)?\b`,
    String.raw`\b(?:helper|background|parallel|multiple|several)\s+(?:ai\s+)?agents?\b`,
    String.raw`\bagents?\s+(?:in|on)\s+(?:the\s+)?(?:parallel|background)\b`,
    String.raw`\b(?:use|start|run|spawn|launch)\s+(?:(?:a|an|some|another|\d+|two|three|four|five)\s+)?(?:agents|helpers?|workflows?)\b`,
    String.raw`\bdelegat(?:e|es|ing)\b`,
    String.raw`\bfan\s+(?:this\s+|it\s+)?out\b`,
    String.raw`\bagen\s+(?:lain|pembantu|paralel|tambahan)\b`,
    String.raw`\bdelegasikan\b`,
  ].join('|'),
  'gi',
)
const REFUSED = /(?:\b(?:no|not|never|without|avoid|stop|jangan|tanpa|cannot)\b|n['’]t\b)[^.!?\n]{0,40}$/i
/** `@opus` or `@reviewer`, but not a file such as `@src/app.ts` or `@notes.md`. */
const HANDLE = /(?:^|\s)@[a-z][\w-]*(?:\.\d[\w-]*)*(?![\w/]|\.[a-z])/i
/** A skill or command the person runs by name: it may need subagents, and running it asks for them. */
const COMMAND = /^\s*\/[a-z][\w:-]*(?=\s|$)/i

/**
 * Whether a message asks for subagents: true when it does, by naming them, a model or skill with `@`, or a `/skill` to
 * run; false when it asks for none; null when it says nothing about them.
 */
export function asksForSubagents(message: string): boolean | null {
  const text = visibleMessage(message)
  let asked: boolean | null = null
  for (const match of text.matchAll(MENTION)) {
    if (REFUSED.test(text.slice(0, match.index))) return false
    asked = true
  }
  return asked ?? (HANDLE.test(text) || COMMAND.test(text) ? true : null)
}

/**
 * What `asksForSubagents` reads: the person's own messages, in a linked chat app too, and what another agent asked for;
 * never Ramu's notes or what somebody else wrote in that chat app.
 */
export function messageAsksForSubagents(text: string, from?: MessageOrigin): boolean | null {
  if (!from) return asksForSubagents(text)
  if (from.kind === 'channel-message') return from.owner ? asksForSubagents(from.detail) : null
  return from.kind === 'thread-message' ? asksForSubagents(from.detail ?? text) : null
}
