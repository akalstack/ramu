import type { ReactNode } from 'react'
import { briefRowHost, briefRowLook, isHostRow, type BriefRow } from '@ramu/shared/needsYou'
import { reasonDestination, reasonText, rowReasons, type NeedsYouReason } from '@ramu/shared/needsYouReasons'
import { learningLine, suggestionText } from '@ramu/shared/learningReviews'
import {
  placeOfRow,
  placesOf,
  TRIAGE_OF_PLACE,
  TRIAGE_ORDER,
  type NeedsYouPlace,
  type TriageGroup,
} from '@ramu/shared/needsYouOrder'
import {
  BellRing,
  CloudOff,
  Cpu,
  GitBranch,
  GitPullRequest,
  HardDrive,
  MemoryStick,
  Sparkles,
  UserRound,
  KeyRound,
  Smartphone,
} from '@/icons'
import { StatusGlyph } from '@/components/status-glyph'
import { t } from '../i18n'
import { invokeOn } from '../ipc'
import { useHostSelection } from '../workspace/HostSelection'
import { BriefDetail, useBriefRows } from './Brief'
import { HeldThreads } from './HeldThreads'
import { LearningReviewDetail } from './LearningReviews'
import { StrandedThreads } from './StrandedThreads'
import { Reminders } from './Reminders'
import { useNeedsYouItems } from './useNeedsYouItems'

/** An approval the detail pane answers with the one approval card. */
export interface TriageApproval {
  sessionId: string
  requestId: string
  /** The host's name, which the card shows with the agent's folder. */
  hostName: string
  question: string
  allow: () => Promise<unknown>
  deny: () => Promise<unknown>
}

/** One row of the triage inbox, with what its detail pane shows and does. */
export interface TriageItem {
  id: string
  group: TriageGroup | 'offline'
  host: string
  /** What the row is about: a thread's repository, or the kind of thing a host reports. */
  lead: ReactNode
  /** How a thread's row stands, at its end; its lead says only which thread it is. */
  state?: ReactNode
  title: string
  /** One line of what it asks or what happened, shown muted under the row's title. */
  reason: string
  at?: number
  /** Project and host, for the pane's header. */
  where: string
  online: boolean
  /** Opens the item's thread; omitted when the item has no thread to open. */
  open?: () => void
  /** The item's step: its details, actions and any answer form, drawn in the pane. */
  detail: ReactNode
  approval?: TriageApproval
}

/** What waits on the person is marked in the primary accent; what broke keeps the failure dot. */
const needDot = <span className="size-2 rounded-full bg-primary" />
const failedDot = <StatusGlyph status="failed" label={null} />

/**
 * Everything in Needs you as triage rows, in Decide → Failed → Ready for review, each group in Needs you's one order,
 * then what was last seen on offline hosts (uncounted). The count is `useNeedsYouItems`'s, the badge's.
 */
export function useTriageItems() {
  const items = useNeedsYouItems()
  const brief = useBriefRows()
  const { select } = useHostSelection()
  const computers = items.computers?.computers ?? []
  const many = computers.length > 1
  const hostName = (id: string) => (many ? (computers.find((computer) => computer.id === id)?.name ?? '') : '')
  const online = (id: string) => computers.find((computer) => computer.id === id)?.status === 'connected'
  const hostData = (id: string) => items.hosts.find((entry) => entry.id === id)?.data
  const openThread = (host: string, taskId: string, reason?: NeedsYouReason) =>
    select(host, reasonDestination(taskId, reason))
  const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ')

  const threadItem = (row: BriefRow, group: TriageItem['group']): TriageItem => {
    const content = brief.content(row)
    const look = briefRowLook(row)
    const host = briefRowHost(row)
    const key = brief.keyOf(row)
    const request = row.kind === 'blocker' ? row.chat.inputSummary?.requests[0] : undefined
    const reply = (allow: boolean, scope: 'once' | 'thread') => () =>
      invokeOn(host, 'agent.replyPermission', request!.sessionId, request!.requestId, allow, undefined, scope)
    return {
      id: `row:${key}`,
      group,
      host,
      lead:
        row.kind === 'low-memory' ? (
          <MemoryStick size={16} />
        ) : row.kind === 'low-disk' ? (
          <HardDrive size={16} />
        ) : row.kind === 'account-ended' ? (
          <UserRound size={16} />
        ) : row.kind === 'sign-in' ? (
          <KeyRound size={16} />
        ) : row.kind === 'pair-ask' ? (
          <Smartphone size={16} />
        ) : row.kind === 'overloaded' ? (
          <Cpu size={16} />
        ) : (
          brief.mark(host, row.chat.taskId)
        ),
      ...(isHostRow(row)
        ? {}
        : {
            state:
              row.kind === 'pull-request' ? <GitPullRequest size={16} /> : look.tone === 'bad' ? failedDot : needDot,
          }),
      title: content.title,
      reason: content.detail,
      ...(content.at ? { at: content.at } : {}),
      where: isHostRow(row) ? hostName(host) : brief.where(host, row.chat.taskId),
      online: online(host),
      ...(isHostRow(row) ? {} : { open: () => openThread(host, row.chat.taskId, rowReasons(row)[0]) }),
      detail: <BriefDetail rowKey={key} />,
      ...(request?.kind === 'approval'
        ? {
            approval: {
              sessionId: request.sessionId,
              requestId: request.requestId,
              hostName: computers.find((computer) => computer.id === host)?.name ?? '',
              question: content.detail,
              allow: reply(true, 'once'),
              deny: reply(false, 'once'),
            },
          }
        : {}),
    }
  }

  const byPlace: Record<NeedsYouPlace, TriageItem[]> = {
    questions: [],
    approvals: [],
    goals: [],
    failed: [],
    reviews: [],
    other: [],
    held: items.held.map(({ host, held }) => ({
      id: `held:${host}:${held.taskId}`,
      group: 'decide',
      host,
      lead: brief.mark(host, held.taskId, held.projectId),
      state: <GitBranch size={16} />,
      title: held.title,
      reason: reasonText({ kind: 'held', held }, t),
      at: held.at,
      where: hostName(host),
      online: online(host),
      open: () => openThread(host, held.taskId),
      detail: <HeldThreads only={`${host}:${held.taskId}`} />,
    })),
    learning: items.model.learningReviews.flatMap((review) => {
      const line = learningLine(review.job)
      if (!line) return []
      const taskId = hostData(review.computerId)?.agents.find((agent) => agent.id === review.job.sessionId)?.taskId
      const where = hostName(review.computerId)
      return [
        {
          id: `learning:${review.computerId}:${review.job.id}`,
          group: 'decide' as const,
          host: review.computerId,
          lead: <Sparkles size={16} />,
          title: review.job.sessionTitle ?? t('Thread'),
          reason: suggestionText(line, t),
          at: review.job.createdAt,
          where,
          online: online(review.computerId),
          ...(taskId
            ? {
                open: () =>
                  select(review.computerId, {
                    kind: 'task',
                    taskId,
                    sessionId: review.job.sessionId,
                    ...(review.job.seq > 0 ? { sourceSeq: review.job.seq } : {}),
                  }),
              }
            : {}),
          detail: (
            <LearningReviewDetail
              review={review}
              taskId={taskId}
              where={where || undefined}
              online={online(review.computerId)}
            />
          ),
        },
      ]
    }),
    stranded: items.stranded.map(({ copy, hosts }) => {
      const home = computers.find((computer) => computer.hostId === copy.hostId)
      return {
        id: `stranded:${copy.hostId}:${copy.taskId}`,
        group: 'failed',
        host: hosts[0] ?? '',
        lead: <CloudOff size={16} />,
        title: copy.title,
        reason: t('{0} is offline', { 0: copy.hostName }),
        at: copy.recordedAt,
        where: join(copy.projectName, copy.hostName),
        online: true,
        ...(home ? { open: () => openThread(home.id, copy.taskId) } : {}),
        detail: <StrandedThreads only={`${copy.hostId}:${copy.taskId}`} />,
      } satisfies TriageItem
    }),
    reminders: items.reminders.map(({ host, notice }) => ({
      id: `reminder:${host}:${notice.id}`,
      group: 'decide',
      host,
      lead: <BellRing size={16} />,
      title: notice.title,
      reason: notice.body !== notice.title ? notice.body : '',
      at: notice.at,
      where: hostName(host),
      online: online(host),
      ...(notice.taskId ? { open: () => openThread(host, notice.taskId!) } : {}),
      detail: <Reminders only={`${host}:${notice.id}`} />,
    })),
  }
  for (const row of items.rows) {
    const place = placeOfRow(row)
    byPlace[place].push(threadItem(row, TRIAGE_OF_PLACE[place]))
  }
  const groups = TRIAGE_ORDER.map((group) => ({
    group,
    items: placesOf(group).flatMap((place) => byPlace[place]),
  })).filter((entry) => entry.items.length)
  const offline = brief.lastSeen.map((row) => threadItem(row, 'offline'))
  return { items, groups, offline }
}
