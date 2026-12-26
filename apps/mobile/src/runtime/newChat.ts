import { newChatHost, type NewChatHost } from '@ramu/shared/chat/newChatHost'
import { prefillPrompt } from '@ramu/shared/promptLink'
import { withQuote } from '@ramu/shared/chat/asideDraft'
import { NEW_CHAT_HOST_KEY, newComposerKey } from './composerDrafts'
import type { useStore } from './store'

type Store = ReturnType<typeof useStore>

/** Where a new chat's unsent message is kept on `host`, apart from New thread's drafts. */
export const newChatDraftKey = (host: string) => newComposerKey(host, 'new-chat')

/** The New chat opened last, so its unsent words bring the person back to it. */
let opened: NewChatHost | null = null

export const openedChat = (): NewChatHost | null => opened

/** Notes where New chat opened. One whose words are still unsent keeps what was noted when it first opened. */
export function noteOpenedChat(store: Pick<Store, 'drafts'>, next: NewChatHost): void {
  if (opened?.host === next.host && store.drafts?.[newChatDraftKey(next.host)]?.trim()) return
  opened = next
}

/** Puts `text` in New chat's message box on `host`, after anything unsent there, for the person to send. */
export function draftNewChat(store: Pick<Store, 'drafts' | 'setDraft'>, host: string, text: string): void {
  const key = newChatDraftKey(host)
  store.setDraft(key, prefillPrompt(store.drafts[key] ?? '', text))
  noteOpenedChat(store, { host, missed: null, standIn: false })
}

/** Quotes `text` in New chat's message box on `host`, after anything unsent there. */
export function quoteInNewChat(store: Pick<Store, 'drafts' | 'setDraft'>, host: string, text: string): void {
  const key = newChatDraftKey(host)
  store.setDraft(key, withQuote(store.drafts[key] ?? '', text))
  noteOpenedChat(store, { host, missed: null, standIn: false })
}

/** Where a new chat starts on this phone (`newChatHost`); null while no host keeps chats in the app. */
export function whereNewChat(
  store: Pick<Store, 'computers' | 'drafts' | 'isOnline'>,
  inAppOn: (host: string) => boolean | undefined,
  here: string,
  asked: string | null,
): NewChatHost | null {
  return newChatHost({
    hosts: store.computers.filter((computer) => computer.status !== 'revoked').map((computer) => computer.id),
    online: store.isOnline,
    inAppOn,
    asked,
    begun: opened && store.drafts?.[newChatDraftKey(opened.host)]?.trim() ? opened.host : null,
    remembered: store.drafts?.[NEW_CHAT_HOST_KEY] || null,
    here,
  })
}

/**
 * The host a project started from an issue opens on: where a new one opens, whatever another draft waits on, among the
 * hosts `takes` says can. Null while none can.
 */
export function issueProjectHost(
  store: Pick<Store, 'computers' | 'drafts' | 'isOnline' | 'selected'>,
  takes: (host: string) => boolean | undefined,
): string | null {
  const place = newChatHost({
    hosts: store.computers.filter((computer) => computer.status !== 'revoked').map((computer) => computer.id),
    online: store.isOnline,
    inAppOn: takes,
    remembered: store.drafts?.[NEW_CHAT_HOST_KEY] || null,
    here: store.selected,
  })
  return place && takes(place.host) !== false ? place.host : null
}

/** Picked in New chat's host menu: new chats start there from now on. */
export function pickChatHost(store: Pick<Store, 'setDraft'>, host: string): void {
  store.setDraft(NEW_CHAT_HOST_KEY, host)
  opened = { host, missed: null, standIn: false }
}

/** A new chat's first message went to `at`'s host: remembered, unless it only stood in for the remembered one. */
export function chatSentOn(store: Pick<Store, 'setDraft'>, at: Pick<NewChatHost, 'host' | 'standIn'>): void {
  if (!at.standIn) store.setDraft(NEW_CHAT_HOST_KEY, at.host)
  opened = null
}
