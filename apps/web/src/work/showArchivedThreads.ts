/** The event the shell opens the Archived threads page on, from Settings, the command menu or search. */
export const ARCHIVED_THREADS_EVENT = 'ramu:archived-threads'

/** Opens the Archived threads page over the window, wherever the person is. */
export function showArchivedThreads(): void {
  window.dispatchEvent(new Event(ARCHIVED_THREADS_EVENT))
}
