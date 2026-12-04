// Messages written while this window's computer is unreachable wait here, in this client's localStorage, and are
// sent in order once it reconnects. They always go out as queued messages, so a late arrival never steers a running turn.
import { useSyncExternalStore } from 'react'
import { nextToSendAcross } from '@ramu/shared/outbox'
import type { Attachment, FileContext } from '@ramu/shared/types'
import { storeForHost } from '../hostStorage'
import { ownHostId } from '../hosts'

const KEY = 'ramu.outbox'
/** Per chat. Beyond this the composer refuses, rather than piling up prompts that would all run later. */
export const OUTBOX_LIMIT = 10

/** A send cut off by closing the app: the host may have taken it. */
export const CUT_OFF_SEND = 'The app closed while sending. Check the thread before retrying.'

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
  /** Open in the message box to be changed; it and the messages behind it wait until it is saved or let go. */
  held?: boolean
  /** The operation key it goes out under, once an edit gave it its own; otherwise its id. */
  key?: string
}

export type Submit = (item: OutboxItem) => Promise<unknown>

export function createOutbox({
  store,
  submit,
  connected,
  now = Date.now,
  uid = () => crypto.randomUUID(),
}: {
  store: Store | null
  submit: Submit
  connected: () => boolean
  now?: () => number
  uid?: () => string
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
        .map(({ held: _held, ...item }) =>
          item.state === 'sending' ? { ...item, state: 'failed' as const, error: CUT_OFF_SEND } : item,
        )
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
      try {
        await submit(sending)
        write(items.filter((item) => item.id !== sending.id))
      } catch (error) {
        // Losing the connection mid-send is not the message's fault; it waits for the next reconnect.
        if (!connected()) {
          update(sending.id, { state: 'waiting' })
          return
        }
        update(sending.id, { state: 'failed', error: error instanceof Error ? error.message : String(error) })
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
          entry.id === id ? { ...rest, text, attachments, state: 'waiting' as const, key: uid() } : entry,
        ),
      )
      void flush()
      return true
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
    // The item's own id is its operation key: a send cut off by a lost connection goes out again on reconnect, and a
    // host that already took it answers with the first result instead of queueing the message twice.
    submit: (item) =>
      ramu.invokeOnce(
        item.key ?? item.id,
        host,
        'agent.submit',
        item.sessionId,
        item.text,
        'queue',
        item.attachments.map((file) => file.id),
        item.context,
      ),
  })
  shared.set(host, instance)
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

/** How many of a thread's messages wait on this device, and whether one failed; null when none do. */
export function waitingMessages(
  items: readonly OutboxItem[],
  taskId: string,
): { count: number; attention: boolean } | null {
  const mine = items.filter((item) => item.taskId === taskId)
  return mine.length ? { count: mine.length, attention: mine.some((item) => item.state === 'failed') } : null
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
