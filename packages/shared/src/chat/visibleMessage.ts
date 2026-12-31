/**
 * Blocks Ramu puts in front of a message for the agent: the session's tool guidance, a helper's
 * view of the conversation, a handoff note. The person never typed them, so a message shows without them.
 */
const LEADING_BLOCKS = ['ramu-session-guidance', 'chat-context', 'ramu-handoff']
const LEADING = new RegExp(`^\\s*<(${LEADING_BLOCKS.join('|')})>[\\s\\S]*?</\\1>\\s*`)

/** What the person wrote: Ramu's leading blocks and the context it appends (`<ramu-context>…`) are left out. */
export function visibleMessage(text: string): string {
  return sentMessage(text)
    .split(/\n*<ramu-context>/)[0]!
    .trimEnd()
}

/** The message as the person sent it, the context added to it included, without what Ramu puts in front. */
export function sentMessage(text: string): string {
  let rest = text
  for (let match = LEADING.exec(rest); match; match = LEADING.exec(rest)) rest = rest.slice(match[0].length)
  return rest
}

/** Replaces what the person wrote, keeping Ramu's leading blocks and appended context exactly as they were. */
export function replaceVisibleMessage(text: string, next: string): string {
  let start = 0
  for (let match = LEADING.exec(text.slice(start)); match; match = LEADING.exec(text.slice(start)))
    start += match[0].length
  const context = /\n*<ramu-context>/.exec(text.slice(start))
  return `${text.slice(0, start)}${next}${context ? text.slice(start + context.index) : ''}`
}

/** Separates what the person typed from the hidden context Ramu appends to a message for the agent. */
export const CONTEXT_MARKER = '\n\n<ramu-context>\n'

/** The text to send: what the person typed, then any hidden context for the agent in one block. */
export const withHiddenContext = (typed: string, hidden: string): string =>
  hidden ? `${typed}${CONTEXT_MARKER}${hidden}\n</ramu-context>` : typed

/** What Continue and Try again send: words for the agent alone, so the transcript draws no message for it. */
const RESUME_WORDS = 'Continue where you left off.'
export const RESUME_PROMPT = withHiddenContext('', RESUME_WORDS)

/** Whether a message is that one, whatever context was added after it. */
export const isResumePrompt = (text: string): boolean => text.trimStart().startsWith(RESUME_PROMPT.trimStart())

/** Whether a message only asks to try again: that one, or the same words in sight, which older apps send. */
export const isRetry = (text: string): boolean => isResumePrompt(text) || text.trim() === RESUME_WORDS

/** The reverse of `withHiddenContext`: what the person would type, and the hidden context after it. */
export function splitHiddenContext(text: string): { typed: string; hidden: string } {
  const match = /\n*<ramu-context>\n?([\s\S]*?)\n?<\/ramu-context>\s*$/.exec(text)
  return match ? { typed: text.slice(0, match.index), hidden: match[1]! } : { typed: text, hidden: '' }
}

/** The origin of a message Ramu sends a thread by itself; `title` says what happened, the host adds the message. */
export const ramuMessage = (title: string, values?: Record<string, string>) => ({
  kind: 'ramu' as const,
  title,
  ...(values ? { values } : {}),
})

/** The same for a message that is part of something asked of the thread just now, which a stopped thread still takes. */
export const askedMessage = (title: string, values?: Record<string, string>) => ({
  ...ramuMessage(title, values),
  asked: true as const,
})

/** The whole message as the agent read it, its appended context as plain paragraphs, for the person to look into. */
export const agentReadable = (text: string): string =>
  text
    .replace(/\n*<ramu-context>\n?([\s\S]*?)\n?<\/ramu-context>/g, (_all, context: string) => `\n\n${context.trim()}`)
    .trim()

/** Whether an edit left a message's files as they were, in the same order. */
export const sameAttachments = (before: readonly { id: string }[], ids: readonly string[]): boolean =>
  before.length === ids.length && before.every((file, index) => file.id === ids[index])
