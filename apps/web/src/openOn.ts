const OPEN_ON_KEY = 'ramu.open-on'

/**
 * What Ramu shows when it starts: the section and thread on screen when it last closed (the default, since every
 * section keeps its place), or Threads with the thread that was open there.
 */
export type OpenOn = 'last' | 'threads'

/** Kept on this device: where a window starts is about the person at this screen, not the host. */
export const openOn = (): OpenOn => {
  const saved = localStorage.getItem(OPEN_ON_KEY)
  // A device that chose Ramu's chat, which threads replaced, starts on Threads.
  return saved === 'threads' || saved === 'ramu' ? 'threads' : 'last'
}

export function setOpenOn(value: OpenOn) {
  if (value === 'last') localStorage.removeItem(OPEN_ON_KEY)
  else localStorage.setItem(OPEN_ON_KEY, value)
}
