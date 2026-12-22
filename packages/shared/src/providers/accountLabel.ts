import type { AgentProvider } from '../types'
import {
  accountCustomName,
  accountName,
  maskEmail,
  providerAccountRows,
  unnamedLogin,
  type AccountLogin,
  type ProviderConfiguration,
} from '@ramu/shared/providers/providers'

/**
 * Where a login is named, which decides how much of it shows:
 *
 * - `mention`: a small inline mention (a transcript notice, the thread's details, a notification). It follows only the
 *   global "Show account names" setting and has no toggle of its own; hidden, it says nothing beyond the provider.
 *   A name the person gave a login shows hidden or not: it is what the login is called when emails are hidden.
 * - `usage`, `picker`: the Usage panel and the model & account picker, where the logins are the content. Each has its
 *   own eye toggle; hidden, a login keeps only its place ("Main login", "Login 2") so the rows still tell apart.
 * - `accounts`: Settings › Providers, where logins are managed. Always listed; hidden, a login keeps only its name or place.
 *
 * A name the person gave a login is the label for while names are hidden. While they show, the email is always shown
 * too ("Work · me@home.com"), and a login with no name of its own shows just its email.
 */
export type AccountPlace = 'mention' | 'usage' | 'picker' | 'accounts'

/** The global setting's help, an English copy key, the same in both apps' Settings and in search. */
export const SHOW_ACCOUNT_NAMES_HELP =
  'Names provider logins by their email wherever a provider has more than one. Turn off before sharing your screen: emails are hidden, and a name you gave a login still shows. Usage, Accounts and the model picker each have an eye button to change just that place.'

/** The places with an eye toggle of their own, remembered per place on each device. */
export const ACCOUNT_TOGGLE_PLACES = ['usage', 'picker', 'accounts'] as const satisfies readonly AccountPlace[]
export type AccountTogglePlace = (typeof ACCOUNT_TOGGLE_PLACES)[number]

/**
 * The words on a place's toggle: `text` is the short visible label (the action it will take), `full` the longer
 * aria-label and tooltip. Both are keys of the language tables.
 */
export const accountNamesToggleText = (shown: boolean) =>
  shown
    ? ({ text: 'Hide account', full: 'Hide account names' } as const)
    : ({ text: 'Show account', full: 'Show account names' } as const)

/** Whether a place shows names: its own remembered choice, else the global setting. */
export const accountPlaceShown = (global: boolean, remembered: boolean | undefined) => remembered ?? global

/** Whether a provider has more than one login, the only case where a login is worth naming outside its settings. */
export const severalLogins = (config: ProviderConfiguration | undefined, provider: AgentProvider) =>
  providerAccountRows(config, provider).length > 1

/**
 * A login's default display name from its place in the provider's list ("Main login", "Login 2", or "API key" /
 * "API key 2" when billed by key). Used in Settings › Providers and whenever account names are hidden.
 */
export function defaultLoginName(
  config: ProviderConfiguration | undefined,
  provider: AgentProvider,
  accountId: string | undefined,
  say: (text: string, values?: Record<string, string | number>) => string,
  apiKey = false,
): string {
  const id = accountId || 'default'
  if (id === 'default') return unnamedLogin({ fallback: 'default' }, say, apiKey)
  const number = (config?.[provider]?.accounts ?? []).findIndex((account) => account.id === id) + 2
  return unnamedLogin({ fallback: 'numbered', number }, say, apiKey)
}

/**
 * The one way every screen names a provider login, or null where only the provider should show: with a single login
 * there is nothing to tell apart, and a hidden mention leaves the login out. See `AccountPlace` for each place's rules.
 * `say` is the app's translator.
 */
export function accountLabel({
  config,
  provider,
  accountId,
  login,
  shown,
  place,
  say,
}: {
  config: ProviderConfiguration | undefined
  provider: AgentProvider
  accountId: string | undefined
  login?: AccountLogin
  /** The place's eye toggle, or the global setting for a mention. */
  shown: boolean
  place: AccountPlace
  say: (text: string, values?: Record<string, string | number>) => string
}): string | null {
  const id = accountId || 'default'
  if (place !== 'accounts' && !severalLogins(config, provider)) return null
  const custom = accountCustomName(config, provider, id)
  if (shown) {
    // The name is how the login reads while hidden; with names showing, the email is always there too.
    if (!custom || !login?.email) return accountName(config, provider, id, login, say)
    return `${custom} · ${login.email}${login.apiKey ? ` · ${say('API key')}` : ''}`
  }
  // Hidden: only a name the person gave, else the login's place; never its email.
  if (custom) return accountName(config, provider, id, login, say, false)
  if (place === 'mention') return null
  return defaultLoginName(config, provider, id, say, login?.apiKey)
}

/** Text a provider reports about a login (such as "Logged in as me@home.com") with each email in it masked. */
export const maskEmailsIn = (text: string) => text.replace(/[^\s@()<>,;:"']+@[^\s@()<>,;:"']+/g, maskEmail)
