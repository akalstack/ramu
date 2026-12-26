import type { GitWorkingFile, PullRequestFile } from '@ramu/shared/types'
import { viewedKey } from '@ramu/shared/review/viewed'
import type { ChangeRow } from './changeRows'
import type { StackFile } from './DiffCard'

const side = (staged: boolean) => (staged ? 's' : 'u')

/** The uncommitted changes as a stack of files, with the sizes and fingerprints the host read for them. */
export function workingStack(list: string, rows: readonly ChangeRow[], read: readonly GitWorkingFile[] | undefined) {
  const known = new Map(read?.map((file) => [`${side(file.staged)}:${file.path}`, file]))
  return rows.map((row): StackFile & { row: ChangeRow; mark: string | null } => {
    const key = `${side(row.staged)}:${row.entry.path}`
    const file = known.get(key)
    return {
      row,
      id: `${list}:${key}`,
      path: row.entry.path,
      status:
        row.change === 'deleted'
          ? 'deleted'
          : row.change === 'added' || row.change === 'untracked'
            ? 'added'
            : 'modified',
      binary: !!file?.binary,
      addedLines: file?.added,
      removedLines: file?.removed,
      mark: file ? `${key}\n${file.signature}` : null,
    }
  })
}

/** The files of a comparison or a commit as a stack. */
export const patchStack = (list: string, files: readonly PullRequestFile[]) =>
  files.map((file): StackFile & { mark: string; patch: PullRequestFile } => ({
    id: `${list}:${file.path}`,
    path: file.path,
    status: file.status === 'removed' ? 'deleted' : file.status === 'added' ? 'added' : 'modified',
    // Without hunks it is a picture, another binary file, or only renamed.
    binary: file.patch === null,
    addedLines: file.additions,
    removedLines: file.deletions,
    mark: viewedKey(file),
    patch: file,
  }))
