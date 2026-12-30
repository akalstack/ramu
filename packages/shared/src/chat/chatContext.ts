import type { TaskContext } from '../types'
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

/** What the person ticked (`on`) or unticked in a list of context. */
export interface ContextEdit {
  item: ChatContextItem
  on: boolean
}

/** The person's edits with `item` now ticked or not. In place, so the row of a folder they added stays where it is. */
export function withEdit(edits: readonly ContextEdit[], item: ChatContextItem, on: boolean): ContextEdit[] {
  const key = contextKey(item)
  return edits.some((edit) => contextKey(edit.item) === key)
    ? edits.map((edit) => (contextKey(edit.item) === key ? { item, on } : edit))
    : [...edits, { item, on }]
}

/** `items` with the person's edits, so a list read after they began keeps what they chose. */
export const editContext = (items: readonly ChatContextItem[], edits: readonly ContextEdit[]): ChatContextItem[] =>
  edits.reduce<ChatContextItem[]>(
    (held, { item, on }) =>
      held.some((other) => contextKey(other) === contextKey(item)) === on ? held : toggleContext(held, item),
    [...items],
  )

/** What a thread as the host lists it says of its context; null from a host that does not say. */
export const knownContext = (context: TaskContext | undefined): ChatContextItem[] | null =>
  context?.items.map((item) =>
    item.kind === 'folder' ? { kind: 'folder', path: item.path } : { kind: 'repository', id: item.id },
  ) ?? null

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
 * then folders the person added, then the rest in the host's order. Folders stay listed after they are unticked, so a
 * slip is one press to undo. One that only the host's answer (`items`) names comes last, so no row above it moves. A
 * search finds words in the name or the path.
 */
export function contextRows({
  repositories,
  opened,
  items,
  edits,
  search,
}: {
  repositories: readonly { id: string; name: string; root: string | null }[]
  opened: readonly ChatContextItem[]
  items: readonly ChatContextItem[]
  edits: readonly ContextEdit[]
  search: string
}): ContextRow[] {
  const first = new Set(opened.map(contextKey))
  const listed = new Set<string>()
  const folders = (of: readonly ChatContextItem[]) =>
    of.flatMap((item): ContextRow[] => {
      if (item.kind !== 'folder' || listed.has(item.path)) return []
      listed.add(item.path)
      return [{ item: { kind: 'folder', path: item.path }, name: folderName(item.path), path: item.path }]
    })
  const answered = new Set(items.map(contextKey))
  const added = edits.flatMap(({ item }) => (answered.has(contextKey(item)) ? [] : [item]))
  const early = folders([...opened, ...added])
  const rows: ContextRow[] = [
    ...early,
    ...repositories.map(({ id, name, root }) => ({
      item: { kind: 'repository' as const, id },
      name,
      path: root ?? '',
    })),
    ...folders(items),
  ]
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  return rows
    .filter((row) => words.every((word) => `${row.name} ${row.path}`.toLowerCase().includes(word)))
    .sort((a, b) => +first.has(contextKey(b.item)) - +first.has(contextKey(a.item)))
}
