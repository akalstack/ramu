import type { PullRequestSummary } from './types'

/** Someone shown at the top of a pull request: its author, or someone it is assigned to. */
export interface PullRequestPerson {
  login: string
  /** Their picture on the service, loaded through the host; absent on older hosts and services that give none. */
  avatarUrl?: string
  role: 'author' | 'assignee'
}

/** How many faces a stack shows before the rest collapse into "+N". */
export const AVATAR_STACK_MAX = 3

/** The author first, then each assignee once (an author who assigned themselves is not shown twice). */
export function pullRequestPeople(
  pr: Pick<PullRequestSummary, 'author' | 'authorAvatarUrl' | 'assignees'>,
): PullRequestPerson[] {
  const people: PullRequestPerson[] = []
  if (pr.author) {
    people.push({ login: pr.author, ...(pr.authorAvatarUrl ? { avatarUrl: pr.authorAvatarUrl } : {}), role: 'author' })
  }
  for (const assignee of pr.assignees ?? []) {
    if (people.some((person) => person.login.toLowerCase() === assignee.login.toLowerCase())) continue
    people.push({
      login: assignee.login,
      ...(assignee.avatarUrl ? { avatarUrl: assignee.avatarUrl } : {}),
      role: 'assignee',
    })
  }
  return people
}

/** The faces a stack draws and how many it folds into "+N". */
export function avatarStack<T>(people: readonly T[], max = AVATAR_STACK_MAX): { shown: T[]; extra: number } {
  if (people.length <= max) return { shown: [...people], extra: 0 }
  return { shown: people.slice(0, max), extra: people.length - max }
}

// By grapheme: `part[0]` is half of an emoji ("🦊 Fox") and drops a combining accent. The phone's engine may lack
// `Intl.Segmenter`, so it falls back to whole code points there.
const letters = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null
const firstLetter = (word: string) =>
  letters ? (letters.segment(word)[Symbol.iterator]().next().value?.segment ?? '') : (Array.from(word)[0] ?? '')

/** The letters an avatar shows when it has no picture or its picture fails to load: up to two, or "?". */
export function avatarInitials(name: string | null | undefined): string {
  const initials = (name ?? '')
    .replace(/\[bot\]$/i, '')
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => firstLetter(part).toUpperCase())
    .join('')
  return initials || '?'
}
