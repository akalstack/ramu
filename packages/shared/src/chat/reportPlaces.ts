import type { AgentEvent, StartedThread, ThreadReportOrigin } from '../types'
import { messageSender } from './messageSender'
import type { ThreadQuestionEvent } from './threadQuestions'
import { threadNoteOf } from './threadNotes'
import { collapseReports } from './threadReports'

/** What a transcript entry means for the rows of started threads, named by the caller's own key for it. */
export type ReportEntry<K> =
  | { key: K; kind: 'started'; threads: readonly StartedThread[] }
  | { key: K; kind: 'reports'; reports: readonly ThreadReportOrigin[]; at?: number }
  | { key: K; kind: 'question'; question: Pick<ThreadQuestionEvent, 'taskId' | 'open'> }
  /** A thread that waited for room has started. */
  | { key: K; kind: 'began'; taskId: string }
  /** A thread was marked done or archived. */
  | { key: K; kind: 'noted'; taskId: string }
  /** The person wrote: what comes after belongs to a later part of the conversation. */
  | { key: K; kind: 'person' }

/** What has come back from a started thread since its row was drawn. */
export interface RowNews<K> {
  report?: ThreadReportOrigin
  /** When the report arrived. */
  at?: number
  /** The entry of the question it asks now, or asked last. */
  question?: K
  /** The entry that marked it done or archived it, which the row offers to undo. */
  note?: K
}

export interface ReportPlaces<K> {
  /** By the entry that started or first reported them, then by `threadKey`: what has come since for that row. */
  rows: ReadonlyMap<K, ReadonlyMap<string, RowNews<K>>>
  /**
   * The reports a report entry still draws where it arrived, for an entry that has any on a started row; none left
   * means the entry draws nothing. An entry not listed draws all of its reports.
   */
  left: ReadonlyMap<K, readonly ThreadReportOrigin[]>
  /** The questions, late starts and notes that a thread's row shows; they draw nothing where they arrived. */
  asked: ReadonlySet<K>
  /** By entry, the threads whose card is further up: here they are one small line about what came since. */
  later: ReadonlyMap<K, ReadonlySet<string>>
  /** By entry, the threads with a newer card further down, which speaks for the thread now. */
  older: ReadonlyMap<K, ReadonlySet<string>>
}

/** A thread named on a card or a report: its id is the other host's when it runs there. */
export const threadKey = (thread: { taskId: string; host?: string }) => `${thread.host ?? ''}:${thread.taskId}`

/**
 * Where each report, question and note of a thread is drawn. A thread has one card, at the entry that first showed it,
 * and it never moves. Until the person writes again, everything that comes goes to that card, which changes in place.
 * Once the conversation has moved on the card is out of view, so news also gets a small line where it arrives, and what
 * follows in that part of the conversation goes to that line.
 */
export function placeReports<K>(entries: Iterable<ReportEntry<K>>): ReportPlaces<K> {
  const rows = new Map<K, Map<string, RowNews<K>>>()
  const left = new Map<K, ThreadReportOrigin[]>()
  const asked = new Set<K>()
  const later = new Map<K, Set<string>>()
  const older = new Map<K, Set<string>>()
  /** The entry of each thread's newest card. */
  const newest = new Map<string, K>()
  /** The entry whose row each thread has now, with the report it was drawn for. */
  let open = new Map<string, { entry: K; report?: ThreadReportOrigin }>()
  /** The thread the last entry was about, while nothing about another came after it. */
  let last: string | null = null
  const carded = new Set<string>()
  /** Gives a thread its row here: its card, or a line when it has one further up. */
  const place = (thread: string, entry: K, report?: ThreadReportOrigin) => {
    open.set(thread, { entry, ...(report ? { report } : {}) })
    const before = newest.get(thread)
    if (before !== undefined && before !== entry) older.set(before, (older.get(before) ?? new Set()).add(thread))
    newest.set(thread, entry)
    if (!carded.has(thread)) carded.add(thread)
    else later.set(entry, (later.get(entry) ?? new Set()).add(thread))
  }
  const news = (start: K, thread: string) => {
    const row = rows.get(start) ?? new Map<string, RowNews<K>>()
    rows.set(start, row)
    const held = row.get(thread) ?? {}
    row.set(thread, held)
    return held
  }
  for (const entry of entries) {
    if (entry.kind === 'person') {
      open = new Map()
      last = null
      continue
    }
    const about: string[] =
      entry.kind === 'started'
        ? entry.threads.map(threadKey)
        : entry.kind === 'reports'
          ? entry.reports.map(threadKey)
          : [threadKey(entry.kind === 'question' ? entry.question : entry)]
    const before = last
    last = about.length === 1 ? about[0]! : null
    if (entry.kind === 'started') {
      // Started or messaged again right after its own card, it is the same news: that card already says how it stands.
      if (about.length === 1 && about[0] === before && open.has(before) && !entry.threads[0]!.error) {
        asked.add(entry.key)
        continue
      }
      for (const thread of entry.threads) if (thread.taskId) place(threadKey(thread), entry.key)
    } else if (entry.kind === 'began') {
      if (open.has(threadKey(entry))) asked.add(entry.key)
    } else if (entry.kind === 'noted') {
      const row = open.get(threadKey(entry))
      if (!row) continue
      news(row.entry, threadKey(entry)).note = entry.key
      asked.add(entry.key)
    } else if (entry.kind === 'question') {
      const thread = threadKey(entry.question)
      const row = open.get(thread)
      if (!row) {
        // Its card from here on, so what follows changes it rather than adding another below.
        if (entry.question.open) place(thread, entry.key)
        continue
      }
      news(row.entry, thread).question = entry.key
      asked.add(entry.key)
    } else {
      const rest: ThreadReportOrigin[] = []
      for (const report of entry.reports) {
        const thread = threadKey(report)
        const row = open.get(thread)
        if (!row) {
          rest.push(report)
          place(thread, entry.key, report)
          continue
        }
        const held = news(row.entry, thread)
        const earlier = held.report ?? row.report
        held.report = earlier ? collapseReports([earlier, report])[0]! : report
        if (entry.at !== undefined) held.at = entry.at
      }
      if (rest.length < entry.reports.length) left.set(entry.key, rest)
    }
  }
  return { rows, left, asked, later, older }
}

/** The threads of starts drawn as one group that have a newer card outside it. */
export function olderInGroup<K>(
  places: ReportPlaces<K>,
  starts: readonly { key: K; threads: readonly { taskId: string; host?: string }[] }[],
): Set<string> {
  const isOlder = (key: K, thread: string) => !!places.older.get(key)?.has(thread)
  const threads = new Set(starts.flatMap((start) => start.threads.map(threadKey)))
  for (const start of starts)
    for (const thread of start.threads) if (!isOlder(start.key, threadKey(thread))) threads.delete(threadKey(thread))
  return threads
}

/** What an event means for started rows, or null when it means nothing to them. */
export function reportEntry<K>(key: K, event: AgentEvent): ReportEntry<K> | null {
  if (event.kind === 'threads-started') return { key, kind: 'started', threads: event.threads }
  if (event.kind === 'thread-question') return { key, kind: 'question', question: event }
  if (event.kind === 'thread-room-started') return { key, kind: 'began', taskId: event.taskId }
  const note = threadNoteOf(event)
  if (note) return { key, kind: 'noted', taskId: note.taskId }
  if (event.kind !== 'user') return null
  return messageEntry(key, event.from, event.at)
}

/** Whether an event draws a card of a thread on this host. */
export function showsThread(event: AgentEvent, taskId: string): boolean {
  const entry = reportEntry(null, event)
  const threads =
    entry?.kind === 'started'
      ? entry.threads
      : entry?.kind === 'reports'
        ? entry.reports
        : entry?.kind === 'question'
          ? [entry.question]
          : []
  return threads.some((thread) => threadKey(thread) === threadKey({ taskId }))
}

/** The same for a message, by who sent it. */
export function messageEntry<K>(
  key: K,
  from: Extract<AgentEvent, { kind: 'user' }>['from'],
  at?: number,
): ReportEntry<K> | null {
  if (from?.kind === 'thread-report') {
    const { also, request: _request, ...first } = from
    return { key, kind: 'reports', reports: collapseReports([first, ...(also ?? [])]), ...(at ? { at } : {}) }
  }
  const sender = messageSender(from).kind
  return sender === 'person' || sender === 'channel' ? { key, kind: 'person' } : null
}
