import { useState, type ReactNode } from 'react'

/**
 * Builds a sheet or viewer the first time it opens and keeps it from then on, so a screen that offers many of them is
 * not held up by the ones nobody has asked for.
 */
export function OnceOpen({ open, children }: { open: boolean; children: () => ReactNode }) {
  const [opened, setOpened] = useState(open)
  if (open && !opened) setOpened(true)
  return open || opened ? children() : null
}
