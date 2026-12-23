import { createContext } from 'react'

/**
 * Whether the reader has scrolled away from the transcript's end. A turn at work reads it so nothing folds under them;
 * it is heard rather than passed down, so scrolling away draws only the turns that act on it.
 */
export class ReaderPlace {
  private readonly listeners = new Set<() => void>()
  constructor(public away: boolean) {}
  set(away: boolean) {
    if (this.away === away) return
    this.away = away
    for (const listener of this.listeners) listener()
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
}

/** The reader's place in the transcript a turn is drawn in; null outside one. */
export const TranscriptReader = createContext<ReaderPlace | null>(null)
