import { useSyncExternalStore } from 'react'
import type { AgentSettings, Attachment, MessageOrigin } from '@ramu/shared/types'
import { NEW_CHAT } from './workspaceModel'

/** A thread created from the New thread box whose agent is still starting: the first message, and what is happening now. */
export interface StartingThread {
  text: string
  /** Who wrote it, when the person did not. */
  from?: MessageOrigin
  attachments: Attachment[]
  /** When it was sent, so its day label is the one its turn will carry. */
  sentAt: number
  /** Already translated. */
  status: string
  /** What the thread starts on, shown in its message box until the thread's own settings load. */
  settings: AgentSettings
  /** The id the message is sent under, which names its row once the host has it. */
  messageId?: string
  /** While its files are on their way: stops the start, to change the message or to drop it. */
  back?: { edit: () => void; cancel: () => void }
}

const starting = new Map<string, StartingThread>()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Threads the New thread box has created and opened while their agent starts, so the thread view shows the first message where it
 * will stay, from the moment it opens until the host's copy of it arrives.
 */
export const startingThreads = {
  get: (taskId: string) => starting.get(taskId),
  set(taskId: string, thread: StartingThread) {
    starting.set(taskId, thread)
    emit()
  },
  /** What the start is doing now; nothing once the thread has left the list. */
  status(taskId: string, status: string) {
    const thread = starting.get(taskId)
    if (!thread || thread.status === status) return
    starting.set(taskId, { ...thread, status })
    emit()
  },
  delete(taskId: string) {
    if (starting.delete(taskId)) emit()
  },
}

export function useStartingThread(taskId: string): StartingThread | undefined {
  return useSyncExternalStore(subscribe, () => startingThreads.get(taskId))
}

/** A message sent from New thread or New project, from Send until the thread or project it starts is listed. */
export interface SendingThread extends StartingThread {
  id: string
  hostId: string
  /** The list its row leads. */
  kind: 'thread' | 'project'
  /** The start page it was sent from: the repository New thread was on, or New project's own id. */
  page: string
  title: string
  /** The thread or project it became, whose own row takes this one's place. */
  taskId?: string
  /** It has started; its row stays only until the lists hold the real one. */
  done?: boolean
  /** It did not start and the message waits to go back into the box, with the reason when there is one. */
  returned?: { reason?: string }
  /** What the box held beside its text and files, given back with them. */
  held?: unknown
  /** Empties the saved box, so a page opened anew does not hold a message that is already on its way. */
  leave?: () => void
}

/** How long a started row may wait for its list before it is dropped anyway. */
const LISTED_BY_MS = 30_000

let sending: readonly SendingThread[] = []
/** The send each host's start page shows as the conversation it starts; none shows an empty box. */
const viewed = new Map<string, string>()
/** The send whose row was pressed, for the start page that opens next. */
let returning: string | null = null
/** Counts the start pages opened anew on each host, so a page with an earlier message makes room for an empty one. */
const pages = new Map<string, number>()
/** The start page in front, if any. */
let inFront: { hostId: string; page: string } | null = null

const change = (id: string, part: Partial<SendingThread>) => {
  sending = sending.map((entry) => (entry.id === id ? { ...entry, ...part } : entry))
}
const anew = (hostId: string) => pages.set(hostId, (pages.get(hostId) ?? 0) + 1)

/**
 * The sends in progress, held outside their pages: the sidebar lists each from the moment it is sent, several can go at
 * once, and a page shows its own again when the person comes back. A finished start opens only while its page is still
 * in front (`onScreen`); whatever the person opened since is left alone.
 */
export const sendingThreads = {
  all: () => sending,
  get: (id: string) => sending.find((entry) => entry.id === id),
  /** The send this start page shows. */
  shown: (hostId: string, page: string) =>
    sending.find((entry) => entry.id === viewed.get(hostId) && entry.page === page && !entry.done),
  /** Lists a message as it is sent, shown on the page it was sent from. */
  add(thread: SendingThread) {
    sendingThreads.get(viewed.get(thread.hostId) ?? '')?.leave?.()
    sending = [...sending, thread]
    viewed.set(thread.hostId, thread.id)
    emit()
  },
  update(id: string, part: Partial<SendingThread>) {
    if (!sendingThreads.get(id)) return
    change(id, part)
    emit()
  },
  delete(id: string) {
    const thread = sendingThreads.get(id)
    if (!thread) return
    sending = sending.filter((entry) => entry.id !== id)
    if (viewed.get(thread.hostId) === id) viewed.delete(thread.hostId)
    emit()
  },
  /** Dropped by the person: its page opens anew, empty. */
  discard(id: string) {
    const thread = sendingThreads.get(id)
    if (!thread) return
    anew(thread.hostId)
    sendingThreads.delete(id)
  },
  /** It started as `taskId`: its row holds the place until the lists have the real one. */
  finish(id: string, taskId: string) {
    const thread = sendingThreads.get(id)
    if (!thread) return
    change(id, { taskId, done: true })
    setTimeout(() => sendingThreads.delete(id), LISTED_BY_MS)
    // A page that came back to it was opened with the message still saved, so it opens anew once that is sent.
    if (viewed.get(thread.hostId) === id) {
      viewed.delete(thread.hostId)
      anew(thread.hostId)
    }
    emit()
  },
  /** It did not start: the page showing it takes the message back, else its row keeps it until the person comes. */
  giveBack(id: string, reason?: string) {
    const thread = sendingThreads.get(id)
    if (!thread) return
    change(id, { returned: { reason }, taskId: undefined, back: undefined })
    // A page opened since is being written in: it is left as it is.
    if (viewed.get(thread.hostId) === id) {
      thread.leave?.()
      if (!sendingThreads.onScreen(id)) viewed.delete(thread.hostId)
      anew(thread.hostId)
    }
    emit()
  },
  /** Its row was pressed: the start page opened next shows it. */
  comeBack(id: string) {
    returning = id
  },
  /** A host's start page is opened: on the send whose row was pressed, else with an empty box. */
  open(hostId: string) {
    const next = returning && sendingThreads.get(returning)?.hostId === hostId ? returning : undefined
    returning = null
    const before = viewed.get(hostId)
    if (next === before) return
    if (before) sendingThreads.get(before)?.leave?.()
    if (next) viewed.set(hostId, next)
    else viewed.delete(hostId)
    anew(hostId)
    emit()
  },
  page: (hostId: string) => pages.get(hostId) ?? 0,
  setInFront(front: { hostId: string; page: string } | null) {
    if (inFront?.hostId === front?.hostId && inFront?.page === front?.page) return
    inFront = front
    emit()
  },
  /** Whether the person is on the page this was sent from, still showing it. */
  onScreen(id: string) {
    const thread = sendingThreads.get(id)
    return (
      !!thread && inFront?.hostId === thread.hostId && inFront.page === thread.page && viewed.get(thread.hostId) === id
    )
  },
}

/**
 * The start page in front, which a thread or project sent from it may take the place of once it runs: New project, New
 * thread (`start`, the repository it is on), or the one a worktree's own pane holds (`launcher`). None behind another
 * page. The page the window opens on, with no thread open, is one too.
 */
export const startPageInFront = ({
  shown,
  chatStarting,
  start,
  launcher,
}: {
  shown: boolean
  chatStarting: boolean
  start: string | null
  launcher: string | null | undefined
}) => (shown ? (chatStarting ? NEW_CHAT : (start ?? launcher ?? null)) : null)

export function useSendingThreads(): readonly SendingThread[] {
  return useSyncExternalStore(subscribe, sendingThreads.all, sendingThreads.all)
}

export function useShownSend(hostId: string, page: string): SendingThread | undefined {
  const read = () => sendingThreads.shown(hostId, page)
  return useSyncExternalStore(subscribe, read, read)
}

/** The id of the send whose start page is in front, for its row to be the selected one. */
export function useSendOnScreen(): string | null {
  const read = () => sending.find((entry) => !entry.done && sendingThreads.onScreen(entry.id))?.id ?? null
  return useSyncExternalStore(subscribe, read, read)
}

/** Changes when a host's start page is opened anew, for the page's key. */
export function useStartPage(hostId: string): number {
  const read = () => sendingThreads.page(hostId)
  return useSyncExternalStore(subscribe, read, read)
}
