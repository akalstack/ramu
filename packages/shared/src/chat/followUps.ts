import type { ChatFollowUp, FiredFollowUp } from '../types/workspace'

/** The longest label shown for a follow-up; a longer one, or a sentence standing in for one, is cut at a word. */
export const FOLLOW_UP_LABEL_MAX = 80

/** The most words a label made from a note keeps. */
const SHORT_LABEL_WORDS = 6

/** Words a short label never ends on: cut there, it reads as half a phrase. */
const DANGLING = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'but',
  'to',
  'of',
  'on',
  'in',
  'at',
  'for',
  'with',
  'from',
  'by',
  'into',
  'that',
  'then',
  'each',
  'every',
  'all',
  'both',
  'is',
  'are',
  'it',
  'its',
  'their',
  'your',
  'my',
])

/**
 * What the person reads for a follow-up: the label its agent gave it, or, for one without, a few words made from the
 * note the agent wrote for itself (`shortFollowUpLabel`), never the note itself.
 */
export function followUpLabel(followUp: Pick<ChatFollowUp, 'label' | 'note'>): string {
  const label = followUp.label?.trim()
  return label ? clip(label) : shortFollowUpLabel(followUp.note)
}

/**
 * A few words naming what a note asks for, such as "Verify on main" for "Once both threads report, verify on main and
 * then push.": its first instruction, without the condition it waits on, cut before a second step.
 */
export function shortFollowUpLabel(note: string): string {
  const text = note.trim().replace(/\s+/g, ' ')
  let phrase = (/^(.+?)(?:[.!?;:](?:\s|$)|\s[-–—]\s|$)/.exec(text)?.[1] ?? text).trim()
  // The condition is what every follow-up waits on; the instruction after it is what tells them apart.
  phrase = phrase.replace(/^(?:once|when|after|if|as soon as|now that)\b[^,]*,\s*/i, '')
  let previous = ''
  while (previous !== phrase) {
    previous = phrase
    phrase = phrase
      .replace(/^(?:then|next|now|please|ok|okay|first|finally)\b[,:]?\s*/i, '')
      .replace(/^(?:i|we|you)\s+(?:will|should|need to|must|can|have to)\s+/i, '')
      .replace(/^(?:i'll|we'll|you'll)\s+/i, '')
  }
  // A second step ("…, then push", "… and then push") is for the note; the label names the first.
  const firstStep = phrase.split(/,\s|\s(?:and then|then|and)\s/i)[0]?.trim() ?? ''
  if (firstStep.split(' ').length >= 2) phrase = firstStep
  const words = phrase.split(' ').filter(Boolean).slice(0, SHORT_LABEL_WORDS)
  while (words.length > 1 && DANGLING.has(words[words.length - 1]!.toLowerCase().replace(/[^\p{L}']/gu, '')))
    words.pop()
  const label = words.join(' ').replace(/[\s.,;:!?—–-]+$/, '')
  if (!label) return clip(text)
  return clip(label.charAt(0).toUpperCase() + label.slice(1))
}

/** The first sentence of a text, cut to a line: a title for something started from it. */
export function firstSentenceTitle(text: string): string {
  const flat = text.trim().replace(/\s+/g, ' ')
  const sentence = /^(.+?[.!?])(?:\s|$)/.exec(flat)?.[1] ?? flat
  return clip(sentence.replace(/[.]$/, ''))
}

function clip(text: string): string {
  if (text.length <= FOLLOW_UP_LABEL_MAX) return text
  const cut = text.slice(0, FOLLOW_UP_LABEL_MAX - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > FOLLOW_UP_LABEL_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

/** A thread a follow-up waits on, and whether its final report is in. */
export interface FollowUpThread {
  id: string
  reported: boolean
}

/** A follow-up still waiting: its short label, the agent's note and each thread it waits on with where it stands. */
export interface OpenFollowUp {
  id: string
  label: string
  note: string
  threads: FollowUpThread[]
}

/** A follow-up that fired lately. */
export interface DoneFollowUp {
  id: string
  label: string
  firedAt: number
}

/** The Follow-ups sheet: the ones still waiting in the order the agent left them, then the ones that fired, newest first. */
export function followUpSheet(
  waiting: readonly ChatFollowUp[],
  fired: readonly FiredFollowUp[] = [],
): { open: OpenFollowUp[]; done: DoneFollowUp[] } {
  return {
    open: [...waiting]
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((followUp) => ({
        id: followUp.id,
        label: followUpLabel(followUp),
        note: followUp.note,
        threads: followUp.threadIds.map((id) => ({ id, reported: followUp.reported.includes(id) })),
      })),
    done: [...fired]
      .sort((a, b) => b.firedAt - a.firedAt)
      .map((followUp) => ({ id: followUp.id, label: followUp.label, firedAt: followUp.firedAt })),
  }
}
