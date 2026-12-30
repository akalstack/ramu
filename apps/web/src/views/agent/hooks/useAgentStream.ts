import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { AgentEvent, AgentSessionInfo, AgentSessionState, QueuedMessage } from '@ramu/shared/types'
import { openWork, readWork, workHolds, workKey, type EarlierWork } from '@ramu/shared/chat/earlierWork'
import { withoutToolPictures } from '@ramu/shared/chat/toolPictures'
import { holdsTurn } from '@ramu/shared/chat/conversationLoad'
import { behindHost, createMissedRows, type NewestRows } from '@ramu/shared/chat/missedRows'
import { readTranscriptChanges } from '@ramu/shared/transcriptChanges'
import { positionOf, positionSent, readPage, rowsToApply, type TranscriptPosition } from '@ramu/shared/transcriptPage'
import { cachedDataOn, ipcQueryKeyOn, queryClient } from '../../../dataQueries'
import { bridge, ramu } from '../../../ipc'
import { ownHostId } from '../../../hosts'
import { isUnknownMethodError } from '@ramu/shared/unknownMethod'
import { errorText } from '../../../workspace/TaskPane'
import { useHost } from '../../../workspace/HostProvider'
import { useViewOnly } from '../../../composer/useViewOnly'
import { useHostRuntime } from '../../../workspace/workspace'
import { heldTranscript, holdTranscript, lastSeqOf, type HeldTranscript } from '../lib/heldTranscripts'
import { savedChat } from './useChatPresentation'
import { newestPage, transcriptsAhead, unpaged } from '../lib/transcriptsAhead'
import { followThread } from '../lib/threadFollow'
import { createRowList, createStreamRefresh, sameRows, streamWait } from '../lib/streamRefresh'
import { keptThreads as kept } from '../lib/keptThreads'
import { failedFirstRead } from '../lib/firstRead'
import { keepsOfflineCopy } from '../../../workspace/offlineCopy'

const eventsOf = (rows: ReadonlyMap<number, { event: AgentEvent }>) =>
  [...rows].sort(([a], [b]) => a - b).map(([, item]) => item.event)
const latestQueue = (events: readonly AgentEvent[]) => {
  const queue = events.findLast((e) => e.kind === 'queue')
  return queue?.kind === 'queue' ? queue : undefined
}

interface Seed extends HeldTranscript {
  events: AgentEvent[]
  tail?: boolean
}

/**
 * What a chat shows first: the rows this client holds in memory, else its last turns read ahead (`tail` when they came
 * without their place), else the rows kept on disk, else the query cache (which has no host sequence numbers). Rows
 * that are only a piece of a turn are no conversation, so it loads instead.
 */
function seedOf(host: string, sessionId: string): Seed | null {
  const held = heldTranscript(host, sessionId)
  if (held) return { events: eventsOf(held.rows), ...held }
  // One left higher up opens where it was read, which its last turns may not reach.
  const left = savedChat(sessionId, host)
  const ahead = left && !left.stick ? undefined : transcriptsAhead.tail(host, sessionId)
  const saved = kept.read(host, sessionId)
  if (ahead && holdsTurn(eventsOf(ahead.rows)))
    return { events: eventsOf(ahead.rows), ...ahead, ...(ahead.position ? {} : { tail: true }) }
  const place = saved && holdsTurn(eventsOf(saved.rows)) ? saved.position : undefined
  if (place) return { events: eventsOf(saved!.rows), rows: saved!.rows, cursor: place.cursor, position: place }
  const events = cachedDataOn(host, 'agent.events', sessionId)
  if (events) return { events, rows: new Map(events.map((event, index) => [index + 1, { event }])), cursor: 0 }
  if (!saved || !holdsTurn(eventsOf(saved.rows))) return null
  return { events: eventsOf(saved.rows), rows: saved.rows, cursor: 0 }
}

type EarlierReach = 'page' | 'wide'

const WORKING: readonly (AgentSessionState | undefined)[] = ['starting', 'running', 'needs-input']

/**
 * A chat's session and events: seeded from the query cache, hydrated from the host, then kept current by live
 * events. Also exposes the queued messages the host reports and the last error to show above the message box.
 */
export function useAgentStream(sessionId: string, visible = true) {
  // The chat's host: its cache entries, its calls and its events.
  const { id: host, invoke, status } = useHost()
  // A host that is away cannot be read; what is kept here is shown and its composer queues into the outbox.
  const away = useRef(false)
  away.current = keepsOfflineCopy(host) && !!status && status !== 'connected'
  const { on } = useHostRuntime()
  // Uncached reads for the query functions below (the cached `invoke` would read through the same keys).
  const own = host === ownHostId()
  // Keep these queries observed while the chat is mounted. Hydration and live
  // events below reconcile revisions; observers only manage cache lifetime.
  useQuery({
    queryKey: ipcQueryKeyOn(host, 'agent.get', sessionId),
    queryFn: () => (own ? ramu.invoke('agent.get', sessionId) : ramu.invokeOn(host, 'agent.get', sessionId)),
    enabled: false,
    notifyOnChangeProps: [],
    // Kept for the app's lifetime: without it a thread opened after a while has no model, access or Stop to draw
    // until the host answers. It is a small record; the rows below are the part worth letting go.
    gcTime: Infinity,
  })
  useQuery({
    queryKey: ipcQueryKeyOn(host, 'agent.events', sessionId),
    queryFn: () => (own ? ramu.invoke('agent.events', sessionId) : ramu.invokeOn(host, 'agent.events', sessionId)),
    enabled: false,
    notifyOnChangeProps: [],
  })
  const [initial] = useState(() => seedOf(host, sessionId))
  const [earlierLeft, setEarlierLeft] = useState(() => initial?.position?.complete === false)
  // What a view-only device reads is not kept on it.
  const viewOnly = useRef(false)
  viewOnly.current = useViewOnly()
  // Another host leaves out most of what a thread that is not on screen writes while it works.
  const [fresh] = useState(
    () =>
      !!initial &&
      transcriptsAhead.isCurrent(host, sessionId) &&
      (own || !WORKING.includes(cachedDataOn(host, 'agent.get', sessionId)?.state)),
  )
  const [eventSequences, setEventSequences] = useState<Map<AgentEvent, number>>(
    () => new Map([...(initial?.rows ?? [])].map(([seq, item]) => [item.event, seq])),
  )
  const [queuePaused, setQueuePaused] = useState(() => !!latestQueue(initial?.events ?? [])?.paused)
  const [queueSteers, setQueueSteers] = useState(() => latestQueue(initial?.events ?? [])?.steers)
  const [queueStopped, setQueueStopped] = useState(() => latestQueue(initial?.events ?? [])?.stoppedAt !== undefined)
  const [queued, setQueued] = useState<QueuedMessage[]>(() => latestQueue(initial?.events ?? [])?.messages ?? [])
  const [hydrating, setHydrating] = useState(() => !initial)
  // After the connection dropped, a read from the host is catching this chat up while the rows already here stay on
  // screen. Opening or switching to a thread reads quietly: its copy is current or a delta away.
  const [syncing, setSyncing] = useState(false)
  // What is drawn may be behind the host until a read returns: what that read brings was written while the reader was
  // away, so none of it makes an entrance.
  const [catchingUp, setCatchingUp] = useState(true)
  const [session, setSession] = useState<AgentSessionInfo | null>(
    () => cachedDataOn(host, 'agent.get', sessionId) ?? kept.read(host, sessionId)?.session ?? null,
  )
  const [events, setEvents] = useState<AgentEvent[]>(() => initial?.events ?? [])
  const [liveText, setLiveText] = useState<AgentEvent | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Why the first read failed while nothing of the chat is on screen: the pane says so with Retry instead of a toast.
  const [loadError, setLoadError] = useState<string | null>(null)
  // Why the last load failed, kept for the message box: it cannot send until the session is read.
  const [sessionError, setSessionError] = useState<string | null>(null)

  // A hidden thread's streamed rows wait longer; they are put in before it is drawn again.
  const shown = useRef(visible)
  const showPending = useRef<() => void>(() => {})
  const returned = useRef<() => void>(() => {})
  useLayoutEffect(() => {
    shown.current = visible
    if (!visible) return
    showPending.current()
    returned.current()
  }, [visible])

  const catchUp = useRef<() => void>(() => {})
  const retryLoad = useRef<() => void>(() => {})
  const openQuoted = useRef<(quote: string) => Promise<void>>(() => Promise.resolve())
  const readBefore = useRef<(reach: EarlierReach) => Promise<void>>(() => Promise.resolve())
  const readAll = useRef<() => Promise<void>>(() => Promise.resolve())
  // Another host streams a thread in full only while it is on screen. What a hidden chat missed is read when it returns,
  // after the host has been told, so nothing falls between that read and the stream.
  useEffect(() => {
    if (own || !visible) return
    // A host that could not be told yet still answers a read, and what it left out until it was is read after that.
    const follow = followThread(host, sessionId, () => catchUp.current())
    setCatchingUp(true)
    void follow.ready.catch(() => {}).then(() => catchUp.current())
    return follow.stop
  }, [own, visible, host, sessionId])

  useEffect(() => {
    const cached = seedOf(host, sessionId)
    setHydrating(!cached)
    setCatchingUp(true)
    setSyncing(false)
    setError(null)
    setLoadError(null)
    setSessionError(null)
    let cancelled = false,
      revision = 0,
      latestState: AgentSessionState | undefined
    const stored = new Map<number, { event: AgentEvent; revision: number }>(
      [...(cached?.rows ?? [])].map(([seq, item]) => [seq, { event: item.event, revision: 0 }]),
    )
    // What this client already holds: the host's change counter, so a read returns only the rows that changed.
    let cursor = cached?.cursor ?? 0
    // Where a copy that begins with a page stands. What is before it is read as the reader goes back to it.
    let position: TranscriptPosition | undefined = cached?.position
    const olderLive = new Map<number, AgentEvent>()
    // Changes with the rows it belongs to, never ahead of them: a reply read as done before the tool after it was drawn
    // showed its time and Copy row for a moment.
    let live: AgentEvent | null = null
    // Streamed rows are put into the list where they belong; every other change to `stored` resets it.
    const rows = createRowList()
    // Whether a queue row came since the last refresh, so the queue is looked for only then.
    let queueChanged = true
    /** `stored` changed other than by a streamed row. */
    const rowsChanged = () => {
      rows.reset()
      queueChanged = true
    }
    // Until the first read, live rows alone or the last rows of a longer turn are not drawn or kept as the conversation.
    let whole = !!cached
    const hold = () => {
      holdTranscript(host, sessionId, { rows: stored, cursor, position })
      if (viewOnly.current) kept.drop(host)
      else kept.keep(host, sessionId, { rows: stored, position })
    }
    const refreshEvents = () => {
      refresh.cancel()
      whole ||= holdsTurn(eventsOf(stored))
      if (!whole) return
      setLiveText(live)
      const { events: list, sequences } = rows.read(stored)
      setEventSequences(sequences)
      setEvents(list)
      queryClient.setQueryData(ipcQueryKeyOn(host, 'agent.events', sessionId), list)
      const queue = queueChanged ? latestQueue(list) : undefined
      queueChanged = false
      if (queue) {
        setQueued(queue.messages)
        setQueuePaused(!!queue.paused)
        setQueueStopped(queue.stoppedAt !== undefined)
        setQueueSteers(queue.steers)
      }
      setEarlierLeft(position?.complete === false)
      hold()
    }
    const refresh = createStreamRefresh(() => refreshEvents())
    showPending.current = () => {
      if (refresh.pending()) refreshEvents()
    }
    // The newest row held, so a live one that does not follow it is noticed.
    let newest = lastSeqOf(stored)
    /** The newest page or what changed since it; from a host without pages, all of the thread or what changed in it. */
    const readUpdate = async (known: number) => {
      if (!unpaged.has(host) && (!cursor || position))
        try {
          // The rows the person may be reading stay, however much came after them.
          const page = await readPage(
            // What came since a page already on its way is read once this host is followed.
            (request) =>
              request.held
                ? invoke('agent.page', sessionId, request)
                : newestPage(host, sessionId, () => invoke('agent.page', sessionId, request)),
            position,
            shown.current ? position?.from : undefined,
          )
          const held = new Map([...stored].map(([seq, item]) => [seq, item.event]))
          return { ...page, events: rowsToApply(page, held), position: positionOf(page) }
        } catch (error) {
          if (!isUnknownMethodError(error)) throw error
          unpaged.add(host)
          if (!cached) void showTail()
        }
      // A copy that begins with a page is not one such a host can go on from.
      const from = position ? 0 : cursor
      const result = await readTranscriptChanges(
        (at, after) => invoke('agent.changes', sessionId, at, known, true, after, 'later'),
        from,
      )
      return { ...result, position: undefined }
    }
    /** Reads what changed; with `count`, answers how many rows that added or changed. */
    const read = async (requestedAt: number, count = false) => {
      const known = lastSeqOf(stored)
      let brought = 0
      const result = await readUpdate(known)
      if (cancelled) return 0
      if (result.reset) {
        const kept = new Set(result.events.map((row) => row.seq))
        for (const [seq, item] of [...stored]) if (!kept.has(seq) && item.revision <= requestedAt) stored.delete(seq)
      }
      for (const row of result.events)
        // The same row keeps its object, so the turns already on screen do not render again.
        if (
          (tailShown || (result.reset && result.position)) &&
          JSON.stringify(stored.get(row.seq)?.event) === JSON.stringify(row.event)
        )
          continue
        else if ((stored.get(row.seq)?.revision ?? -1) <= requestedAt) {
          if (count && JSON.stringify(stored.get(row.seq)?.event) !== JSON.stringify(row.event)) brought++
          stored.set(row.seq, { event: row.event, revision: requestedAt })
        }
      if (result.reset || result.events.length) rowsChanged()
      cursor = result.cursor
      // Earlier turns read meanwhile stay held.
      position =
        !result.reset && result.position && position && position.from < result.position.from
          ? { ...result.position, from: position.from, complete: position.complete }
          : result.position
      whole = true
      // Opened from the copy read ahead with nothing new in it, it is not drawn again, so it is held and saved here.
      if (!heldTranscript(host, sessionId)) hold()
      transcriptsAhead.opened(host, sessionId)
      newest = lastSeqOf(stored)
      tailShown = false
      return count ? brought : result.reset || result.events.length > 0
    }
    // A long thread shows its last turns first; the full read below completes it and carries the cursor.
    let tailShown = !!cached?.tail
    const showTail = async () => {
      const tail = await Promise.resolve(invoke('agent.tail', sessionId, 'later')).catch(() => null)
      if (cancelled || !tail || tail.complete || cursor || stored.size) return
      for (const row of tail.events) stored.set(row.seq, { event: row.event, revision: 0 })
      rowsChanged()
      newest = lastSeqOf(stored)
      tailShown = true
      refreshEvents()
      if (whole) setHydrating(false)
    }
    let reads = 0
    const hydrate = async (announce = false, count = false): Promise<number> => {
      const requestedAt = revision
      if (announce) {
        reads++
        setSyncing(true)
      }
      try {
        // Sending needs only the session, so a history that cannot be read does not hold the message box back.
        const info = invoke('agent.get', sessionId).then((s) => {
          if (cancelled) return
          setSession({ ...s, state: latestState ?? s.state })
          setSessionError(null)
        })
        const [, changed] = await Promise.all([info, read(requestedAt, count)])
        if (cancelled) return 0
        // Nothing new: the rows on screen stay the same objects, so a reopened chat renders nothing twice.
        if (changed || !cached) refreshEvents()
        setHydrating(false)
        setLoadError(null)
        return Number(changed)
      } finally {
        if (announce && --reads === 0 && !cancelled) setSyncing(false)
      }
    }
    // One read at a time: the first one and a jump's share it.
    let reading: Promise<void> | null = null
    const readHydrated = () =>
      (reading ??= hydrate()
        .then(() => {})
        .finally(() => (reading = null)))
    readAll.current = () => (away.current ? Promise.reject(new Error('Host is away')) : readHydrated())
    // One part at a time, never beside a read of what changed, which may replace the page they go before.
    let before: Promise<void> | null = null
    const readPart = async (reach: EarlierReach) => {
      await reading
      const from = position
      if (!from || from.complete || cancelled) return
      const page = await invoke('agent.page', sessionId, { held: positionSent(from), before: reach })
      if (cancelled) return
      // Turns were removed: the thread as it is now is read instead.
      if (page.reset) return readHydrated()
      // Read again meanwhile: what is held now is not what this part goes before.
      if (!position || position.from !== from.from) return
      for (const { seq, event } of [...page.apart, ...page.events])
        if (!stored.has(seq)) stored.set(seq, { event: olderLive.get(seq) ?? event, revision: 0 })
      position = { ...position, from: page.from, complete: page.complete }
      rowsChanged()
      refreshEvents()
    }
    readBefore.current = (reach) => {
      if (away.current) return Promise.reject(new Error('Host is away'))
      olderLive.clear()
      return (before ??= readPart(reach).finally(() => (before = null)))
    }
    // A thread opened from what is held here was already drawn with these rows: the same ones are not drawn twice.
    const seeded = new Map([...stored].map(([seq, item]) => [item.event, seq]))
    const list = cached?.events ?? []
    setEvents((current) =>
      current.length === list.length && current.every((event, index) => event === list[index]) ? current : list,
    )
    setEventSequences((current) => (sameRows(current, seeded) ? current : seeded))
    const queue = latestQueue(cached?.events ?? [])
    setQueued(queue?.messages ?? [])
    setQueuePaused(!!queue?.paused)
    setQueueStopped(queue?.stoppedAt !== undefined)
    setQueueSteers(queue?.steers)
    setLiveText(null)
    // An older host has no such question, and is read from the cursor instead.
    let asksNewest = true
    const missed = createMissedRows({
      idle: () => cancelled || !shown.current || away.current,
      behind: async () => {
        if (!asksNewest) return true
        try {
          const host = (await invoke('agent.newest', sessionId)) as NewestRows
          return behindHost(stored, newest, host)
        } catch (error) {
          if (!isUnknownMethodError(error)) throw error
          asksNewest = false
          return true
        }
      },
      read: async (why) => {
        if (why === 'failed') return hydrate(false, true)
        const rows = await read(revision, true)
        if (rows && !cancelled) refreshEvents()
        return Number(rows)
      },
      found: (why, rows) => void bridge.invoke('computers.missedRows', host, sessionId, why, rows).catch(() => {}),
    })
    returned.current = missed.returned
    const onReturn = () => {
      if (!document.hidden) missed.returned()
    }
    globalThis.addEventListener?.('focus', onReturn)
    globalThis.document?.addEventListener?.('visibilitychange', onReturn)
    const caughtUp = (read: Promise<unknown>) =>
      void read
        .catch(() => missed.failed())
        .finally(() => {
          if (!cancelled) setCatchingUp(false)
        })
    catchUp.current = () => {
      setCatchingUp(true)
      // After the read already on its way, so this one brings only what changed since instead of all of it again.
      caughtUp(reading ? reading.catch(() => {}).then(() => hydrate()) : hydrate())
    }
    openQuoted.current = async (quote) => {
      if (!quote.trim()) return
      const markers = eventsOf(stored).filter((event): event is EarlierWork => event.kind === 'earlier-work')
      await readWork(
        markers,
        (from, to) => invoke('agent.work', sessionId, from, to),
        (part) => {
          if (cancelled) return false
          let opened = false
          for (const marker of markers) {
            const work = part.get(workKey(marker))
            if (!work || !workHolds(work, quote)) continue
            opened = true
            openWork(
              stored,
              marker,
              work,
              (item) => item.event,
              (row) => ({ event: row.event, revision: 0 }),
            )
          }
          if (opened) {
            rowsChanged()
            refreshEvents()
          }
          return true
        },
      )
    }
    const firstRead = () =>
      readHydrated().catch((e) => {
        if (cancelled) return
        missed.failed()
        const told = failedFirstRead({ away: away.current, held: whole })
        if (told !== 'wait') setSessionError(errorText(e))
        if (told === 'notice') setError(errorText(e))
        else if (told === 'pane') setLoadError(errorText(e))
        setHydrating(false)
      })
    retryLoad.current = () => {
      setLoadError(null)
      setHydrating(!whole)
      if (!stored.size && unpaged.has(host)) void showTail()
      caughtUp(firstRead())
    }
    // The page of a host that gives one is as quick as its last turns.
    if (!cached && unpaged.has(host)) void showTail()
    caughtUp(firstRead())
    const reconnect = on('background:connection', ({ connected }) => {
      setCatchingUp(true)
      // It may have been updated meanwhile.
      if (connected) unpaged.delete(host)
      if (connected) caughtUp(hydrate(true))
    })
    // A rewind removes the edited message and everything after it.
    const rewound = on('agent:rewound', ({ sessionId: eventSessionId, seq }) => {
      if (eventSessionId !== sessionId) return
      revision++
      for (const key of [...stored.keys()]) if (key >= seq) stored.delete(key)
      newest = lastSeqOf(stored)
      rowsChanged()
      live = null
      refreshEvents()
      // A cleared chat's Undo puts its conversation back under the same numbers, so it is read again.
      void hydrate().catch(() => missed.failed())
    })
    const off = on('agent:event', ({ sessionId: eventSessionId, event: received, seq }) => {
      if (eventSessionId !== sessionId) return
      // As its history is read: the picture is asked for when its row is opened, and not kept until then.
      const event = seq !== undefined ? withoutToolPictures(sessionId, seq, received) : received
      revision++
      // A row older than what is held is read with its part.
      if (seq !== undefined && position && seq < position.from && !stored.has(seq)) {
        olderLive.set(seq, event)
        return
      }
      if (event.kind === 'state') {
        latestState = event.state
        if (event.state === 'idle' || event.state === 'failed' || event.state === 'stopped') missed.turnEnded()
        setSession((s) => (s ? { ...s, state: event.state } : s))
        if (event.at === undefined) return
      }
      if (event.agentId && event.kind !== 'agent') {
        /* sub-agent output never streams into the main reply */
      } else if (event.kind === 'text') live = event
      else if (event.kind === 'tool-use' || event.kind === 'result') live = null
      const sameMessage =
        seq === undefined && event.kind === 'text' && event.messageId
          ? [...stored].find(([, i]) => i.event.kind === 'text' && i.event.messageId === event.messageId)?.[0]
          : undefined
      const row = seq ?? sameMessage ?? lastSeqOf(stored) + 1
      // Rows the host left out, or sent while the connection was down. The first read brings its own.
      if (cursor && seq !== undefined && seq > newest + 1) missed.gap()
      newest = Math.max(newest, row)
      if (event.kind === 'result' && !event.agentId) missed.turnEnded()
      stored.set(row, { event, revision })
      rows.set(row)
      if (event.kind === 'queue') queueChanged = true
      // Only what streams is coalesced: a sent message must replace its pending bubble in the same frame.
      const wait = streamWait(event.kind, shown.current, !('behind' in document.documentElement.dataset))
      if (wait === null) refreshEvents()
      else refresh.within(wait)
      if (event.kind === 'settings')
        setSession((s) => (s ? { ...s, provider: event.settings.provider, settings: event.settings } : s))
    })
    return () => {
      cancelled = true
      const behind = missed.pending()
      missed.stop()
      globalThis.removeEventListener?.('focus', onReturn)
      globalThis.document?.removeEventListener?.('visibilitychange', onReturn)
      // Rows that arrived in the last frame still belong to what this client holds.
      if (refresh.pending()) refreshEvents()
      else if (whole && stored.size) holdTranscript(host, sessionId, { rows: stored, cursor, position })
      if (own && cursor && !behind) transcriptsAhead.upToDate(host, sessionId)
      off()
      rewound()
      reconnect()
    }
  }, [sessionId, host, invoke, on, own])

  useEffect(() => {
    if (!session) return
    queryClient.setQueryData(ipcQueryKeyOn(host, 'agent.get', sessionId), session)
    if (!viewOnly.current) kept.keep(host, sessionId, { session })
  }, [session, sessionId, host])

  /** Puts back the earlier work that holds `quote`, for a jump to a step's words; the rest stays on its host. */
  const openQuotedWork = useCallback((quote: string) => openQuoted.current(quote), [])
  /** Reads turns older than the ones held: enough to show more, or a wide part to look through. */
  const readEarlier = useCallback((reach: EarlierReach) => readBefore.current(reach), [])
  /** Brings what is held up to date, for a jump to a message not held yet; rejects when the host cannot be read. */
  const readHistory = useCallback(() => readAll.current(), [])
  /** Reads the chat again after its first read failed. */
  const retry = useCallback(() => retryLoad.current(), [])

  return {
    openQuotedWork,
    readHistory,
    readEarlier,
    /** The thread has turns older than the ones held, which its host gives when asked. */
    earlierLeft,
    session,
    setSession,
    events,
    eventSequences,
    liveText,
    queued,
    queuePaused,
    queueStopped,
    queueSteers,
    hydrating,
    catchingUp,
    /** The view opened on rows kept here, which the first read may add to. */
    seeded: !!initial,
    /** Those rows are all there is, as far as this window was told: nothing to wait for. */
    fresh,
    syncing,
    error,
    setError,
    loadError,
    sessionError,
    retry,
  }
}
