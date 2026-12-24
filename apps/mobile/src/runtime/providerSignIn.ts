import { API_KEY_ISSUERS, MAX_API_KEY_LENGTH, PROVIDER_KEY_VARIABLES } from '@ramu/shared/providers/apiKeys'
import { providerName } from '@ramu/shared/providers/providers'
import type { AntigravitySignIn } from '@ramu/shared/providers/environment'
import type { AgentProvider } from '@ramu/shared/types'

/**
 * How a login signs in from the phone: `terminal` runs the provider's own login command in a terminal on the host (it
 * shows a link and a code the phone's browser can finish); `antigravity` chooses a method on the phone and finishes a
 * browser sign-in with the code Google shows; `grok-build` chooses between Grok Build's own `grok` command, in a terminal, and an
 * API key, since its browser sign-in opens on the host itself; `api-key` only takes a key.
 */
export type PhoneSignIn = 'terminal' | 'antigravity' | 'grok-build' | 'api-key' | null

const TERMINAL = new Set<AgentProvider>(['claude-code', 'codex', 'opencode'])

export function phoneSignInOf(provider: AgentProvider): PhoneSignIn {
  if (TERMINAL.has(provider)) return 'terminal'
  if (provider === 'antigravity') return 'antigravity'
  if (provider === 'cursor') return 'grok-build'
  return keyChoices(provider).length ? 'api-key' : null
}

/** The variables a login's key can go in, first one preselected, each named for who issues it. */
export const keyChoices = (provider: AgentProvider) =>
  PROVIDER_KEY_VARIABLES[provider].map((variable) => ({
    variable,
    issuer: API_KEY_ISSUERS[variable] ?? providerName(provider),
  }))

/** A key to save, trimmed, or the reason it cannot be: the host takes at most 512 characters. */
export function apiKeyInput(key: string): { key: string } | { problem: string } {
  const trimmed = key.trim()
  if (!trimmed) return { problem: 'Enter the API key.' }
  if (trimmed.length > MAX_API_KEY_LENGTH) return { problem: 'This key is too long.' }
  return { key: trimmed }
}

/** The code Google's page shows, trimmed; null while there is none or it is longer than the host accepts. */
export function signInCode(code: string): string | null {
  const trimmed = code.trim()
  return trimmed && trimmed.length <= 16_384 ? trimmed : null
}

type Invoke = (computerId: string, method: string, ...args: unknown[]) => Promise<unknown>

/**
 * Starts an Antigravity sign-in on the host. It is either done (an API key or a Google Cloud project), or it waits for
 * the code the returned page shows, which `providers.completeSignIn` then takes.
 */
export async function startAntigravity(
  invoke: Invoke,
  computerId: string,
  accountId: string,
  input: AntigravitySignIn,
): Promise<{ kind: 'done' } | { kind: 'code'; url: string }> {
  const started = await invoke(computerId, 'providers.signIn', 'antigravity', accountId, {
    method: input.method,
    ...(input.apiKey?.trim() ? { apiKey: input.apiKey.trim() } : {}),
    ...(input.gcpProject?.trim() ? { gcpProject: input.gcpProject.trim() } : {}),
    ...(input.gcpLocation?.trim() ? { gcpLocation: input.gcpLocation.trim() } : {}),
  })
  const url = started && typeof started === 'object' && 'url' in started ? (started as { url: unknown }).url : null
  // Only a web page is opened; anything else would hand the system an app link the host chose.
  if (typeof url === 'string' && /^https:\/\//i.test(url)) return { kind: 'code', url }
  return { kind: 'done' }
}
