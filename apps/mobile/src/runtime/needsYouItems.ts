// Needs you's triage list and its one count, so the tab's badge, the app icon and the screen always say
// the same number. No React Native in here, so it is unit tested.
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import type { CheckpointCopy } from '@ramu/shared/continuation'
import type { LearningSnapshot } from '@ramu/shared/types'
import { hostCpuCause, type HostResources } from '@ramu/shared/resources'
import {
  briefRowHost,
  buildNeedsYou,
  briefRows,
  briefRowSubject,
  isHostRow,
  type BriefRow,
  type NeedsYouChat,
  type NeedsYouModel,
  type NeedsYouReview,
} from '@ramu/shared/needsYou'
import { approvalWhere, type ApprovalView } from '@ramu/shared/approvalCard'
import {
  NEEDS_YOU_ORDER,
  TRIAGE_OF_PLACE,
  TRIAGE_ORDER,
  placeOfRow,
  type NeedsYouPlace,
  type TriageGroup,
} from '@ramu/shared/needsYouOrder'
import type { HeldThread } from '@ramu/shared/threadCleanup'

/** What a host's background work holds that Needs you reads. */
interface HostWork {
  learning: LearningSnapshot | null
  resources: HostResources | null
}

/**
 * Needs you's model of `host` (every host when null), from the store's threads and each host's background work. The
 * tab's badge, the app icon and the screen all build it here, so the screen cannot leave out a row the badge counts.
 */
export function needsYouModel(input: {
  host: string | null
  chats: NeedsYouChat[]
  computers: readonly { id: string }[]
  /** Whether the phone reaches the host now; an unreachable host's rows are only what it last saw. */
  online: (id: string) => boolean
  work: (id: string) => HostWork | undefined
  failureSeen: (chat: NeedsYouChat) => boolean
  now: number
}): NeedsYouModel {
  const { computers } = input
  return buildNeedsYou({
    computerId: input.host,
    chats: input.chats,
    online: input.online,
    reviews: computers.flatMap((c) =>
      (input.work(c.id)?.learning?.jobs ?? []).map((job) => ({ computerId: c.id, job })),
    ),
    failureSeen: input.failureSeen,
    lowMemory: computers.flatMap((c) => {
      const low = input.work(c.id)?.resources?.low
      return low ? [{ computerId: c.id, low }] : []
    }),
    lowDisk: computers.flatMap((c) => {
      const low = input.work(c.id)?.resources?.lowDisk
      return low ? [{ computerId: c.id, low }] : []
    }),
    accountEnded: computers.flatMap((c) => {
      const resources = input.work(c.id)?.resources
      const at = resources?.accountEndedAt
      return at ? [{ computerId: c.id, at, byCopy: resources?.accountEndedByCopy }] : []
    }),
    signIns: computers.flatMap((c) =>
      (input.work(c.id)?.resources?.signIns ?? []).map((signIn) => ({ computerId: c.id, signIn })),
    ),
    pairAsks: computers.flatMap((c) =>
      (input.work(c.id)?.resources?.pairAsks ?? []).map((ask) => ({ computerId: c.id, ask })),
    ),
    overloaded: computers.flatMap((c) => {
      const overload = hostCpuCause(input.work(c.id)?.resources)
      // The phone names the thread from its own list where it shows the row.
      return overload ? [{ computerId: c.id, overload, title: '' }] : []
    }),
    now: input.now,
  })
}

/** One item in Needs you, of any kind, with where it goes. */
export type TriageItem = (
  | { kind: 'row'; row: BriefRow }
  | { kind: 'held'; held: HeldThread }
  | { kind: 'learning'; review: NeedsYouReview }
  | { kind: 'stranded'; copy: CheckpointCopy; hosts: string[] }
  | { kind: 'notice'; notice: NeedsYouNotice }
) & {
  /** Unique on the screen. */
  id: string
  place: NeedsYouPlace
  host: string
  /** When it started waiting, or 0 when unknown. */
  at: number
}

const NOTICE_PLACES: Partial<Record<NeedsYouNotice['kind'], NeedsYouPlace>> = {
  reminder: 'reminders',
}

/** Stable unique key for a BriefRow on its host. */
function rowId(host: string, row: BriefRow): string {
  if (isHostRow(row)) return ['row', host, row.kind, briefRowSubject(row)].filter(Boolean).join(':')
  return `row:${host}:thread:${row.chat.taskId}:${row.kind}`
}

/**
 * Everything that waits on the person on `host` (every host when null), in Needs you's one order: thread rows,
 * threads held by cleanup, waiting learning reviews, threads stranded on an offline host and due reminders.
 */
export function triageItems(input: {
  model: Pick<NeedsYouModel, 'waiting' | 'failed' | 'pullRequests' | 'lowMemory'> &
    Partial<Pick<NeedsYouModel, 'lowDisk' | 'accountEnded' | 'signIns' | 'pairAsks' | 'overloaded' | 'learningReviews'>>
  notices: Readonly<Record<string, readonly NeedsYouNotice[] | undefined>>
  host: string | null
  held: readonly { host: string; held: HeldThread }[]
  stranded: readonly { copy: CheckpointCopy; hosts: string[] }[]
}): TriageItem[] {
  const inScope = (id: string) => !input.host || id === input.host
  const items: TriageItem[] = []
  for (const row of briefRows(input.model)) {
    const host = briefRowHost(row)
    items.push({
      kind: 'row',
      row,
      id: rowId(host, row),
      place: placeOfRow(row),
      host,
      at: isHostRow(row) ? 0 : row.chat.lastActiveAt,
    })
  }
  for (const { host, held } of input.held) {
    if (!inScope(host)) continue
    items.push({
      kind: 'held',
      held,
      id: `held:${host}:${held.taskId}`,
      place: 'held',
      host,
      at: held.at,
    })
  }
  for (const review of input.model.learningReviews ?? []) {
    if (!inScope(review.computerId)) continue
    items.push({
      kind: 'learning',
      review,
      id: `learning:${review.computerId}:${review.job.id}`,
      place: 'learning',
      host: review.computerId,
      at: review.job.createdAt,
    })
  }
  for (const { copy, hosts } of input.stranded) {
    const host = hosts[0]!
    items.push({
      kind: 'stranded',
      copy,
      hosts,
      id: `stranded:${copy.hostId}:${copy.taskId}`,
      place: 'stranded',
      host,
      at: copy.recordedAt,
    })
  }
  for (const [host, list] of Object.entries(input.notices)) {
    if (!inScope(host)) continue
    for (const notice of list ?? []) {
      const place = NOTICE_PLACES[notice.kind]
      if (!place) continue
      items.push({
        kind: 'notice',
        notice,
        id: `notice:${host}:${notice.id}`,
        place,
        host,
        at: notice.at,
      })
    }
  }
  const rank = (item: TriageItem) => NEEDS_YOU_ORDER.indexOf(item.place)
  // Thread rows keep their urgency order; the rest are newest first within their place. Sorting is stable.
  return items.sort((a, b) => rank(a) - rank(b) || (a.kind === 'row' && b.kind === 'row' ? 0 : b.at - a.at))
}

/** Needs you's groups in order, each with its items, leaving out empty ones. */
export function triageGroups(items: readonly TriageItem[]): { group: TriageGroup; items: TriageItem[] }[] {
  return TRIAGE_ORDER.map((group) => ({
    group,
    items: items.filter((item) => TRIAGE_OF_PLACE[item.place] === group),
  })).filter((entry) => entry.items.length)
}

/**
 * What an approval's sheet shows so it can be answered there: the exact command or tool input in full (the host already
 * took out every secret it knows), where it runs, and why the agent asks.
 */
export function approvalSheetText(
  permission: { view: ApprovalView; command: string; cwd?: string },
  hostName: string,
): { input: { text: string; code: boolean } | null; where: string; why: string | null } {
  const { details, summary, reason } = permission.view
  const input = details
    ? { text: details.text, code: details.kind === 'code' }
    : summary?.kind === 'code'
      ? { text: summary.text, code: true }
      : permission.command.trim()
        ? { text: permission.command.trim(), code: true }
        : null
  return {
    input,
    where: approvalWhere(hostName, permission.cwd),
    why: reason ?? (summary?.kind === 'text' && summary.text !== input?.text ? summary.text : null),
  }
}

/** How many things wait on the person: Needs you's items, each once. */
export const needsYouItemCount = (input: Parameters<typeof triageItems>[0]) => triageItems(input).length
