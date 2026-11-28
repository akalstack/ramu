/** What the saved profile holds besides the threads. */
export interface SavedParts {
  computers: unknown
  projects: unknown
  selected: unknown
  language: unknown
  outbox: unknown
}

/** Only these parts, so remembering the last save does not keep its transcripts in memory. */
export const savedParts = ({ computers, projects, selected, language, outbox }: SavedParts): SavedParts => ({
  computers,
  projects,
  selected,
  language,
  outbox,
})

/**
 * How long a pause in changes the profile waits for, in ms. It holds every transcript, so saving it is the phone's
 * heaviest work. A message on its way is saved promptly. A working thread pauses often (between tools, say) and its host
 * has every word of it, so that alone waits for a longer pause; leaving the app saves at once.
 */
export function profileSaveDelay(saved: SavedParts, now: SavedParts, working: boolean): number {
  if (saved.outbox !== now.outbox) return 250
  const threadsOnly =
    saved.computers === now.computers &&
    saved.projects === now.projects &&
    saved.selected === now.selected &&
    saved.language === now.language
  return threadsOnly && working ? 10_000 : 1500
}
