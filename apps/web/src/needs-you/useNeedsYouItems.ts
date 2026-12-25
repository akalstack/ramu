import { useEffect, useMemo } from 'react'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import type { HeldThread } from '@ramu/shared/threadCleanup'
import { briefRows } from '@ramu/shared/needsYou'
import { needsYouCount, rowsByPlace, type NeedsYouPlace } from '@ramu/shared/needsYouOrder'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { useLearningReviews } from '../learning/learningQueries'
import { useContinuable } from '../work/continueFromCheckpoint'
import { useComputers } from '../workspace/computers'
import { shareRead } from '../lib/shareValues'
import { onHostEvent } from '../workspace/workspace'
import { useNeedsYouModel } from './useNeedsYou'

/**
 * Everything that waits on the person across every host, in Needs you's one order: thread rows (questions, approvals,
 * failures, pull requests, host resource actions), held threads, waiting learning reviews, stranded threads
 * and due reminders, and their one count. The rail's badge, a thread's Next waiting and the Needs you page all
 * read it, so they always agree.
 */
export function useNeedsYouItems() {
  const connected = (useComputers()?.computers ?? []).filter((c) => c.status === 'connected').map((c) => c.id)
  const reviews = useLearningReviews(connected)
  const { model, hosts, computers, visit } = useNeedsYouModel({ everyHost: true, reviews })
  const heldReads = useQueries({
    queries: connected.map((host) => ({
      queryKey: ipcQueryKeyOn(host, 'threads.held'),
      queryFn: () => queryInvokerFor(host)('threads.held'),
      refetchInterval: 60_000,
      structuralSharing: shareRead,
    })),
  })
  const noticeReads = useQueries({
    queries: connected.map((host) => ({
      queryKey: ipcQueryKeyOn(host, 'notices.list'),
      queryFn: () => queryInvokerFor(host)('notices.list'),
      refetchInterval: 60_000,
      structuralSharing: shareRead,
    })),
  })
  const queries = useQueryClient()
  const hostKey = connected.join('\0')
  useEffect(() => {
    const ids = hostKey.split('\0').filter(Boolean)
    const offs = ids.flatMap((host) => {
      const heldKey = ipcQueryKeyOn(host, 'threads.held')
      return [
        // Each list lands under the host that sent it, whichever host the window shows.
        onHostEvent(host, 'notices:changed', (list) => queries.setQueryData(ipcQueryKeyOn(host, 'notices.list'), list)),
        // A held thread kept or pushed on another device changes the thread lists; one not held now waits for the poll.
        onHostEvent(host, 'workspace:changed', () => {
          if (queries.getQueryData<HeldThread[]>(heldKey)?.length) void queries.invalidateQueries({ queryKey: heldKey })
        }),
      ]
    })
    return () => offs.forEach((off) => off())
  }, [hostKey, queries])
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
  const reminders = notices('reminder')
  const counts: Record<NeedsYouPlace, number> = {
    questions: groups.questions.length,
    approvals: groups.approvals.length,
    goals: groups.goals.length,
    held: held.length,
    learning: model.learningReviews.length,
    stranded: stranded.length,
    failed: groups.failed.length,
    reviews: groups.reviews.length,
    other: groups.other.length,
    reminders: reminders.length,
  }
  return {
    model,
    hosts,
    computers,
    visit,
    rows,
    groups,
    held,
    stranded,
    reminders,
    counts,
    count: needsYouCount(counts),
  }
}
