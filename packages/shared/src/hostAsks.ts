import type { ChannelKind } from '@ramu/shared/types/channels'
import type { AgentProvider } from '@ramu/shared/types'
import { CHANNEL_APP_NAMES } from '@ramu/shared/types/channels'
import { providerName } from '@ramu/shared/providers/providers'

/** A chat app or an AI provider login the person had working on a host, signed out until they sign in again. */
export type HostSignIn =
  | { kind: 'chat-app'; id: string; app: ChannelKind }
  /** `threads` are the ones that stopped for nothing else, so they take no row of their own. */
  | { kind: 'provider'; provider: AgentProvider; accountId: string; threads: string[] }

/** A device, or another host for its agents, that waits for the person to let it in. Its code is shown only where they do. */
export interface HostPairAsk {
  id: string
  name: string
  kind?: 'host'
}

export const signInId = (signIn: HostSignIn): string =>
  signIn.kind === 'chat-app' ? `chat-app:${signIn.id}` : `provider:${signIn.provider}:${signIn.accountId}`

type Say = (text: string, values?: Record<string, string | number>) => string

/** What a sign-in row says: what is signed out, where, and what that stops. */
export function signInText(signIn: HostSignIn, host: string, say: Say): { title: string; detail: string } {
  const name = signIn.kind === 'chat-app' ? CHANNEL_APP_NAMES[signIn.app] : providerName(signIn.provider)
  return {
    title: say('{0} is signed out on {1}', { 0: name, 1: host }),
    detail:
      signIn.kind === 'chat-app'
        ? say('Messages are not answered')
        : signIn.threads.length === 1
          ? say('1 thread stopped')
          : say('{0} threads stopped', { 0: signIn.threads.length }),
  }
}

export function pairAskText(ask: HostPairAsk, host: string, say: Say): { title: string; detail: string } {
  const name = ask.name || say('A device')
  return ask.kind === 'host'
    ? {
        title: say('{0} wants its agents to work on {1}', { 0: name, 1: host }),
        detail: say('Compare its number first'),
      }
    : { title: say('{0} wants to connect to {1}', { 0: name, 1: host }), detail: say('Compare its number first') }
}
