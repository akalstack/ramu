// Threads and pull requests named in a message. Each is written as an ordinary Markdown link, so the agent reads its
// link and any other app reads its words, and the composer and a sent message show it as one chip.
import { pullRequestLinkKey } from '../browserLinks'
import { matchesWords } from '../search/matchWords'
import { parseThreadReference, threadLink, threadLinkTaskId } from './chatReferences'

/** A thread or pull request link in a message, with where it sits; `target` is the thread's id or the pull request's URL. */
export interface LinkChip {
  kind: 'thread' | 'pull-request'
  start: number
  end: number
  source: string
  /** The link's words: the thread's title, or `#12 Title`. */
  label: string
  target: string
}

/** A pull request a chip can name, as the host lists it. */
export interface PullRequestOption {
  number: number
  title: string
  url: string
  state: 'open' | 'closed' | 'merged'
}

/** A thread a chip can name, as the host lists it. */
export interface ThreadOption {
  id: string
  title: string
  lastActiveAt: number
  status?: string
}

/** Link words on one line, with the brackets and backslashes Markdown would read as syntax escaped. */
const linkWords = (words: string) =>
  words
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\[\]]/g, '\\$&')

/** The thread as a titled Markdown link: what **Copy link** copies and the composer's thread chip sends. */
export function threadChipSource(title: string, taskId: string): string {
  return `[${linkWords(title) || taskId}](${threadLink(taskId)})`
}

/**
 * What pasting `text` writes when it is a bare thread link and nothing else: that thread's chip, with any space around
 * the link kept (iOS adds some to a paste between words). Null for other text and for a thread not among `threads`.
 */
export function pastedThreadLink(text: string, threads: readonly Pick<ThreadOption, 'id' | 'title'>[]): string | null {
  const link = text.trim()
  const taskId = /\s/.test(link) ? null : threadLinkTaskId(link)
  const thread = taskId && !parseThreadReference(link) && threads.find((entry) => entry.id === taskId)
  return thread ? text.replace(link, () => threadChipSource(thread.title, thread.id)) : null
}

/** The pull request as `#12 Title` linked to its page: what the composer's pull request chip sends. */
export function pullRequestChipSource(pr: Pick<PullRequestOption, 'number' | 'title' | 'url'>): string {
  return `[${linkWords(`#${pr.number} ${pr.title}`)}](${pr.url})`
}

// Link words with their escapes, then a target without spaces; an image (`![…](…)`) is not a link.
const MARKDOWN_LINK = /(!?)\[((?:\\.|[^\\\]\n])+)\]\(([^()\s]+)\)/g

/** The pull request number a link's words lead with (`#12` or GitLab's `!12`), when its URL ends in the same number. */
function pullRequestNumber(words: string, url: string): number | null {
  const lead = /^[#!](\d{1,9})(?:\s|$)/.exec(words)
  const key = lead && pullRequestLinkKey(url)
  return key?.endsWith(`/${lead![1]}`) ? Number(lead![1]) : null
}

/** Every thread and pull request link in `text`, in order. */
export function linkChips(text: string): LinkChip[] {
  const chips: LinkChip[] = []
  for (const match of text.matchAll(MARKDOWN_LINK)) {
    if (match[1]) continue
    const label = match[2]!.replace(/\\(.)/g, '$1')
    const url = match[3]!
    const at = { start: match.index, end: match.index + match[0].length, source: match[0], label }
    const taskId = threadLinkTaskId(url)
    if (taskId) chips.push({ kind: 'thread', ...at, target: taskId })
    else if (pullRequestNumber(label, url) !== null) chips.push({ kind: 'pull-request', ...at, target: url })
  }
  return chips
}

/** The threads `@` offers: those matching the words typed, most recently active first, without the one being written in. */
export function threadOptions<T extends ThreadOption>(threads: readonly T[], query: string, current?: string): T[] {
  return threads
    .filter((thread) => thread.id !== current && thread.status !== 'archived' && matchesWords(thread.title, query))
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
}

/**
 * The pull requests `#` offers: open ones first, each group newest number first. Digits match the start of a number,
 * other words the title.
 */
export function pullRequestOptions<T extends PullRequestOption>(prs: readonly T[], query: string): T[] {
  const seen = new Set<string>()
  const digits = /^\d+$/.test(query)
  return prs
    .filter((pr) => {
      if (seen.has(pr.url)) return false
      seen.add(pr.url)
      return digits ? String(pr.number).startsWith(query) : matchesWords(pr.title, query)
    })
    .sort((a, b) => Number(b.state === 'open') - Number(a.state === 'open') || b.number - a.number)
}

/**
 * What typing a space after `#12` writes when `#12` is a pull request on the list: its chip and the space, in place of
 * the number from `start` to `end` (the caret). Null when the word before the caret is not a known pull request.
 */
export function typedPullRequest(
  text: string,
  caret: number,
  prs: readonly Pick<PullRequestOption, 'number' | 'title' | 'url'>[],
): { start: number; end: number; insertion: string } | null {
  const typed = /(?:^|\s)#(\d{1,9})$/.exec(text.slice(0, caret))
  if (!typed) return null
  const number = Number(typed[1])
  const pr = prs.find((entry) => entry.number === number)
  if (!pr) return null
  return { start: caret - typed[1]!.length - 1, end: caret, insertion: `${pullRequestChipSource(pr)} ` }
}
