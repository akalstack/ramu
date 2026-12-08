import type { Computer } from '@ramu/shared/types'

/**
 * The hosts Ramu's chat switches between: the window's own host first, then every other paired host in its order. An
 * offline host stays, so its chat can show what it last knew, marked offline.
 */
export function ramuHosts(computers: readonly Computer[], own: string): Computer[] {
  return [
    ...computers.filter((computer) => computer.id === own),
    ...computers.filter((computer) => computer.id !== own),
  ]
}
