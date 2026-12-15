import type { AgentProvider } from '../types'
import { PROJECT_TILE_COLORS, stableHash } from '../projectIcon'
import {
  accountCustomName,
  providerAccountOrder,
  providerAccountRows,
  startingAccountId,
  type AccountLogin,
  type ProviderConfiguration,
} from './providers'

/**
 * The login a thread on `accountId` runs on, for showing which one it is, or null while the provider has a single login
 * on: then there is nothing to tell apart. A login turned off since gives way to the one the thread moves to.
 */
export function threadLogin(
  config: ProviderConfiguration | undefined,
  provider: AgentProvider,
  accountId: string | undefined,
): string | null {
  const order = providerAccountOrder(config, provider)
  if (order.length < 2) return null
  const running = startingAccountId(config, provider, accountId)
  return order.includes(running) ? running : order[0]!
}

/** A login's small round mark: a letter or number on one of the project tiles' colors. */
export interface LoginBadge {
  letter: string
  /** An entry of `PROJECT_TILE_COLORS`. */
  color: number
}

// The palette's last entry is its neutral gray, which would read as "no login" beside the others.
const BADGE_COLORS = PROJECT_TILE_COLORS.length - 1

/**
 * Each login's color: its own id's, so a login keeps its color when others are reordered or renamed, moved along to the
 * next free one where two of the provider's logins would share a color.
 */
function badgeColor(config: ProviderConfiguration | undefined, provider: AgentProvider, id: string): number {
  const ids = [...new Set([...providerAccountRows(config, provider), id])].sort()
  const taken = new Set<number>()
  for (const login of ids) {
    let color = stableHash(`${provider}:${login}`) % BADGE_COLORS
    for (let tries = 0; taken.has(color) && tries < BADGE_COLORS; tries++) color = (color + 1) % BADGE_COLORS
    if (login === id) return color
    taken.add(color)
  }
  return 0
}

/**
 * The badge for login `id`: the first letter of the name the person gave it, else of its email while account names
 * show, else its place as the picker numbers it ("Main login" is 1, "Login 2" is 2), so a shared screen shows no more
 * than the picker's own hidden names do.
 */
export function loginBadge(
  config: ProviderConfiguration | undefined,
  provider: AgentProvider,
  id: string,
  login: AccountLogin | undefined,
  shown: boolean,
): LoginBadge {
  const name = accountCustomName(config, provider, id) ?? (shown ? login?.email?.trim() : undefined)
  const first = name ? Array.from(name)[0] : undefined
  const place = id === 'default' ? 1 : (config?.[provider]?.accounts ?? []).findIndex((a) => a.id === id) + 2
  return {
    letter: first ? first.toLocaleUpperCase() : String(Math.max(place, 1)),
    color: badgeColor(config, provider, id),
  }
}
