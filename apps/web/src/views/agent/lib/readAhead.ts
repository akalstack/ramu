import type { HostRuntime } from '../../../workspace/hostRuntime'
import {
  pageToSave,
  positionOf,
  rowsToApply,
  type TranscriptPage,
  type TranscriptPosition,
} from '@ramu/shared/transcriptPage'
import type { AgentEvent, AgentSessionInfo } from '@ramu/shared/types'
import type { HeldTranscript } from './heldTranscripts'

/** How many conversations are read before they are opened: about the rows a person sees without scrolling. */
const MOST = 32
/** How much of each is kept, in characters: far more than the first screen shows, however much its tools printed. */
const KEPT_CHARS = 256 * 1024
/** A conversation that just changed is read again once it has been quiet this long, not with every row it gets. */
const QUIET_MS = 1500

/** The last turns alone, as a host that gives no pages answers. */
type Tail = { complete: boolean; events: { seq: number; event: AgentEvent }[] }

export interface ReadAheadHost {
  /** The thread's conversations and the newest one's record, kept where opening the thread looks for them. */
  sessions(taskId: string): Promise<AgentSessionInfo[]>
  session(sessionId: string): Promise<unknown>
  /** The conversation's newest page, or only what changed since `held`. */
  page(sessionId: string, held: TranscriptPosition | undefined): Promise<TranscriptPage | Tail>
  on: HostRuntime['on']
}

export interface ReadAheadDeps {
  /** Whether this window already holds the whole conversation. */
  holds: (host: string, sessionId: string) => boolean
  /** What this device saved of it, to go on from. */
  saved: (host: string, sessionId: string) => HeldTranscript | undefined
  /** Runs `run` when the window has nothing else to do. */
  whenIdle: (run: () => void) => void
  now?: () => number
}

interface Ahead {
  /** The thread it belongs to. */
  key: string
  transcript: HeldTranscript
}

/** The end of `rows` that fits, from the start of a turn where one does. */
function lastTurns<Row extends { event: AgentEvent }>(rows: Row[]): Row[] {
  let chars = 0
  let from = rows.length
  let turn: number | undefined
  while (from > 0 && (chars += JSON.stringify(rows[from - 1]!.event).length) <= KEPT_CHARS)
    if (rows[--from]!.event.kind === 'user') turn = from
  return rows.slice(from === 0 ? 0 : (turn ?? Math.min(from, rows.length - 1)))
}

/** What `answer` makes of `before`, kept to the last turns that fit; its position says what to read next. */
function transcriptOf(answer: TranscriptPage | Tail, before: HeldTranscript | undefined): HeldTranscript {
  if (!('mark' in answer))
    return { rows: new Map(lastTurns(answer.events).map(({ seq, event }) => [seq, { event }])), cursor: 0 }
  const rows = new Map(answer.reset ? [] : [...(before?.rows ?? [])].map(([seq, { event }]) => [seq, event]))
  for (const { seq, event } of rowsToApply(answer, rows)) rows.set(seq, event)
  const page = pageToSave(rows, positionOf(answer), { rows: 1_000, chars: KEPT_CHARS, most: 4 * KEPT_CHARS })
  if (page) {
    // Requests still open and the like stay, however long ago they were made.
    const apart = answer.apart.filter(({ seq }) => seq < page.position.from)
    rows.clear()
    for (const { seq, event } of [...apart, ...page.rows]) rows.set(seq, event)
  }
  const position = page?.position ?? positionOf(answer)
  return { rows: new Map([...rows].map(([seq, event]) => [seq, { event }])), cursor: position.cursor, position }
}

const keyOf = (host: string, id: string) => JSON.stringify([host, id])

/**
 * Reads the last turns of the threads a person sees listed before they open one, so the first look at a thread is drawn
 * from this window instead of waiting for its host, which may be busy or far away. One read at a time, only while the
 * window is idle, the thread under the pointer first. Opening the thread, and reading it ahead again, goes on from where
 * that stands.
 */
export function createReadAhead({ holds, saved, whenIdle, now = Date.now }: ReadAheadDeps) {
  const hosts = new Map<string, ReadAheadHost>()
  /** Rows in sight by thread, and how many lists show each. */
  const listed = new Map<string, { host: string; taskId: string; lists: number }>()
  const tails = new Map<string, Ahead>()
  /** Threads whose tail is here or was found not to be needed, until something is written in them. */
  const read = new Set<string>()
  /** The thread each conversation belongs to, for events, which name only the conversation. */
  const taskOf = new Map<string, string>()
  /** Conversations whose copy in this window had everything when it was put away, and got nothing since. */
  const current = new Set<string>()
  /** When each thread last got something, by this window's clock. */
  const touched = new Map<string, number>()
  let near: string | null = null
  let busy = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let due = Infinity

  const quiet = (key: string) => now() - (touched.get(key) ?? 0) >= QUIET_MS
  const next = () => {
    const wanted = (key: string) => {
      const row = listed.get(key)
      return !!row && !read.has(key) && hosts.has(row.host)
    }
    if (near && wanted(near)) return near
    let count = 0
    for (const key of listed.keys()) {
      if (count++ >= MOST) return null
      if (wanted(key) && quiet(key)) return key
    }
    return null
  }

  const schedule = (wait = 0) => {
    const at = now() + wait
    if (busy || at >= due) return
    clearTimeout(timer)
    due = at
    timer = setTimeout(() => {
      due = Infinity
      whenIdle(() => void step())
    }, wait)
  }

  const step = async () => {
    if (busy) return
    const key = next()
    if (!key) {
      // One still being written is looked at again once it is quiet.
      if ([...listed.keys()].slice(0, MOST).some((each) => !read.has(each) && !quiet(each))) schedule(QUIET_MS)
      return
    }
    busy = true
    read.add(key)
    const { host, taskId } = listed.get(key)!
    const began = now()
    try {
      const session = await readThread(key, host, taskId)
      // Written in meanwhile: what came back may lack it.
      if ((touched.get(key) ?? 0) >= began) read.delete(key)
      else if (session) current.add(session)
    } catch {
      // A host that cannot answer now is asked when the thread is opened, or once something is written in it.
    } finally {
      busy = false
      schedule()
    }
  }

  const readThread = async (key: string, host: string, taskId: string) => {
    const from = hosts.get(host)!
    const sessions = await from.sessions(taskId)
    if (!sessions.length) return
    const { id } = sessions.reduce((a, b) => (a.createdAt > b.createdAt ? a : b))
    taskOf.set(keyOf(host, id), key)
    if (holds(host, id)) return
    const held = keyOf(host, id)
    const before = tails.get(held)?.transcript ?? saved(host, id)
    const [answer] = await Promise.all([from.page(id, before?.position), from.session(id)])
    const transcript = transcriptOf(answer, before)
    if (!transcript.rows.size || holds(host, id)) return
    tails.delete(held)
    tails.set(held, { key, transcript })
    // The ones no list shows any more go first, then those read longest ago.
    for (const inSight of [false, true])
      for (const [oldest, each] of tails) {
        if (tails.size <= MOST) break
        if (oldest !== held && listed.has(each.key) === inSight) {
          tails.delete(oldest)
          // Read again once a list shows it; one that is shown now would only push out another.
          if (!inSight) read.delete(each.key)
        }
      }
    return held
  }

  return {
    /** Follows a host while its store is mounted; returns how to stop. */
    follow(host: string, from: ReadAheadHost): () => void {
      hosts.set(host, from)
      const forget = () => {
        for (const key of current) if (JSON.parse(key)[0] === host) current.delete(key)
        for (const [key, row] of listed) if (row.host === host) read.delete(key)
      }
      const written = ({ sessionId }: { sessionId: string }) => {
        current.delete(keyOf(host, sessionId))
        const key = taskOf.get(keyOf(host, sessionId))
        if (!key) return
        touched.set(key, now())
        if (read.delete(key)) schedule(QUIET_MS)
      }
      const off = from.on('agent:event', written)
      // What was taken back must not be shown again.
      const rewound = from.on('agent:rewound', (told) => {
        tails.delete(keyOf(host, told.sessionId))
        written(told)
      })
      const reconnected = from.on('background:connection', ({ connected }) => {
        if (!connected) return
        forget()
        schedule(QUIET_MS)
      })
      schedule(QUIET_MS)
      return () => {
        off()
        rewound()
        reconnected()
        if (hosts.get(host) === from) hosts.delete(host)
        forget()
      }
    },
    /** A thread's row came into sight; returns how to say it left. */
    listed(host: string, taskId: string): () => void {
      const key = keyOf(host, taskId)
      const row = listed.get(key)
      if (row) row.lists += 1
      else listed.set(key, { host, taskId, lists: 1 })
      schedule()
      return () => {
        const held = listed.get(key)
        if (held && --held.lists <= 0) listed.delete(key)
      }
    },
    /** The pointer is on a thread's row: it is the next one read. */
    near(host: string, taskId: string) {
      near = keyOf(host, taskId)
      schedule()
    },
    /** What a conversation shows until it has been read in full. */
    tail: (host: string, sessionId: string): HeldTranscript | undefined =>
      tails.get(keyOf(host, sessionId))?.transcript,
    /** The copy this window holds has every row its host sent, as when its view closes. */
    upToDate: (host: string, sessionId: string) => void current.add(keyOf(host, sessionId)),
    /** Whether the copy this window holds is all there is, so it can be drawn without asking first. */
    isCurrent: (host: string, sessionId: string) => current.has(keyOf(host, sessionId)),
    /** The whole conversation is held elsewhere now. */
    opened: (host: string, sessionId: string) => void tails.delete(keyOf(host, sessionId)),
  }
}
