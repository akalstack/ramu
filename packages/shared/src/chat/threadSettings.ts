import type { AgentSettings } from '../types'

/**
 * What a thread runs on, read the same way by every surface (header, message box, pickers, details, rows, cards):
 * its agent's own settings once it has one; before that, what it starts on, from the freshest of the parked start,
 * the host's pending start and the thread list. Null when none of them is known yet, so a surface shows nothing
 * rather than the default provider.
 */
export function threadSettings(sources: {
  session?: AgentSettings | null
  parked?: AgentSettings | null
  pending?: AgentSettings | null
  listed?: AgentSettings | null
}): AgentSettings | null {
  return sources.session ?? sources.parked ?? sources.pending ?? sources.listed ?? null
}

/**
 * Whether the thread's login is decided. A thread that has not started and names no login gets one when it starts
 * (the project's identity, or the next login that is on), so it reads "chosen when it starts", never as the default
 * login, which may belong to another provider.
 */
export function loginDecided(settings: Pick<AgentSettings, 'accountId'>, started: boolean): boolean {
  return started || !!settings.accountId
}

/**
 * The login a usage list marks for a thread: its own once decided; before that its provider only (`null`), so no
 * login of the provider is marked as the one it uses.
 */
export function chosenLogin(
  settings: Pick<AgentSettings, 'provider' | 'accountId'>,
  started: boolean,
): { provider: AgentSettings['provider']; accountId?: string | null } {
  if (!loginDecided(settings, started)) return { provider: settings.provider, accountId: null }
  return { provider: settings.provider, ...(settings.accountId ? { accountId: settings.accountId } : {}) }
}
