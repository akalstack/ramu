import type { AgentEvent, StartedThread, ThreadReportOrigin } from '../types'
import { messageSender } from './messageSender'
import type { ThreadQuestionEvent } from './threadQuestions'
import { collapseReports } from './threadReports'

/** What a transcript entry means for the rows of started threads, named by the caller's own key for it. */
export type ReportEntry<K> =
  | { key: K; kind: 'started'; threads: readonly StartedThread[] }
  | { key: K; kind: 'reports'; reports: readonly ThreadReportOrigin[]; at?: number }
  | { key: K; kind: 'question'; question: Pick<ThreadQuestionEvent, 'taskId' | 'open'> }
  /** A thread that waited for room has started. */
  | { key: K; kind: 'began'; taskId: string }
  /** The person wrote: what comes after belongs to a later part of the conversation. */
  | { key: K; kind: 'person' }

/** What has come back from a started thread since its row was drawn. */
export interface RowNews<K> {
  report?: ThreadReportOrigin
  /** When the report arrived. */
  at?: number
  /** The entry of the question it asks now, or asked last. */
  question?: K
}

export interface ReportPlaces<K> {
  /** By the entry that started them, then by `threadKey`: what each started thread's own row shows. */
  rows: ReadonlyMap<K, ReadonlyMap<string, RowNews<K>>>
  /**
   * The reports a report entry still draws where it arrived, for an entry that has any on a started row; none left
   * means the entry draws nothing. An entry not listed draws all of its reports.
   */
  left: ReadonlyMap<K, readonly ThreadReportOrigin[]>
  /** The questions, and the starts after a wait, that a started row shows; they draw nothing where they arrived. */
  asked: ReadonlySet<K>
}

/** A thread named on a card or a report: its id is the other host's when it runs there. */
export const threadKey = (thread: { taskId: string; host?: string }) => `${thread.host ?? ''}:${thread.taskId}`

/**
 * Where each report and question of a started thread is drawn. Until the person writes again, a thread is one row that
 * changes in place: its report and question go to the row that started it. Once the conversation has moved on, that
 * row is out of view, so they get a row where they arrive.
 */
export function placeReports<K>(entries: Iterable<ReportEntry<K>>): ReportPlaces<K> {
  const rows = new Map<K, Map<string, RowNews<K>>>()
  const left = new Map<K, ThreadReportOrigin[]>()
  const asked = new Set<K>()
  /** The entry whose row each thread has now. */
  let open = new Map<string, K>()
  const news = (start: K, thread: string) => {
    const row = rows.get(start) ?? new Map<string, RowNews<K>>()
    rows.set(start, row)
    const held = row.get(thread) ?? {}
    row.set(thread, held)
    return held
  }
  for (const entry of entries) {
    if (entry.kind === 'person') open = new Map()
    else if (entry.kind === 'started') {
      for (const thread of entry.threads) if (thread.taskId) open.set(threadKey(thread), entry.key)
    } else if (entry.kind === 'began') {
      if (open.has(threadKey(entry))) asked.add(entry.key)
    } else if (entry.kind === 'question') {
      const thread = threadKey(entry.question)
      const start = open.get(thread)
      if (start === undefined) continue
      news(start, thread).question = entry.key
      asked.add(entry.key)
    } else {
      const rest: ThreadReportOrigin[] = []
      for (const report of entry.reports) {
        const thread = threadKey(report)
        const start = open.get(thread)
        if (start === undefined) {
          rest.push(report)
          continue
        }
        const held = news(start, thread)
        held.report = held.report ? collapseReports([held.report, report])[0]! : report
        if (entry.at !== undefined) held.at = entry.at
      }
      if (rest.length < entry.reports.length) left.set(entry.key, rest)
    }
  }
  return { rows, left, asked }
}

/** What an event means for started rows, or null when it means nothing to them. */
export function reportEntry<K>(key: K, event: AgentEvent): ReportEntry<K> | null {
  if (event.kind === 'threads-started') return { key, kind: 'started', threads: event.threads }
  if (event.kind === 'thread-question') return { key, kind: 'question', question: event }
  if (event.kind === 'thread-room-started') return { key, kind: 'began', taskId: event.taskId }
  if (event.kind !== 'user') return null
  return messageEntry(key, event.from, event.at)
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
