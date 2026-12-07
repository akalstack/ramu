import { useMemo } from 'react'
import { useQueries } from '@tanstack/react-query'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import type { HeldThread } from '@ramu/shared/threadCleanup'
import { briefRows } from '@ramu/shared/needsYou'
import { needsYouCount, rowsByPlace, type NeedsYouPlace } from '@ramu/shared/needsYouOrder'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { useContinuable } from '../work/continueFromCheckpoint'
import { useNeedsYouModel } from './useNeedsYou'

/**
 * Everything that waits on the person across every host, in Needs you's one order: thread rows (questions, approvals,
 * failures, pull requests), held threads, stranded threads, live apps down, what pinned pages raised, reminders and what has gone quiet, and
 * their one count. The
 * rail's badge, the list beside the page and the page's tab all read it, so they always agree. Each read is the one its
 * section makes, so nothing is asked twice.
 */
export function useNeedsYouItems() {
  const { model, hosts, computers, visit, quiet } = useNeedsYouModel({ everyHost: true })
  const connected = (computers?.computers ?? []).filter((c) => c.status === 'connected').map((c) => c.id)
  const heldReads = useQueries({
    queries: connected.map((host) => ({
      queryKey: ipcQueryKeyOn(host, 'threads.held'),
      queryFn: () => queryInvokerFor(host)('threads.held'),
      refetchInterval: 60_000,
    })),
  })
  const noticeReads = useQueries({
    queries: connected.map((host) => ({
      queryKey: ipcQueryKeyOn(host, 'notices.list'),
      queryFn: () => queryInvokerFor(host)('notices.list'),
      refetchInterval: 60_000,
    })),
  })
  const { entries: stranded } = useContinuable({ stuck: true })
  const rows = useMemo(() => briefRows(model), [model])
  const groups = useMemo(() => rowsByPlace(rows), [rows])
  const held: { host: string; held: HeldThread }[] = connected.flatMap((host, index) =>
    (heldReads[index]?.data ?? []).map((entry) => ({ host, held: entry })),
  )
  const notices = (kind: NeedsYouNotice['kind']) =>
    connected
      .flatMap((host, index) =>
        (noticeReads[index]?.data ?? []).filter((notice) => notice.kind === kind).map((notice) => ({ host, notice })),
      )
      .sort((a, b) => b.notice.at - a.notice.at)
  const incidents = notices('incident')
  const pages = notices('artifact')
  const reminders = notices('reminder')
  const counts: Record<NeedsYouPlace, number> = {
    questions: groups.questions.length,
    approvals: groups.approvals.length,
    held: held.length,
    stranded: stranded.length,
    incidents: incidents.length,
    pages: pages.length,
    failed: groups.failed.length,
    reviews: groups.reviews.length,
    other: groups.other.length,
    reminders: reminders.length,
    quiet: model.quiet.length,
  }
  return {
    model,
    hosts,
    computers,
    visit,
    quiet,
    rows,
    groups,
    held,
    stranded,
    incidents,
    pages,
    reminders,
    counts,
    count: needsYouCount(counts),
  }
}
