import type { Computer } from '@ramu/shared/types'

/**
 * The hosts the sidebar's thread list groups by, in the order the person dragged them into (`order`, host IDs). Without one, the window's
 * own host comes first, then every other paired host in its order. A host the order doesn't name yet (newly paired)
 * goes at the end. An offline host stays, so its threads show what it last knew, marked offline.
 */
export function ramuHosts(computers: readonly Computer[], own: string, order: readonly string[] = []): Computer[] {
  const byDefault = [
    ...computers.filter((computer) => computer.id === own),
    ...computers.filter((computer) => computer.id !== own),
  ]
  const place = (computer: Computer) => {
    const index = order.indexOf(computer.id)
    return index === -1 ? order.length : index
  }
  // A stable sort keeps the default order among the hosts the saved order doesn't name.
  return byDefault.sort((a, b) => place(a) - place(b))
}

/** The host order after dragging `moved` onto `over`'s place. */
export function moveHost(hosts: readonly string[], moved: string, over: string): string[] {
  const from = hosts.indexOf(moved)
  const to = hosts.indexOf(over)
  if (from === -1 || to === -1 || from === to) return [...hosts]
  const next = hosts.filter((id) => id !== moved)
  next.splice(to, 0, moved)
  return next
}
