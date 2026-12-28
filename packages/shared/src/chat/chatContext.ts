import { folderName } from '../workspace/hostFolders'

/** The most repositories and folders one chat holds as context. */
export const CHAT_CONTEXT_MAX = 20

/** What the person gave a chat to work with: a repository Ramu knows, by id, or any folder on the chat's host. */
export type ChatContextItem = { kind: 'repository'; id: string } | { kind: 'folder'; path: string }

/** An item as a client lists it. */
export type ChatContextEntry = ChatContextItem & {
  name: string
  /** Where it is on the host; null for a repository group with no folder of its own. */
  path: string | null
}

export const contextKey = (item: ChatContextItem) =>
  item.kind === 'repository' ? `repository:${item.id}` : `folder:${item.path}`

/** The list with `item` added, or taken out when it is there. */
export function toggleContext(items: readonly ChatContextItem[], item: ChatContextItem): ChatContextItem[] {
  const key = contextKey(item)
  return items.some((other) => contextKey(other) === key)
    ? items.filter((other) => contextKey(other) !== key)
    : [...items, item]
}

/** The repositories of a `project-context` line that Context holds now (`held`), or the list with them in or out. */
export function contextLine(items: readonly ChatContextItem[], repositories: readonly { id: string }[]) {
  const ids = new Set(repositories.map(({ id }) => id))
  const others = items.filter((item) => item.kind !== 'repository' || !ids.has(item.id))
  return {
    held: others.length === items.length - ids.size,
    without: others,
    with: [...others, ...repositories.map(({ id }): ChatContextItem => ({ kind: 'repository', id }))],
  }
}

/** The list as a short label: the first name and how many more. Empty without any that still exists. */
export function contextLabel(
  items: readonly ChatContextItem[],
  repositories: readonly { id: string; name: string }[],
): string {
  const names = items.flatMap((item) => {
    const name =
      item.kind === 'folder' ? folderName(item.path) : repositories.find((entry) => entry.id === item.id)?.name
    return name ? [name] : []
  })
  return names.length > 1 ? `${names[0]} +${names.length - 1}` : (names[0] ?? '')
}

export interface ContextRow {
  item: ChatContextItem
  name: string
  path: string
}

/**
 * What can be chosen, as a client lists it: what the list was opened with first, so a long one shows what is in use,
 * then the rest in the host's order. A search finds words in the name or the path.
 */
export function contextRows(
  folders: readonly string[],
  repositories: readonly { id: string; name: string; root: string | null }[],
  opened: readonly ChatContextItem[],
  search: string,
): ContextRow[] {
  const first = new Set(opened.map(contextKey))
  const rows: ContextRow[] = [
    ...folders.map((path) => ({ item: { kind: 'folder' as const, path }, name: folderName(path), path })),
    ...repositories.map(({ id, name, root }) => ({
      item: { kind: 'repository' as const, id },
      name,
      path: root ?? '',
    })),
  ]
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  return rows
    .filter((row) => words.every((word) => `${row.name} ${row.path}`.toLowerCase().includes(word)))
    .sort((a, b) => +first.has(contextKey(b.item)) - +first.has(contextKey(a.item)))
}
