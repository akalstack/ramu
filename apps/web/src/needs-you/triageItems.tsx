import type { ReactNode } from 'react'
import {
  briefRowHost,
  briefRowLater,
  briefRowLook,
  canPutAway,
  isHostRow,
  waitsOnAnswer,
  type BriefRow,
} from '@ramu/shared/needsYou'
import { openResources } from '../chat/ResourcesStatus'
import { laterKey, type LaterRequest } from '@ramu/shared/needsYouLater'
import {
  placeOfRow,
  placesOf,
  TRIAGE_OF_PLACE,
  TRIAGE_ORDER,
  type NeedsYouPlace,
  type TriageGroup,
} from '@ramu/shared/needsYouOrder'
import { quietFingerprint, quietTargets, type GoneQuietItem } from '@ramu/shared/goneQuiet'
import {
  AppWindow,
  BellRing,
  CloudOff,
  GitBranch,
  GitPullRequest,
  Mail,
  Cpu,
  HardDrive,
  MemoryStick,
  MessageCircleQuestion,
  Rocket,
} from '@/icons'
import { StatusGlyph } from '@/components/status-glyph'
import { t } from '../i18n'
import { invokeOn } from '../ipc'
import { heldDetail } from './heldDetail'
import { useHostSelection } from '../workspace/HostSelection'
import { openPage } from '../pages/openPage'
import { BriefDetail, useBriefRows } from './Brief'
import { HeldThreads } from './HeldThreads'
import { StrandedThreads } from './StrandedThreads'
import { LiveIncidents } from './LiveIncidents'
import { ArtifactNotices } from './ArtifactNotices'
import { Reminders } from './Reminders'
import { QuietDetail, quietWhy, useOpenQuiet } from './GoneQuiet'
import { heldFingerprint, useNeedsYouItems } from './useNeedsYouItems'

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
  lead: ReactNode
  title: string
  /** One line of what it asks or what happened, shown muted under the row's title. */
  reason: string
  at?: number
  /** Project and host, for the pane's header. */
  where: string
  online: boolean
  /** What Later keeps for it; null for what cannot be put away (what was last seen on an offline host). */
  later: Omit<LaterRequest, 'until'> | null
  open: () => void
  /** The item's step: its details, actions and any answer form, drawn in the pane. */
  detail: ReactNode
  approval?: TriageApproval
  /** Its step answers it with its own Send and Dismiss (or Allow and Deny), so the pane adds no Dismiss of its own. */
  answerable?: boolean
}

/** What waits on the person is marked in the primary accent; what broke keeps the failure dot. */
const needDot = <span className="size-2 rounded-full bg-primary" />
const failedDot = <StatusGlyph status="failed" label={null} />
const QUIET_ICONS = { 'pull-request': GitPullRequest, mail: Mail, thread: MessageCircleQuestion } as const

/**
 * Everything on Waiting as triage rows, in Decide → Failed → Ready for review → Gone quiet, each group in Needs you's
 * one order, then what was last seen on offline hosts (uncounted). The count is `useNeedsYouItems`'s, the badge's.
 */
export function useTriageItems() {
  const items = useNeedsYouItems()
  const brief = useBriefRows()
  const { select } = useHostSelection()
  const openQuiet = useOpenQuiet()
  const computers = items.computers?.computers ?? []
  const many = computers.length > 1
  const hostName = (id: string) => (many ? (computers.find((computer) => computer.id === id)?.name ?? '') : '')
  const online = (id: string) => computers.find((computer) => computer.id === id)?.status === 'connected'
  const openThread = (host: string, taskId: string) => select(host, { kind: 'task', taskId })
  const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ')

  const threadItem = (row: BriefRow, group: TriageItem['group']): TriageItem => {
    const content = brief.content(row)
    const look = briefRowLook(row)
    const host = briefRowHost(row)
    const key = brief.keyOf(row)
    const request = row.kind === 'blocker' ? row.chat.inputSummary?.requests[0] : undefined
    const later = briefRowLater(row)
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
        ) : row.kind === 'overloaded' ? (
          <Cpu size={16} />
        ) : row.kind === 'pull-request' ? (
          <GitPullRequest size={16} />
        ) : look.tone === 'bad' ? (
          failedDot
        ) : (
          needDot
        ),
      title: content.title,
      reason: content.detail,
      ...(content.at ? { at: content.at } : {}),
      where: isHostRow(row) ? hostName(host) : brief.where(host, row.chat.taskId),
      online: online(host),
      later:
        group === 'offline' || !canPutAway(row)
          ? null
          : {
              ...later,
              title: content.title,
              ...(later.target && content.label ? { target: { ...later.target, label: content.label } } : {}),
            },
      open: () =>
        row.kind === 'low-memory'
          ? undefined
          : row.kind === 'low-disk' || row.kind === 'overloaded'
            ? openResources(host)
            : openThread(host, row.chat.taskId),
      detail: <BriefDetail rowKey={key} />,
      ...(request ? { answerable: true } : {}),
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
      lead: <GitBranch size={16} />,
      title: held.title,
      reason: heldDetail(held),
      at: held.at,
      where: hostName(host),
      online: online(host),
      later: { key: laterKey.held(held.taskId), fingerprint: heldFingerprint(held), title: held.title },
      open: () => openThread(host, held.taskId),
      detail: <HeldThreads only={`${host}:${held.taskId}`} />,
    })),
    stranded: items.stranded.map(({ copy, hosts }) => {
      const home = computers.find((computer) => computer.hostId === copy.hostId)
      return {
        id: `stranded:${copy.hostId}:${copy.taskId}`,
        group: 'failed',
        // Its own host is offline, so Later is kept on the first host that can continue it, as on the phone.
        host: hosts[0] ?? '',
        lead: <CloudOff size={16} />,
        title: copy.title,
        reason: t('{0} is offline', { 0: copy.hostName }),
        at: copy.recordedAt,
        where: join(copy.projectName, copy.hostName),
        online: true,
        later: { key: laterKey.stranded(copy.hostId, copy.taskId), fingerprint: '', title: copy.title },
        open: () => home && openThread(home.id, copy.taskId),
        detail: <StrandedThreads only={`${copy.hostId}:${copy.taskId}`} />,
      } satisfies TriageItem
    }),
    incidents: items.incidents.map(({ host, notice }) => ({
      id: `incident:${host}:${notice.id}`,
      group: 'failed',
      host,
      lead: <Rocket size={16} />,
      title: notice.title,
      reason: notice.body,
      at: notice.at,
      where: hostName(host),
      online: online(host),
      later: { key: laterKey.notice(notice.id), fingerprint: String(notice.at), title: notice.title },
      open: () => notice.taskId && openThread(host, notice.taskId),
      detail: <LiveIncidents only={`${host}:${notice.id}`} />,
    })),
    pages: items.pages.map(({ host, notice }) => ({
      id: `page:${host}:${notice.id}`,
      group: 'review',
      host,
      lead: <AppWindow size={16} />,
      title: notice.title,
      reason: notice.body,
      at: notice.at,
      where: hostName(host),
      online: online(host),
      later: { key: laterKey.notice(notice.id), fingerprint: String(notice.at), title: notice.title },
      open: () => notice.artifactId && openPage(notice.artifactId, host),
      detail: <ArtifactNotices only={`${host}:${notice.id}`} />,
    })),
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
      later: { key: laterKey.notice(notice.id), fingerprint: String(notice.at), title: notice.title },
      open: () => notice.taskId && openThread(host, notice.taskId),
      detail: <Reminders only={`${host}:${notice.id}`} />,
    })),
    quiet: items.model.quiet.map(({ computerId: host, item }) => quietItem(host, item)),
  }
  function quietItem(host: string, item: GoneQuietItem): TriageItem {
    const Icon = QUIET_ICONS[item.kind]
    return {
      id: `quiet:${host}:${item.id}`,
      group: 'quiet',
      host,
      lead: <Icon size={16} />,
      title: item.title || t('(no subject)'),
      reason: quietWhy(item),
      at: item.since,
      where: brief.quietWhere(host, item),
      online: online(host),
      later: waitsOnAnswer(item.blocker)
        ? null
        : {
            key: laterKey.quiet(item.id),
            fingerprint: quietFingerprint(item),
            title: item.title,
            target: { ...quietTargets(item)[0]!, ...(item.repo ? { label: item.repo } : {}) },
          },
      open: () => openQuiet(host, item),
      detail: <QuietDetail host={host} item={item} />,
    }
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
