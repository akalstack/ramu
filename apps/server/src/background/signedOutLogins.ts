import type { HostSignIn } from '@ramu/shared/hostAsks'
import type { AgentProvider, AgentSessionInfo, AppPreferences } from '@ramu/shared/types'
import { agentErrorView } from '@ramu/shared/chat/agentErrorView'
import { AGENT_PROVIDERS, providerAccountOrder, providerEnabled } from '@ramu/shared/providers/providers'
import type { Db } from '../db'

/** When each login (`provider:account`) last changed: signed in, given a key, or on another account. */
export const LOGIN_SEEN_KEY = 'login-changes'

const SIGN_IN = agentErrorView('not signed in').title
/** Read by every connected app every few seconds; a sign-in that ended can wait that long to be told. */
const KEPT_MS = 10_000

export interface SignedOutSources {
  db: Db
  session(taskId: string): Pick<AgentSessionInfo, 'id' | 'provider' | 'settings'> | undefined
  failure(sessionId: string): { text: string; at: number } | null
  changedAt(login: string): number
  /** Logins a check of their own found signed out. */
  signedOut(): ReadonlySet<string>
  /** Logins last seen signed in. */
  signedIn(): ReadonlySet<string>
  preferences(): Pick<AppPreferences, 'providerBinaries' | 'fallback'>
  now?: () => number
}

/**
 * Logins the person's work needs that no longer let it in, each with the open threads that stopped on it. Only a
 * provider's own refusal in a thread counts: a login nobody uses, one turned off and a connection that failed say
 * nothing. One is left out while another login of its provider, or a model to fall back to, can carry the work.
 */
export function signedOutLogins(sources: SignedOutSources): () => HostSignIn[] {
  const { db, now = Date.now } = sources
  let kept: { at: number; found: HostSignIn[] } | null = null
  const read = (): HostSignIn[] => {
    const failed = db
      .prepare("SELECT id FROM tasks WHERE status = 'failed' AND done_at IS NULL AND archived_at IS NULL")
      .all() as { id: string }[]
    if (!failed.length) return []
    const { providerBinaries, fallback } = sources.preferences()
    const out = sources.signedOut()
    const signedIn = sources.signedIn()
    const carries = (provider: AgentProvider) =>
      providerEnabled(providerBinaries, provider) &&
      providerAccountOrder(providerBinaries, provider).some((id) => signedIn.has(`${provider}:${id}`))
    const worked = db.prepare(
      'SELECT 1 FROM turn_costs WHERE at > ? AND provider = ? AND account_id = ? AND output > 0 LIMIT 1',
    )
    const stopped = new Map<string, Extract<HostSignIn, { kind: 'provider' }>>()
    for (const { id } of failed) {
      const session = sources.session(id)
      const failure = session && sources.failure(session.id)
      if (!session || !failure || agentErrorView(failure.text).title !== SIGN_IN) continue
      const provider: AgentProvider = session.provider
      const accountId = session.settings.accountId ?? 'default'
      const login = `${provider}:${accountId}`
      const on = providerAccountOrder(providerBinaries, provider)
      if (!on.includes(accountId) || !providerEnabled(providerBinaries, provider)) continue
      if (!out.has(login) && (sources.changedAt(login) > failure.at || worked.get(failure.at, provider, accountId)))
        continue
      if (on.some((other) => other !== accountId && signedIn.has(`${provider}:${other}`))) continue
      const next = fallback.order?.map((step) => step.provider) ?? AGENT_PROVIDERS
      if (session.settings.autoFallback && next.some((other) => other !== provider && carries(other))) continue
      const known = stopped.get(login)
      if (known) known.threads.push(id)
      else stopped.set(login, { kind: 'provider', provider, accountId, threads: [id] })
    }
    return [...stopped.values()]
  }
  return () => {
    if (!kept || now() - kept.at >= KEPT_MS) kept = { at: now(), found: read() }
    return kept.found
  }
}
