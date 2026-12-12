// Needs you's triage list and its one count, so the tab's badge, the app icon and the screen's Waiting tab always say
// the same number. No React Native in here, so it is unit tested.
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import type { CheckpointCopy } from '@ramu/shared/continuation'
import {
  quietFingerprint,
  quietInput,
  quietTargets,
  type GoneQuietItem,
  type NotUrgentTarget,
  type QuietSnapshot,
} from '@ramu/shared/goneQuiet'
import type { LearningSnapshot } from '@ramu/shared/types'
import { hostCpuCause, type HostResources } from '@ramu/shared/resources'
import {
  briefRowHost,
  buildNeedsYou,
  briefRowLater,
  canPutAway,
  waitsOnAnswer,
  briefRows,
  isHostRow,
  type BriefRow,
  type NeedsYouChat,
  type NeedsYouModel,
} from '@ramu/shared/needsYou'
import { approvalWhere, type ApprovalView } from '@ramu/shared/approvalCard'
import { laterKey } from '@ramu/shared/needsYouLater'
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
  quiet: QuietSnapshot | null
}

/** Each host's gone quiet snapshot, for the Needs you model. */
export const quietHosts = (
  computers: readonly { id: string }[],
  state: (id: string) => Pick<HostWork, 'quiet'> | undefined,
) =>
  computers.flatMap((c) => {
    const snapshot = state(c.id)?.quiet
    return snapshot ? [{ computerId: c.id, snapshot }] : []
  })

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
    overloaded: computers.flatMap((c) => {
      const overload = hostCpuCause(input.work(c.id)?.resources)
      // The phone names the thread from its own list where it shows the row.
      return overload ? [{ computerId: c.id, overload, title: '' }] : []
    }),
    now: input.now,
    ...quietInput(quietHosts(computers, input.work), input.now),
  })
}

/** Whether the person put an item in Later on its host and it has not come back yet. */
export type LaterCheck = (host: string, key: string, fingerprint: string) => boolean

/** What Later keeps for an item: the host that keeps it, its key, what "until it changes" compares, and its kind. */
export interface LaterHandle {
  host: string
  key: string
  fingerprint: string
  target?: NotUrgentTarget
}

/** One item on Waiting, of any kind, with where it goes and how it is put in Later. */
export type TriageItem = (
  | { kind: 'row'; row: BriefRow }
  | { kind: 'held'; held: HeldThread }
  | { kind: 'stranded'; copy: CheckpointCopy; hosts: string[] }
  | { kind: 'notice'; notice: NeedsYouNotice }
  | { kind: 'quiet'; item: GoneQuietItem }
) & {
  /** Unique on the screen. */
  id: string
  place: NeedsYouPlace
  host: string
  /** When it started waiting, or 0 when unknown. */
  at: number
  /** Null for what an agent is stopped on until the person answers, which is answered rather than put away. */
  later: LaterHandle | null
}

const NOTICE_PLACES: Partial<Record<NeedsYouNotice['kind'], NeedsYouPlace>> = {
  incident: 'incidents',
  artifact: 'pages',
  reminder: 'reminders',
}

/**
 * Everything that waits on the person on `host` (every host when null), in Needs you's one order: thread rows (already
 * without what is in Later, by the model), threads held by cleanup, threads stranded on an offline host, live apps
 * down, what pinned pages raised, due reminders and what has gone quiet. Held threads, stranded threads and notices
 * in Later are left out here.
 */
export function triageItems(input: {
  model: Pick<NeedsYouModel, 'waiting' | 'failed' | 'pullRequests' | 'lowMemory' | 'quiet'> &
    Partial<Pick<NeedsYouModel, 'lowDisk'>>
  notices: Readonly<Record<string, readonly NeedsYouNotice[] | undefined>>
  host: string | null
  held: readonly { host: string; held: HeldThread }[]
  stranded: readonly { copy: CheckpointCopy; hosts: string[] }[]
  later?: LaterCheck
}): TriageItem[] {
  const later = input.later ?? (() => false)
  const inScope = (id: string) => !input.host || id === input.host
  const items: TriageItem[] = []
  for (const row of briefRows(input.model)) {
    const host = briefRowHost(row)
    const handle = briefRowLater(row)
    items.push({
      kind: 'row',
      row,
      id: `row:${host}:${handle.key}`,
      place: placeOfRow(row),
      host,
      at: isHostRow(row) ? 0 : row.chat.lastActiveAt,
      later: canPutAway(row) ? { host, ...handle } : null,
    })
  }
  for (const { host, held } of input.held) {
    if (!inScope(host)) continue
    const handle = { host, key: laterKey.held(held.taskId), fingerprint: `${held.reason}:${held.due}` }
    if (later(host, handle.key, handle.fingerprint)) continue
    items.push({
      kind: 'held',
      held,
      id: `held:${host}:${held.taskId}`,
      place: 'held',
      host,
      at: held.at,
      later: handle,
    })
  }
  for (const { copy, hosts } of input.stranded) {
    const key = laterKey.stranded(copy.hostId, copy.taskId)
    // Its own host is offline, so Later is kept on a host that can continue it.
    if (hosts.some((host) => later(host, key, ''))) continue
    const host = hosts[0]!
    items.push({
      kind: 'stranded',
      copy,
      hosts,
      id: `stranded:${copy.hostId}:${copy.taskId}`,
      place: 'stranded',
      host,
      at: copy.recordedAt,
      later: { host, key, fingerprint: '' },
    })
  }
  for (const [host, list] of Object.entries(input.notices)) {
    if (!inScope(host)) continue
    for (const notice of list ?? []) {
      const place = NOTICE_PLACES[notice.kind]
      if (!place || (place === 'pages' && !notice.artifactId)) continue
      const handle = { host, key: laterKey.notice(notice.id), fingerprint: String(notice.at) }
      if (later(host, handle.key, handle.fingerprint)) continue
      items.push({
        kind: 'notice',
        notice,
        id: `notice:${host}:${notice.id}`,
        place,
        host,
        at: notice.at,
        later: handle,
      })
    }
  }
  for (const { computerId: host, item } of input.model.quiet) {
    const target = quietTargets(item)[0]!
    items.push({
      kind: 'quiet',
      item,
      id: `quiet:${host}:${item.id}`,
      place: 'quiet',
      host,
      at: item.since,
      later: waitsOnAnswer(item.blocker)
        ? null
        : {
            host,
            key: laterKey.quiet(item.id),
            fingerprint: quietFingerprint(item),
            target: { ...target, ...(item.repo ? { label: item.repo } : {}) },
          },
    })
  }
  const rank = (item: TriageItem) => NEEDS_YOU_ORDER.indexOf(item.place)
  // Thread rows keep their urgency order; the rest are newest first within their place. Sorting is stable.
  return items.sort((a, b) => rank(a) - rank(b) || (a.kind === 'row' && b.kind === 'row' ? 0 : b.at - a.at))
}

/** Waiting's groups in order, each with its items, leaving out empty ones. */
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

/** How many things wait on the person: Waiting's items, each once. */
export const needsYouItemCount = (input: Parameters<typeof triageItems>[0]) => triageItems(input).length
