import { newChatHost, type NewChatHost } from '@ramu/shared/chat/newChatHost'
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
