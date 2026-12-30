// Messages written while this window's computer is unreachable wait here, in this client's localStorage, and are
// sent in order once it reconnects. They always go out as queued messages, so a late arrival never steers a running turn.
import { useSyncExternalStore } from 'react'
import { sendNeedsPerson, waitingSends, type WaitingSends } from '@ramu/shared/chat/waitingSend'
import { nextToSendAcross } from '@ramu/shared/outbox'
import type { Attachment, FileContext } from '@ramu/shared/types'
import { withoutTabContext } from '@ramu/shared/chat/composerContext'
import { storeForHost } from '../hostStorage'
import { ownHostId } from '../hosts'
import { isOfflineError } from '../lib/errors'

const KEY = 'ramu.outbox'
/** Per chat. Beyond this the composer refuses, rather than piling up prompts that would all run later. */
export const OUTBOX_LIMIT = 10

/** A send cut off by closing the app: the host may have taken it. */
export const CUT_OFF_SEND = 'The app closed while sending. Check the thread before retrying.'
/** A send the host never answered: it goes out again by itself, and the host takes it only once. */
export const UNANSWERED_SEND = 'The host did not answer. Sending again shortly.'
/** How long a send may wait for the host before it counts as failed, so it never holds its thread for good. */
export const SEND_DEADLINE_MS = 120_000
/** How long a failed message waits before going out again by itself, and how many times it does. */
export const RESEND_AFTER_MS = 30_000
export const RESENDS = 2

type Store = Pick<Storage, 'getItem' | 'setItem'>

export interface OutboxItem {
  id: string
  sessionId: string
  /** Its thread, whose row counts it; absent on one saved by an earlier version. */
  taskId?: string
  text: string
  attachments: Attachment[]
  context: FileContext[]
  createdAt: number
  /** `failed` waits for Retry or Remove: the host may or may not have received it. */
  state: 'waiting' | 'sending' | 'failed'
  error?: string
  /** When it last failed, and how often it has gone out again by itself since it was written or edited. */
  failedAt?: number
  resent?: number
  /** Open in the message box to be changed; it and the messages behind it wait until it is saved or let go. */
  held?: boolean
  /** The operation key it goes out under, once an edit gave it its own; otherwise its id. */
  key?: string
}

/** Whether a failed message still goes out again by itself once `RESEND_AFTER_MS` passed. */
const goesAgain = (item: OutboxItem) => (item.resent ?? 0) < RESENDS

/**
 * Whether a message waits for the person: its host turned it down, or it is in doubt with no try left. One that lost its
 * connection, or was never answered, is on its way still.
 */
export const outboxNeedsPerson = (item: OutboxItem): boolean =>
  item.state === 'failed' &&
  sendNeedsPerson({
    refused: item.error !== CUT_OFF_SEND && item.error !== UNANSWERED_SEND && !isOfflineError(item.error),
    goesAgain: goesAgain(item),
  })

export type Submit = (item: OutboxItem) => Promise<unknown>

export function createOutbox({
  store,
  submit,
  connected,
  now = Date.now,
  uid = () => crypto.randomUUID(),
  deadlineMs = SEND_DEADLINE_MS,
}: {
  store: Store | null
  submit: Submit
  connected: () => boolean
  now?: () => number
  uid?: () => string
  deadlineMs?: number
}) {
  const read = (): OutboxItem[] => {
    try {
      const saved = JSON.parse(store?.getItem(KEY) ?? '[]') as OutboxItem[]
      if (!Array.isArray(saved)) return []
      // A send cut off by closing the window may have reached the host, so it needs a person to decide. An edit the
      // window closed on is let go: the message goes out as it was, in its place.
      return saved
        .filter(
          (item) =>
            item && typeof item.id === 'string' && typeof item.sessionId === 'string' && typeof item.text === 'string',
        )
        .map(({ held: _held, ...saved }) => {
          const item = { ...saved, context: withoutTabContext(saved.context) }
          return item.state === 'sending'
            ? { ...item, state: 'failed' as const, error: CUT_OFF_SEND, failedAt: now() }
            : item
        })
    } catch {
      return []
    }
  }
  let items = read()
  let running: Promise<void> | null = null,
    again = false
  const listeners = new Set<() => void>()
  const write = (next: OutboxItem[]) => {
    items = next
    try {
      store?.setItem(KEY, JSON.stringify(next))
    } catch {}
    for (const listener of listeners) listener()
  }
  const update = (id: string, patch: Partial<OutboxItem>) =>
    write(items.map((item) => (item.id === id ? { ...item, ...patch } : item)))

  /** Sends waiting messages oldest first. A failure holds back the rest of its chat so the order is kept. */
  const drain = async () => {
    for (;;) {
      if (!connected()) return
      const sending = nextToSendAcross(items, (item) => item.sessionId)
      if (!sending) return
      update(sending.id, { state: 'sending', error: undefined })
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([
          submit(sending),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(UNANSWERED_SEND)), deadlineMs)
          }),
        ])
        write(items.filter((item) => item.id !== sending.id))
      } catch (error) {
        // Losing the connection mid-send is not the message's fault; it waits for the next reconnect.
        if (!connected()) {
          update(sending.id, { state: 'waiting' })
          return
        }
        update(sending.id, {
          state: 'failed',
          error: error instanceof Error ? error.message : String(error),
          failedAt: now(),
        })
      } finally {
        clearTimeout(timer)
      }
    }
  }
  /** One delivery at a time. A call during a delivery makes it look again once it finishes, and shares its promise. */
  const flush = (): Promise<void> => {
    if (running) {
      again = true
      return running
    }
    running = (async () => {
      do {
        again = false
        await drain()
      } while (again)
    })().finally(() => {
      running = null
    })
    return running
  }

  return {
    list: (sessionId: string) => items.filter((item) => item.sessionId === sessionId),
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    snapshot: () => items,
    /** Returns false when the chat already holds the limit. */
    add(
      sessionId: string,
      text: string,
      attachments: Attachment[] = [],
      context: FileContext[] = [],
      taskId?: string,
    ): boolean {
      if (items.filter((item) => item.sessionId === sessionId).length >= OUTBOX_LIMIT) return false
      write([
        ...items,
        {
          id: uid(),
          sessionId,
          ...(taskId ? { taskId } : {}),
          text,
          attachments,
          context,
          createdAt: now(),
          state: 'waiting',
        },
      ])
      void flush()
      return true
    },
    /** Deletes a message that has not gone out. One being sent right now can't be recalled. */
    remove(id: string): OutboxItem | undefined {
      const item = items.find((entry) => entry.id === id)
      if (!item || item.state === 'sending') return undefined
      write(items.filter((entry) => entry.id !== id))
      return item
    },
    /** Keeps a message from going out while it is edited; letting go sends it in its place. */
    hold(id: string, held: boolean) {
      const item = items.find((entry) => entry.id === id)
      if (!item || item.state === 'sending' || !!item.held === held) return
      const { held: _held, ...rest } = item
      write(items.map((entry) => (entry.id === id ? (held ? { ...rest, held: true } : rest) : entry)))
      if (!held) void flush()
    },
    /**
     * Changes a message where it is: it keeps its id, place and time, and its context. Saving sends it in its usual
     * order, a failed one included, under a key of its own so a host that took the old words still takes the new ones.
     */
    edit(id: string, text: string, attachments: Attachment[]): boolean {
      const item = items.find((entry) => entry.id === id)
      if (!item || item.state === 'sending') return false
      const { held: _held, error: _error, ...rest } = item
      write(
        items.map((entry) =>
          entry.id === id ? { ...rest, text, attachments, state: 'waiting' as const, key: uid(), resent: 0 } : entry,
        ),
      )
      void flush()
      return true
    },
    /**
     * Sends failed messages again by themselves a little later, a few times, so one the host missed does not hold its
     * thread until someone notices. Its operation key stays, so a host that already took it does not take it twice.
     */
    resendDue() {
      const due = (item: OutboxItem) =>
        item.state === 'failed' &&
        !item.held &&
        goesAgain(item) &&
        now() - (item.failedAt ?? item.createdAt) >= RESEND_AFTER_MS
      if (!connected() || !items.some(due)) return
      write(
        items.map((item) =>
          due(item) ? { ...item, state: 'waiting' as const, error: undefined, resent: (item.resent ?? 0) + 1 } : item,
        ),
      )
      void flush()
    },
    retry(id: string) {
      if (items.find((item) => item.id === id)?.state === 'failed') {
        update(id, { state: 'waiting', error: undefined })
        void flush()
      }
    },
    flush,
  }
}

export type Outbox = ReturnType<typeof createOutbox>

const shared = new Map<string, Outbox>()
/** One outbox per window. It starts sending whenever the window's computer comes back. */
export function outbox(host = ownHostId()): Outbox {
  const existing = shared.get(host)
  if (existing) return existing
  // Read from window here, not at import, so tests of createOutbox need no preload bridge.
  const { ramu } = window
  let online = true
  const instance = createOutbox({
    store: (() => {
      try {
        return storeForHost(host)
      } catch {
        return null
      }
    })(),
    connected: () => online,
    // The item's own id names the message and is its operation key: a send cut off by a lost connection goes out again
    // on reconnect, and a host that already took it does not queue it twice. An edited one goes under a new id.
    submit: (item) => {
      const id = item.key ?? item.id
      const files = item.attachments.map((file) => file.id)
      return ramu.invokeOnce(id, host, 'agent.submit', item.sessionId, item.text, 'queue', files, item.context, id)
    },
  })
  shared.set(host, instance)
  setInterval(() => instance.resendDue(), RESEND_AFTER_MS / 2)
  const set = (value: boolean) => {
    const back = value && !online
    online = value
    if (back) void instance.flush()
  }
  ramu.on('background:connection', ({ connected }, from) => {
    if ((from ?? ownHostId()) === host) set(connected)
  })
  ramu.on('computers:changed', (state) => {
    const current = state.computers.find((computer) => computer.id === host)
    if (current) set(current.status === 'connected')
  })
  void ramu.invoke('computers.list').then(
    (state) => {
      const current = state.computers.find((computer) => computer.id === host)
      set(current ? current.status === 'connected' : true)
      void instance.flush()
    },
    () => {},
  )
  return instance
}

/** A thread's messages that wait on this device, for its row; null when none do. */
export function waitingMessages(items: readonly OutboxItem[], taskId: string): WaitingSends | null {
  return waitingSends(
    items
      .filter((item) => item.taskId === taskId)
      .map((item) => ({ sentAt: item.createdAt, attention: outboxNeedsPerson(item) })),
  )
}

/** What `waitingMessages` says about one thread, followed as it changes. */
export function useWaitingMessages(taskId: string, host = ownHostId()) {
  const box = outbox(host)
  return waitingMessages(useSyncExternalStore(box.subscribe, box.snapshot), taskId)
}

export function useOutbox(sessionId: string, host = ownHostId()): OutboxItem[] {
  const box = outbox(host)
  const all = useSyncExternalStore(box.subscribe, box.snapshot)
  return all.filter((item) => item.sessionId === sessionId)
}
