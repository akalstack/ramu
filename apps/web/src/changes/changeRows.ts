import type { GitStatusEntry } from '@ramu/shared/types'

/** One line of the changed files: a file's staged side or its unstaged side, so a file changed twice has both. */
export interface ChangeRow {
  key: string
  entry: GitStatusEntry
  staged: boolean
  change: GitStatusEntry['staged']
}

/** Staged rows first, as Git lists them; conflicted files are left to the Conflicts group. */
export function changeRows(entries: readonly GitStatusEntry[]): ChangeRow[] {
  const side = (staged: boolean) =>
    entries.flatMap((entry) => {
      const change = staged ? entry.staged : entry.unstaged
      return change && change !== 'unmerged'
        ? [{ key: `${staged ? 's' : 'u'}:${entry.path}`, entry, staged, change }]
        : []
    })
  return [...side(true), ...side(false)]
}

/** The files behind some rows, once each. A stash also needs a rename's old name, or it would keep the deletion. */
export function pathsOf(rows: readonly ChangeRow[], renames = false): string[] {
  return [
    ...new Set(rows.flatMap(({ entry }) => (renames && entry.origPath ? [entry.origPath, entry.path] : [entry.path]))),
  ]
}

/** What is picked after a click: one row, one more or fewer (⌘/Ctrl), or everything from the last click (⇧). */
export function selectRows(
  rows: readonly ChangeRow[],
  picked: ReadonlySet<string>,
  anchor: string | null,
  key: string,
  { toggle, range }: { toggle: boolean; range: boolean },
): Set<string> {
  if (range) {
    const from = rows.findIndex((row) => row.key === anchor)
    const to = rows.findIndex((row) => row.key === key)
    if (from >= 0 && to >= 0)
      return new Set(rows.slice(Math.min(from, to), Math.max(from, to) + 1).map((row) => row.key))
  }
  if (!toggle) return new Set([key])
  const next = new Set(picked)
  if (!next.delete(key)) next.add(key)
  return next
}
