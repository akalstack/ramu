import { threadSettings } from '@ramu/shared/chat/threadSettings'
import type { AgentSettings, ParkedThread, PendingThreadStart } from '@ramu/shared/types'
import type { Chat } from './types'

/**
 * A chat's provider, model, effort and settings, all from one read of what it runs on. Unknown (a thread an older host
 * lists before its agent starts) keeps no settings, so no surface names a provider or login for it; `provider` is
 * only the type's placeholder then and nothing shows it.
 */
export function chatSettings(settings: AgentSettings | null): Pick<Chat, 'provider' | 'model' | 'effort' | 'settings'> {
  if (!settings) return { provider: 'claude-code', model: '', effort: '', settings: undefined }
  return { provider: settings.provider, model: settings.model, effort: settings.effort ?? '', settings }
}

/**
 * The chat as the thread screen shows it: with what a thread that has not started yet starts on, from its parked start
 * or the host's pending start, which are fresher than the list. Every part of the screen reads this one.
 */
export function shownChat<C extends Chat>(
  chat: C,
  parked: ParkedThread | null | undefined,
  pending: PendingThreadStart | null | undefined,
): C {
  if (chat.sessionId) return chat
  const settings = threadSettings({ parked: parked?.settings, pending: pending?.settings, listed: chat.settings })
  return settings === (chat.settings ?? null) ? chat : { ...chat, ...chatSettings(settings) }
}

/** The provider a chat runs on, or null while no one has said yet, so a mark is left out rather than wrong. */
export function knownProvider(chat: Pick<Chat, 'provider' | 'sessionId' | 'settings'>) {
  return chat.sessionId || chat.settings ? chat.provider : null
}

/** A chat as the shared card helpers read its agents: without the placeholder provider of a chat no one described yet. */
export function cardTask(chat: Chat | undefined) {
  if (!chat) return undefined
  const provider = knownProvider(chat)
  return {
    ...(chat.providers ? { providers: chat.providers } : {}),
    ...(provider ? { provider } : {}),
    ...(chat.startSettings ? { startSettings: chat.startSettings } : {}),
    // Without a session it has not begun; with one whose settings nobody read yet, it names only its provider.
    ...(!chat.sessionId ? { mainSession: null } : chat.settings ? { mainSession: { settings: chat.settings } } : {}),
  }
}

/** What a chat runs on, its parked start (fresher than the list) before its agent starts; null when nobody said yet. */
export function chatRuns(chat: Chat | undefined, parked?: ParkedThread | null): AgentSettings | null {
  if (!chat) return parked?.settings ?? null
  return threadSettings({
    session: chat.sessionId ? chat.settings : undefined,
    parked: parked?.settings,
    listed: chat.settings,
  })
}
