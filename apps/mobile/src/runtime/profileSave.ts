/** What the saved profile holds besides the threads. */
export interface SavedParts {
  computers: unknown
  projects: unknown
  selected: unknown
  language: unknown
  /** New threads not on their host yet, which only the profile holds. */
  starting: string
}

interface Profile extends Omit<SavedParts, 'starting'> {
  outbox: readonly { id: string; kind: string; state?: string }[]
}

/** Only these parts, so remembering the last save does not keep its transcripts in memory. */
export const savedParts = ({ computers, projects, selected, language, outbox }: Profile): SavedParts => ({
  computers,
  projects,
  selected,
  language,
  starting: outbox
    .filter((item) => item.kind === 'chat')
    .map((item) => `${item.id}:${item.state ?? ''}`)
    .join(),
})

/**
 * How long a pause in changes the profile waits for, in ms. It holds every transcript, so saving it is the phone's
 * heaviest work. Messages on their way have a small file of their own and never cause it; a new thread is saved
 * promptly, since nothing else holds it yet. A working thread pauses often (between tools, say) and its host has every
 * word of it, so that alone waits for a longer pause; leaving the app saves at once.
 */
export function profileSaveDelay(saved: SavedParts, now: SavedParts, working: boolean): number {
  if (saved.starting !== now.starting) return 250
  const threadsOnly =
    saved.computers === now.computers &&
    saved.projects === now.projects &&
    saved.selected === now.selected &&
    saved.language === now.language
  return threadsOnly && working ? 10_000 : 1500
}

interface SavedRow {
  kind: string
  images?: readonly { uri: string }[]
}

/**
 * Threads as they are saved: without the pictures tools returned as data. A long thread's screenshots are many times
 * the size of everything else in it, and its host gives them back when the thread is next read.
 */
export function withoutToolPictures<T extends { items?: readonly SavedRow[] }>(chats: readonly T[]): T[] {
  const inline = (image: { uri: string }) => image.uri.startsWith('data:')
  return chats.map((chat) =>
    chat.items?.some((row) => row.kind === 'tool' && row.images?.some(inline))
      ? {
          ...chat,
          items: chat.items.map((row) =>
            row.kind === 'tool' && row.images?.some(inline)
              ? { ...row, images: row.images.filter((image) => !inline(image)) }
              : row,
          ),
        }
      : chat,
  )
}

/** Waiting messages as they come back: their own file when it can be read, and only for hosts still paired. */
export function savedOutbox<T extends { computerId: string }>(
  own: readonly T[] | null,
  profile: readonly T[],
  computers: readonly { id: string }[],
): T[] {
  return (own ?? profile).filter((item) => computers.some((computer) => computer.id === item.computerId))
}
