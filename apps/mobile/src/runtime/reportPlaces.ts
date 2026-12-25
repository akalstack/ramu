import { messageEntry, placeReports, type ReportEntry, type ReportPlaces } from '@ramu/shared/chat/reportPlaces'
import type { TranscriptItem } from './types'

const read = new WeakMap<readonly TranscriptItem[], ReportPlaces<string>>()

/** Where each report and question of a started thread is drawn, by row id; read once for a thread's rows. */
export function reportPlacesOf(items: readonly TranscriptItem[]): ReportPlaces<string> {
  let places = read.get(items)
  if (!places) {
    places = placeReports(items.flatMap(entriesOf))
    read.set(items, places)
  }
  return places
}

function entriesOf(item: TranscriptItem): ReportEntry<string>[] {
  if (item.kind === 'summary') return item.items.flatMap(entriesOf)
  if (item.kind === 'threads') return [{ key: item.id, kind: 'started', threads: item.threads }]
  if (item.kind === 'thread-question') return [{ key: item.id, kind: 'question', question: item }]
  if (item.kind === 'note' && item.thread?.kind === 'thread-room-started')
    return [{ key: item.id, kind: 'began', taskId: item.thread.taskId }]
  if (item.kind === 'note' && item.thread) return [{ key: item.id, kind: 'noted', taskId: item.thread.taskId }]
  if (item.kind !== 'user') return []
  const entry = messageEntry(item.id, item.from, item.at || undefined)
  return entry ? [entry] : []
}
