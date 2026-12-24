// What a screen shows of the store, read as a few fields so it is drawn again only when one of them changes. No React
// Native imports, so Node tests cover it.
import type { Store } from './store'
import type { Chat } from './types'

/** Whether two field sets hold the same values, each compared as the store holds it. */
export function sameFields(a: object, b: object): boolean {
  const left = Object.entries(a)
  return (
    left.length === Object.keys(b).length &&
    left.every(([key, value]) => Object.is(value, (b as Record<string, unknown>)[key]))
  )
}

/**
 * What the thread screen shows of the store, for its thread and host only: another thread streaming, another host's
 * usage, or a keystroke in the message box changes none of it. `terminalKey` is the draft of the thread's waiting
 * terminal excerpts.
 */
export interface ChatScreenFields {
  language: Store['language']
  computers: Store['computers']
  outbox: Store['outbox']
  preferences: Store['appPreferences'][string] | undefined
  notices: Store['notices'][string] | undefined
  usage: Store['usage'][string] | undefined
  projects: Store['projects']
  syncing: boolean
  terminal: boolean
  storedEdit: string | undefined
  storedModel: string | undefined
  terminalDraft: string | undefined
  /** The app was in the background and this host has not been caught up since. */
  suspended: boolean
}

export function chatScreenFields(store: Store, chat: Chat | undefined, terminalKey: string): ChatScreenFields {
  const host = chat?.computerId ?? ''
  const draft = chat ? `${chat.computerId}:chat:${chat.taskId || chat.id}` : ''
  return {
    language: store.language,
    computers: store.computers,
    outbox: store.outbox,
    preferences: store.appPreferences[host],
    notices: store.notices[host],
    usage: store.usage[host],
    projects: store.projects,
    syncing: !!chat?.sessionId && store.syncing.has(`${host}:${chat.sessionId}`),
    suspended: store.suspended.has(host),
    terminal: store.mayUse(host, 'terminal'),
    storedEdit: store.drafts[`${draft}:editing`],
    storedModel: store.drafts[`${draft}:model`],
    terminalDraft: store.drafts[terminalKey],
  }
}
