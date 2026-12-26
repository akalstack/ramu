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
