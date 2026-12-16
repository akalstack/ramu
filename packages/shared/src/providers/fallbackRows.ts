import type { AgentProvider, FallbackStep } from '../types'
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
