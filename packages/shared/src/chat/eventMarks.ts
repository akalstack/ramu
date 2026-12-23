// What a small event row in a conversation says it is about, the same on the desktop and the phone: one icon and one label
// for each thing that happened, said before the title so neither a long title nor a missing icon hides it. States that
// have their own coloured glyph (finished, failed, needs you, working) keep it.

export type EventMark = 'started' | 'received' | 'waiting' | 'done' | 'ending' | 'archived' | 'kept'

/** Each mark's icon, by the name both apps' icon sets give it, and its label, an English catalog key. */
export const EVENT_MARKS = {
  started: { icon: 'Play', label: 'Started' },
  received: { icon: 'MessageSquare', label: 'Message from' },
  waiting: { icon: 'Hourglass', label: 'Waiting' },
  done: { icon: 'CircleCheck', label: 'Marked done' },
  ending: { icon: 'CircleCheck', label: 'Done after this turn' },
  archived: { icon: 'Archive', label: 'Archived' },
  kept: { icon: 'RotateCcw', label: 'Kept open' },
} as const satisfies Record<EventMark, { icon: string; label: string }>

export type EventIcon = (typeof EVENT_MARKS)[EventMark]['icon']

const plain = (text: string) =>
  text
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** `From “Plan the release” (thread 1a2b3c4d):`, whatever quotes the title holds itself. */
const NAMED_BY_ID = /^from\s[^\n]{1,300}?\((?:the\s)?thread(?:\s?id)?:?\s[\w-]{4,64}\)\s*[:,.–—-]\s*/i
const QUOTED = /^from\s(?:the\s)?(?:thread\s)?["“«']([^\n]{1,300}?)["”»']\s*:\s*/i
const BARE = /^from\s(?:the\s)?(?:thread\s)?([^\n:]{1,300}):\s*/i
const ID_ALONE = /^\(?thread(?:\s?id)?:?\s[0-9a-f][0-9a-f-]{6,63}\)?\s*[:,–—-]\s*/i

/**
 * A message without an opening that only repeats its sender or a thread id, for the preview under a row that already
 * names the sender. The message itself is never changed; one that says nothing else is returned whole.
 */
export function messagePreview(text: string, sender: string): string {
  const words = text.trim()
  const quoted = QUOTED.exec(words)
  const bare = BARE.exec(words)
  const opening =
    NAMED_BY_ID.exec(words)?.[0] ??
    quoted?.[0] ??
    (bare && plain(bare[1]!) === plain(sender) ? bare[0] : undefined) ??
    ID_ALONE.exec(words)?.[0]
  return (opening && words.slice(opening.length).trim()) || words
}
