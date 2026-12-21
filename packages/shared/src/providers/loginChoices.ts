import { translate, type Language } from '../i18n'
import type { AgentProvider, UsageReading } from '../types'
import { rowLoginProblem, ROW_LOGIN_PROBLEMS } from './fallbackRows'
import { limitResetText, loginUsage, loginUsageLine } from './loginUsage'
import {
  isLoginEnabled,
  providerAccountOrder,
  providerAccountRows,
  type AccountLogin,
  type ProviderConfiguration,
} from './providers'

/** The first choice of every login picker, and what a model saved without an `accountId` means. */
export const ANY_LOGIN = 'Any login, chosen by Ramu'
export const ANY_LOGIN_HELP =
  'Keeps a chat’s own login, else takes the first in your Providers order. At a limit it moves only to an API-key login, never to another subscription.'

export interface LoginChoice {
  /** Empty for any login: the setting then stores no `accountId`. */
  id: string
  state: 'any' | 'ready' | 'limited' | 'signed-out' | 'off' | 'removed'
  label: string
  /** The line under it: what any login does, or how much room this one has. */
  note?: string
  disabled?: boolean
}

export interface LoginChoices {
  choices: LoginChoice[]
  /** The chosen login's id, empty for any login. */
  selected: string
  /** Why the chosen login is not used as it stands. */
  problem?: string
}

/**
 * The choices of a login picker wherever a model with a login is set up: any login first, then each login with how it
 * stands. Null while the provider has a single login on, since there is nothing to choose, unless the setting still
 * names one that is gone.
 */
export function loginChoices({
  config,
  provider,
  model,
  accountId,
  logins = {},
  readings,
  name,
  language,
  taken,
  now = Date.now(),
}: {
  config: ProviderConfiguration | undefined
  provider: AgentProvider
  model: string
  accountId: string | undefined
  /** The provider's logins as the host last read them. */
  logins?: Readonly<Record<string, AccountLogin>>
  readings: readonly UsageReading[]
  /** Names a login as the "Show account names" setting allows. */
  name: (accountId: string) => string
  language: Language
  /**
   * For a row of the fallback order: whether another row already pairs the model with this login (undefined for any).
   * A row whose login cannot take over is skipped, where anything else falls back to any login.
   */
  taken?: (accountId: string | undefined) => boolean
  now?: number
}): LoginChoices | null {
  const say = (text: string, values?: Record<string, string>) => translate(language, text, values)
  const on = providerAccountOrder(config, provider)
  const gone = !!accountId && !on.includes(accountId)
  if (on.length < 2 && !gone) return null
  const known = providerAccountRows(config, provider)
  const stateOf = (id: string): Pick<LoginChoice, 'state' | 'note'> => {
    if (!isLoginEnabled(config, provider, id)) return { state: 'off', note: say('Off') }
    if (logins[id]?.signedOut) return { state: 'signed-out', note: say('Signed out') }
    const usage = loginUsage(readings, provider, id, model, now)
    if (!usage?.limited) return { state: 'ready', note: loginUsageLine(usage, language, now) }
    const until = limitResetText(usage.reading, language, now)
    return { state: 'limited', note: until ? say('At its limit until {0}', { 0: until }) : say('At its limit') }
  }
  const choices: LoginChoice[] = [
    { id: '', state: 'any', label: say(ANY_LOGIN), note: say(ANY_LOGIN_HELP), disabled: !!taken?.(undefined) },
    ...known.map((id) => {
      const { state, note } = stateOf(id)
      return { id, label: name(id), state, note, disabled: id !== accountId && (state === 'off' || !!taken?.(id)) }
    }),
  ]
  if (accountId && !known.includes(accountId))
    choices.push({ id: accountId, state: 'removed', label: say('Removed login'), note: say('No longer on this host') })
  const rowProblem = taken ? rowLoginProblem(config, provider, accountId, logins[accountId ?? '']) : null
  const problem = rowProblem
    ? ROW_LOGIN_PROBLEMS[rowProblem]
    : gone
      ? 'This login is off or removed, so Ramu uses any login.'
      : undefined
  return { choices, selected: accountId ?? '', ...(problem ? { problem: say(problem) } : {}) }
}
