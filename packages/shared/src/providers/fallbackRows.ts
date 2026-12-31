import type { AgentProvider, FallbackStep } from '../types'
import type { StartLine } from '../chat/startLimit'
import type { FallbackRowState, NoFallbackReason } from './routing'
import { providerAccountOrder, type AccountLogin, type ProviderConfiguration } from '@ramu/shared/providers/providers'

/** The longest fallback order the host stores. */
export const MAX_FALLBACKS = 10

type Row = Pick<FallbackStep, 'id' | 'provider' | 'model' | 'accountId'>

/** Whether another row already pairs this model with this login: the only thing that makes a row a duplicate. */
export const isDuplicateRow = (chain: readonly Row[], row: Row): boolean =>
  chain.some(
    (other) =>
      other.id !== row.id &&
      other.provider === row.provider &&
      other.model === row.model &&
      other.accountId === row.accountId,
  )

/**
 * The login a row takes: the one it has or none, else the first of the provider's logins that no other row pairs with
 * its model. Null when every choice is taken.
 */
export function withFreeLogin<Step extends Row>(
  chain: readonly Row[],
  row: Step,
  config: ProviderConfiguration | undefined,
): Step | null {
  const logins = providerAccountOrder(config, row.provider)
  const kept = row.accountId && logins.includes(row.accountId) ? row.accountId : undefined
  const { accountId: _account, ...unnamed } = row
  const choices = [kept, undefined, ...(logins.length > 1 ? logins : [])]
  for (const accountId of choices) {
    const next = (accountId ? { ...unnamed, accountId } : unnamed) as Step
    if (!isDuplicateRow(chain, next)) return next
  }
  return null
}

/** The row Add fallback appends: the first model not listed yet, else the first model with a login left to pair. */
export function nextFallbackRow<Step extends Row>(
  chain: readonly Row[],
  candidates: readonly Step[],
  config: ProviderConfiguration | undefined,
): Step | null {
  if (chain.length >= MAX_FALLBACKS) return null
  const listed = (step: Step) => chain.some((row) => row.provider === step.provider && row.model === step.model)
  for (const step of [...candidates.filter((entry) => !listed(entry)), ...candidates]) {
    const next = withFreeLogin(chain, step, config)
    if (next) return next
  }
  return null
}

/** Why a row that names a login is passed over at a limit, or null when Ramu may move a thread onto it. */
export function rowLoginProblem(
  config: ProviderConfiguration | undefined,
  provider: AgentProvider,
  accountId: string | undefined,
  login: AccountLogin | undefined,
): 'off' | 'subscription' | null {
  if (!accountId) return null
  const logins = providerAccountOrder(config, provider)
  if (!logins.includes(accountId)) return 'off'
  return accountId === logins[0] || login?.apiKey ? null : 'subscription'
}

export const ROW_LOGIN_PROBLEMS = {
  off: 'This login is off or removed, so the row is skipped.',
  subscription: 'Skipped at a limit: Ramu never switches to another subscription on its own.',
} as const

const NO_FALLBACK: Record<NoFallbackReason, string> = {
  wait: 'Set to wait instead of switching models.',
  stop: 'Set to stop instead of switching models.',
  empty: 'No other fallback model is listed.',
  limited: 'No fallback model has room.',
  refused: 'No fallback model could take over.',
  subscription: 'The fallback is another subscription login, which Ramu never takes on its own.',
  'signed-out': 'The fallback login is signed out.',
  off: 'The fallback login is off.',
  unavailable: 'The fallback model is not available on this host.',
  'not-allowed': 'No fallback model is allowed for started threads.',
  'asks-only': 'This thread answers someone who can only ask, so it stays on Claude Code.',
  mixed: 'No fallback model can be used now.',
}

/** Why a chat or thread waits at its limit instead of moving on, as one short sentence to translate. */
export const noFallbackText = (reason: NoFallbackReason): string => NO_FALLBACK[reason] ?? NO_FALLBACK.mixed

/** What a row of the fallback order can do now; `until` is its reset in the reader's words. */
export function fallbackRowLine(row: FallbackRowState, until: string | null): StartLine {
  if (row.state === 'limited') {
    if (row.near) return until ? { text: 'Near its limit until {0}', values: { 0: until } } : { text: 'Near its limit' }
    return until ? { text: 'At its limit until {0}', values: { 0: until } } : { text: 'At its limit' }
  }
  if (row.state === 'off') return { text: 'Login off, skipped' }
  if (row.state === 'signed-out') return { text: 'Signed out, skipped' }
  if (row.state === 'subscription') return { text: 'Skipped at a limit' }
  if (row.state === 'unavailable') return { text: 'Not available on this host, skipped' }
  return { text: 'Ready' }
}
