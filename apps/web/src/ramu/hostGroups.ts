import type { Computer } from '@ramu/shared/types'

/**
 * The hosts Ramu's list groups its chats under: every connected one, the window's own host first and the one on screen
 * always (it may still be connecting). A host that is offline or unreachable has nothing to open, so it is left out.
 */
export function ramuHosts(computers: readonly Computer[], own: string, shown: string): Computer[] {
  const listed = computers.filter((computer) => computer.status === 'connected' || computer.id === shown)
  return [...listed.filter((computer) => computer.id === own), ...listed.filter((computer) => computer.id !== own)]
}

/**
 * A host group's open state lives in the sidebar's collapsed list, which only records closed keys. Its two markers keep
 * the person's own choice either way; with neither, the default applies.
 */
export const hostGroupKeys = (host: string) => ({
  closed: `ramu:host:${host}:closed`,
  opened: `ramu:host:${host}:opened`,
})

/**
 * Whether a host's group is open: as the person last left it, else open for the host on screen and for any host with
 * something that needs the person, so a quiet host stays out of the way.
 */
export function hostGroupOpen(
  collapsed: readonly string[],
  host: string,
  { shown, needsYou }: { shown: boolean; needsYou: boolean },
): boolean {
  const keys = hostGroupKeys(host)
  if (collapsed.includes(keys.opened)) return true
  if (collapsed.includes(keys.closed)) return false
  return shown || needsYou
}
