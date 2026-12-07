import type { GitStatusEntry } from '@ramu/shared/types'
import { LETTER } from '../scm/constants'

/** How a tree row shows its Git state: Source Control's letter, tinted added, modified or deleted. */
export type GitMark = { letter: string; tone: 'added' | 'modified' | 'deleted' }

export type GitMarks = {
  /** Changed files (and untracked folders Git reports whole), by path. */
  files: ReadonlyMap<string, GitMark>
  /** Folders holding a change somewhere below them. */
  dirs: ReadonlySet<string>
  /** Files deleted from the working tree, which the listing no longer has a row for. */
  deleted: readonly string[]
}

/** The tree's marks from a checkout's status: the working tree's change wins over what is staged. */
export function gitMarks(entries: readonly GitStatusEntry[]): GitMarks {
  const files = new Map<string, GitMark>(),
    dirs = new Set<string>(),
    deleted: string[] = []
  for (const entry of entries) {
    const state = entry.unstaged ?? entry.staged
    if (!state) continue
    // Git names an untracked folder once, with a trailing slash, instead of each file inside it.
    const path = entry.path.replace(/\/+$/, '')
    const tone = state === 'deleted' ? 'deleted' : state === 'added' || state === 'untracked' ? 'added' : 'modified'
    files.set(path, { letter: LETTER[state] ?? 'M', tone })
    if (tone === 'deleted') deleted.push(path)
    for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1)) dirs.add(path.slice(0, at))
  }
  return { files, dirs, deleted }
}
