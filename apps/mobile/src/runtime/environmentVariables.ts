import {
  environmentProblem,
  MAX_ENVIRONMENT_VARIABLES,
  type EnvironmentScope,
  type EnvironmentVariable,
  type ProviderEnvironmentValues,
} from '@ramu/shared/providers/environment'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import type { AgentProvider } from '@ramu/shared/types'

/**
 * The scopes to offer: All providers, then each provider that is on or still has variables, so nothing saved is hidden
 * when its provider is turned off.
 */
export function environmentScopes(
  values: ProviderEnvironmentValues,
  enabled: (provider: AgentProvider) => boolean,
): EnvironmentScope[] {
  return ['global', ...AGENT_PROVIDERS.filter((provider) => enabled(provider) || (values[provider] ?? []).length > 0)]
}

/**
 * The variables with one added (`at` null) or replaced at `at`. Names are trimmed; a value is kept exactly as typed,
 * since leading spaces or quotes can be part of it.
 */
export function putVariable(
  values: ProviderEnvironmentValues,
  scope: EnvironmentScope,
  at: number | null,
  variable: EnvironmentVariable,
): ProviderEnvironmentValues {
  const rows = values[scope] ?? []
  const entry = { key: variable.key.trim(), value: variable.value }
  const next = at === null || at >= rows.length ? [...rows, entry] : rows.map((row, i) => (i === at ? entry : row))
  return { ...values, [scope]: next }
}

/** The variables without the one at `at`; a scope left empty is dropped. */
export function removeVariable(
  values: ProviderEnvironmentValues,
  scope: EnvironmentScope,
  at: number,
): ProviderEnvironmentValues {
  const rows = (values[scope] ?? []).filter((_, i) => i !== at)
  const next = { ...values }
  if (rows.length) next[scope] = rows
  else delete next[scope]
  return next
}

/**
 * What stops this variable from saving at `at` (null for a new one), as an English copy key, or null. Uses the same
 * rules as the desktop and the host: a valid name, not `RAMU_`, not used twice in its scope, and the host's
 * per-scope limit (its `{0}` is `MAX_ENVIRONMENT_VARIABLES`).
 */
export function variableProblem(
  values: ProviderEnvironmentValues,
  scope: EnvironmentScope,
  at: number | null,
  variable: EnvironmentVariable,
): string | null {
  const next = putVariable(values, scope, at, variable)
  const rows = next[scope] ?? []
  const index = at === null || at >= (values[scope] ?? []).length ? rows.length - 1 : at
  const problem = environmentProblem(rows[index]!, rows)
  if (problem) return problem
  return rows.length > MAX_ENVIRONMENT_VARIABLES ? 'Use at most {0} variables per provider' : null
}

/** A value hidden by dots of a fixed length, so its length is not given away; an empty value shows as empty. */
export const maskedValue = (value: string) => (value ? '••••••••' : '')
