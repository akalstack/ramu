import { visibleMessage } from './visibleMessage'

/** How many earlier messages ↑ walks through. */
const HISTORY_LIMIT = 100
/** How many first messages the new-thread box keeps on this device. */
const REMEMBERED_LIMIT = 30
/** A longer first message is left out of the kept list, which lives in the device's small storage. */
const REMEMBERED_MAX = 20_000

/**
 * The messages ↑ recalls, newest first, from the person's messages oldest first: only what they typed (Ramu's leading
 * blocks and hidden context are left out), each once.
 */
export function promptHistory(messages: readonly string[], limit = HISTORY_LIMIT): string[] {
  const seen = new Set<string>()
  const entries: string[] = []
  for (let index = messages.length - 1; index >= 0 && entries.length < limit; index--) {
    const text = visibleMessage(messages[index]!).trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    entries.push(text)
  }
  return entries
}

/** Where ↑ has walked to: the entry in the box, and the draft that goes back once ↓ passes the newest. */
export interface PromptRecall {
  index: number
  draft: string
}

/**
 * What ↑ (`older`) or ↓ (`newer`) does to the box, or null when the key should move the caret as usual. ↑ starts from
 * an empty box; while the box still holds a recalled entry unchanged, ↑ on its first line steps back and ↓ on its last
 * line steps forward, ending on the draft that was there before.
 */
export function stepPromptHistory(
  history: readonly string[],
  recall: PromptRecall | null,
  input: { direction: 'older' | 'newer'; value: string; caret: number },
): { value: string; recall: PromptRecall | null } | null {
  // An edited entry is the person's own text now: the keys go back to moving the caret through it.
  const current = recall && history[recall.index] === input.value ? recall : null
  if (input.direction === 'older') {
    if (!current) {
      const newest = history[0]
      return input.value.trim() || newest === undefined
        ? null
        : { value: newest, recall: { index: 0, draft: input.value } }
    }
    const firstLineEnd = input.value.indexOf('\n')
    if (firstLineEnd !== -1 && input.caret > firstLineEnd) return null
    const index = current.index + 1
    const older = history[index]
    return older === undefined ? null : { value: older, recall: { index, draft: current.draft } }
  }
  if (!current || input.caret < input.value.lastIndexOf('\n') + 1) return null
  if (current.index === 0) return { value: current.draft, recall: null }
  const index = current.index - 1
  return { value: history[index]!, recall: { index, draft: current.draft } }
}

/** The first messages kept for the new-thread box, from storage; anything unreadable is an empty list. */
export function readRememberedPrompts(raw: string | null): string[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((entry): entry is string => typeof entry === 'string' && !!entry && entry.length <= REMEMBERED_MAX)
      .slice(0, REMEMBERED_LIMIT)
  } catch {
    return []
  }
}

/** The kept first messages after one more is sent: it goes first, once, and only the newest few stay. */
export function rememberPrompt(remembered: readonly string[], prompt: string): string[] {
  const text = visibleMessage(prompt).trim()
  if (!text || text.length > REMEMBERED_MAX) return [...remembered]
  return [text, ...remembered.filter((entry) => entry !== text)].slice(0, REMEMBERED_LIMIT)
}
