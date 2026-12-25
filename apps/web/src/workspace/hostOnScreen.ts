let bring: ((host: string) => void) | null = null

/** The shell that can switch hosts offers it here, for a store that opens a thread whose chat is another host's. */
export function setHostSwitch(next: ((host: string) => void) | null) {
  bring = next
}

/** Puts a host on screen as its store stands. */
export const bringOnScreen = (host: string) => bring?.(host)
