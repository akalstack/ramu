import type { MenuEntry } from '../Menu'

const isSeparator = (entry: MenuEntry) => !!entry.separator

/** Entries split at their separators, each group without empty ones. */
function groupsOf(entries: MenuEntry[]): MenuEntry[][] {
  const groups: MenuEntry[][] = [[]]
  for (const entry of entries)
    if (isSeparator(entry)) groups.push([])
    else groups.at(-1)!.push(entry)
  return groups.filter((group) => group.length)
}

/**
 * The menu on a thread's title: the thread's own actions with the conversation's, as groups set apart by one divider.
 * The group holding Rename leads, since the title is what the person clicked; viewing the conversation (find, tool
 * calls) follows, then what is left of the thread's menu (stop, danger), then `tail` (merge back, continue in a new
 * chat). An entry's key shows once, so nothing the two sources share is listed twice.
 */
export function titleMenu(thread: MenuEntry[], view: MenuEntry[], tail: MenuEntry[]): MenuEntry[] {
  const threadGroups = groupsOf(thread)
  const first = Math.max(
    0,
    threadGroups.findIndex((group) => group.some((entry) => entry.key === 'rename')),
  )
  const ordered = [
    ...threadGroups.slice(first, first + 1),
    ...groupsOf(view),
    ...threadGroups.filter((_, index) => index !== first),
    ...groupsOf(tail),
  ]
  const seen = new Set<string>()
  const groups = ordered
    .map((group) =>
      group.filter((entry) => {
        if (seen.has(entry.key)) return false
        seen.add(entry.key)
        return true
      }),
    )
    .filter((group) => group.length)
  return groups.flatMap((group, index) => [
    ...(index ? [{ key: `sep-${group[0]!.key}`, separator: true as const }] : []),
    ...group,
  ])
}
