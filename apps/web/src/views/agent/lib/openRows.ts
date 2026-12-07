import { createContext, useCallback, useContext, useState } from 'react'

/**
 * Which disclosures of one conversation the reader opened or closed, by a name that outlives the row drawing them. The
 * transcript draws only the rows near the view and draws a row again as the thread updates, so a row's own state alone
 * was lost when it scrolled away or was redrawn, and a row just opened could shut again.
 */
export const OpenRows = createContext<Map<string, boolean> | null>(null)

/** A disclosure's open state, remembered for the conversation under `key`; unnamed, it lives in the row alone. */
export function useRememberedOpen(key: string | undefined, initial = false): [boolean, (open: boolean) => void] {
  const memory = useContext(OpenRows)
  const [open, setOpenHere] = useState(() => (key !== undefined ? memory?.get(key) : undefined) ?? initial)
  const setOpen = useCallback(
    (next: boolean) => {
      if (key !== undefined) memory?.set(key, next)
      setOpenHere(next)
    },
    [key, memory],
  )
  return [open, setOpen]
}
