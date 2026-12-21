import type { DirEntry, GitFileState, GitStatusEntry } from '../types'

/** Source Control's one-letter name for each Git change, the same in lists, trees and the commit dialog. */
export const GIT_STATE_LETTER: Readonly<Record<GitFileState, string>> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  copied: 'C',
  'type-changed': 'T',
  untracked: 'U',
  unmerged: '!',
}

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

/** A folder holding a change somewhere below it reads as modified, as Source Control's folders do. */
const FOLDER_MARK: GitMark = { letter: GIT_STATE_LETTER.modified, tone: 'modified' }

/** The mark of a file in one Git state. */
export const gitStateMark = (state: GitFileState): GitMark => ({
  letter: GIT_STATE_LETTER[state],
  tone: state === 'deleted' ? 'deleted' : state === 'added' || state === 'untracked' ? 'added' : 'modified',
})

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
    const mark = gitStateMark(state)
    files.set(path, mark)
    if (mark.tone === 'deleted') deleted.push(path)
    for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1)) dirs.add(path.slice(0, at))
  }
  return { files, dirs, deleted }
}

/** A row's mark: its own change, or the modified mark on a folder holding changes below it. */
export const gitMarkOf = (marks: GitMarks, entry: Pick<DirEntry, 'path' | 'kind'>): GitMark | undefined =>
  marks.files.get(entry.path) ?? (entry.kind === 'dir' && marks.dirs.has(entry.path) ? FOLDER_MARK : undefined)
