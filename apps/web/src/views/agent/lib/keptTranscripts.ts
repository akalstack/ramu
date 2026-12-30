import { pageToSave, type TranscriptPosition } from '@ramu/shared/transcriptPage'
import type { AgentEvent, AgentSessionInfo } from '@ramu/shared/types'

/**
 * Another host's recent threads, kept on this device so they still open while that host is unreachable or after a
 * restart: the session (so the composer can queue into the outbox) and its last turns, with where they stand, so the
 * first read after reconnecting brings only what changed. They are one entry, so a position never claims rows not here.
 */
export interface KeptTranscript {
  session: AgentSessionInfo | null
  rows: ReadonlyMap<number, { event: AgentEvent }>
  /** None for rows of an older host, which are read again in full. */
  position?: TranscriptPosition
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const INDEX = 'ramu.transcripts'
const keyOf = (sessionId: string) => `ramu.transcript.${sessionId}`
/** Threads kept per host, most recently opened first. */
export const MAX_KEPT_TRANSCRIPTS = 8
/** Per thread, in characters of JSON; the oldest rows are left out beyond it so storage stays inside its quota. */
export const MAX_TRANSCRIPT_CHARS = 250_000
const LIMITS = { rows: 1_000, chars: MAX_TRANSCRIPT_CHARS - 10_000, most: MAX_TRANSCRIPT_CHARS - 10_000 }

function readIndex(store: Store): string[] {
  try {
    const index = JSON.parse(store.getItem(INDEX) ?? '[]') as unknown
    return Array.isArray(index) ? index.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function readKeptTranscript(store: Store, sessionId: string): KeptTranscript | null {
  try {
    const saved = JSON.parse(store.getItem(keyOf(sessionId)) ?? 'null') as {
      session?: AgentSessionInfo | null
      rows?: [number, AgentEvent][]
      position?: TranscriptPosition
    } | null
    if (!saved || !Array.isArray(saved.rows)) return null
    return {
      ...(typeof saved.position?.mark === 'string' && Number.isSafeInteger(saved.position.from)
        ? { position: saved.position }
        : {}),
      session: saved.session ?? null,
      rows: new Map(
        saved.rows
          .filter((row) => Array.isArray(row) && typeof row[0] === 'number' && row[1])
          .map(([seq, event]) => [seq, { event }]),
      ),
    }
  } catch {
    return null
  }
}

/** Saves the thread as most recent, dropping the least recently kept beyond the limit. */
export function writeKeptTranscript(store: Store, sessionId: string, transcript: KeptTranscript) {
  // From the start of a turn when its place is kept too: what is before it is read as the person goes back to it.
  const page =
    transcript.position &&
    pageToSave(new Map([...transcript.rows].map(([seq, { event }]) => [seq, event])), transcript.position, LIMITS)
  const position = page ? `"position":${JSON.stringify(page.position)},` : ''
  const head = `{"session":${JSON.stringify(transcript.session)},${position}"rows":[`
  // The newest rows that fit, serialised one by one from the end: a long thread saved while it streams costs what is
  // kept, not its whole history.
  const kept: string[] = []
  let length = head.length + 2
  const seqs = page ? page.rows.map(({ seq }) => seq).reverse() : [...transcript.rows.keys()].sort((a, b) => b - a)
  for (const seq of seqs) {
    const row = JSON.stringify([seq, transcript.rows.get(seq)!.event])
    if (length + row.length + 1 > MAX_TRANSCRIPT_CHARS) break
    kept.push(row)
    length += row.length + 1
  }
  const text = `${head}${kept.reverse().join(',')}]}`
  const index = [sessionId, ...readIndex(store).filter((id) => id !== sessionId)]
  try {
    for (const dropped of index.slice(MAX_KEPT_TRANSCRIPTS)) store.removeItem(keyOf(dropped))
    store.setItem(keyOf(sessionId), text)
    store.setItem(INDEX, JSON.stringify(index.slice(0, MAX_KEPT_TRANSCRIPTS)))
  } catch {
    // Storage full or unavailable: the thread still reads from the host when it is reachable.
  }
}

/**
 * Coalesces saves per thread: a streaming turn changes the transcript many times a second, and only its latest state
 * needs to be on disk. Each save writes the whole thread to storage on the window's own thread, so it waits a while;
 * the window flushes what is pending when it is hidden or closed.
 */
export function createTranscriptKeeper(storeFor: (host: string) => Store | null, delay = 10_000) {
  const pending = new Map<string, { host: string; sessionId: string; transcript: Partial<KeptTranscript> }>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  /** The thread each saved conversation belongs to, read from storage once. */
  const threadOf = new Map<string, string | undefined>()
  const flush = (key: string) => {
    clearTimeout(timers.get(key))
    timers.delete(key)
    const entry = pending.get(key)
    pending.delete(key)
    const store = entry && storeFor(entry.host)
    if (!entry || !store) return
    const before = readKeptTranscript(store, entry.sessionId)
    const transcript = {
      ...(entry.transcript.rows
        ? { rows: entry.transcript.rows, position: entry.transcript.position }
        : (before ?? { rows: new Map() })),
      session: entry.transcript.session ?? before?.session ?? null,
    }
    threadOf.set(key, transcript.session?.taskId)
    if (transcript.session || transcript.rows.size) writeKeptTranscript(store, entry.sessionId, transcript)
  }
  return {
    read(host: string, sessionId: string): KeptTranscript | null {
      const store = storeFor(host)
      if (!store) return null
      const saved = readKeptTranscript(store, sessionId)
      const waiting = pending.get(JSON.stringify([host, sessionId]))?.transcript
      if (!saved && !waiting) return null
      return {
        ...(waiting?.rows ? { rows: waiting.rows, position: waiting.position } : (saved ?? { rows: new Map() })),
        session: waiting?.session ?? saved?.session ?? null,
      }
    },
    keep(host: string, sessionId: string, transcript: Partial<KeptTranscript>) {
      if (!storeFor(host)) return
      const key = JSON.stringify([host, sessionId])
      const entry = pending.get(key)
      pending.set(key, { host, sessionId, transcript: { ...entry?.transcript, ...transcript } })
      if (!timers.has(key))
        timers.set(
          key,
          setTimeout(() => flush(key), delay),
        )
    },
    /** Removes what is kept of the host's threads that `stays` does not name; of all of them without it. */
    drop(host: string, stays: (sessionId: string, taskId: string | undefined) => boolean = () => false) {
      const store = storeFor(host)
      if (!store) return
      for (const [key, entry] of pending)
        if (entry.host === host && !stays(entry.sessionId, entry.transcript.session?.taskId)) {
          clearTimeout(timers.get(key))
          timers.delete(key)
          pending.delete(key)
        }
      const index = readIndex(store)
      const left = index.filter((id) => {
        const key = JSON.stringify([host, id])
        if (!threadOf.has(key)) threadOf.set(key, readKeptTranscript(store, id)?.session?.taskId)
        return stays(id, threadOf.get(key))
      })
      if (left.length === index.length) return
      for (const id of index) if (!left.includes(id)) store.removeItem(keyOf(id))
      if (left.length) store.setItem(INDEX, JSON.stringify(left))
      else store.removeItem(INDEX)
    },
    flushAll() {
      for (const key of [...pending.keys()]) flush(key)
    },
  }
}
