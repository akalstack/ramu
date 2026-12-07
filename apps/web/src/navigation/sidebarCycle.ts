// Next and Previous thread move through the list beside the open thread. A list other than Threads' own (Needs you)
// registers how to move through it while it is shown.
type Cycle = (delta: 1 | -1) => void

let current: Cycle | null = null

/** Registers the shown list's Next and Previous; returns the cleanup that removes it again. */
export function registerSidebarCycle(cycle: Cycle): () => void {
  current = cycle
  return () => {
    if (current === cycle) current = null
  }
}

/** Moves through the shown list when one is registered; false leaves it to the thread list. */
export function cycleSidebar(delta: 1 | -1): boolean {
  if (!current) return false
  current(delta)
  return true
}
