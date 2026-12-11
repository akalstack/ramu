/**
 * Opens Settings → Memory on one note, from a chip in a thread. Settings mounts the memory list only once it opens, so the
 * note waits here until the list takes it; a list already on screen hears about it at once.
 */
let pending: string | null = null
const listeners = new Set<(id: string) => void>()

export function openMemoryNote(host: string, id: string): void {
  pending = id
  listeners.forEach((listener) => listener(id))
  window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'memory', host } }))
}

/** The note a chip asked to show, once: the list that takes it shows it and nothing else does. */
export function takeMemoryNote(): string | null {
  const id = pending
  pending = null
  return id
}

export function onMemoryNote(listener: (id: string) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
