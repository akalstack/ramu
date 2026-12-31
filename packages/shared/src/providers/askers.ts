// Which providers may run a thread that answers someone who may only ask in a chat app, and what is said about it.
import type { AgentProvider } from '../types'

/** Providers whose tools the host can take away and whose every call it can judge; no other runs such a thread. */
export const ASKER_PROVIDERS: ReadonlySet<AgentProvider> = new Set<AgentProvider>(['claude-code'])

/** Why such a thread is offered no other provider, and waits for its own at a usage limit instead of moving on. */
export const ASKER_STAYS = 'This thread answers someone who can only ask, so it stays on Claude Code.'

/** Why such a thread does not run on a provider that cannot hold the limit. */
export const ASKER_PROVIDER_REFUSED =
  'Threads that answer people who can only ask run on Claude Code, where Ramu can hold them to what they may reach. Switch this thread back to Claude Code to go on.'

/** What such a thread offers once it is on another provider: trying again there can only fail. */
export const SWITCH_BACK = 'Switch back to Claude Code'

/** Whether a failure or a wait is that of such a thread on a provider that cannot hold the limit. */
export const askerLeft = (provider: AgentProvider | undefined, reason: string | undefined): boolean =>
  !!provider && !ASKER_PROVIDERS.has(provider) && !!reason?.startsWith(ASKER_STAYS)
