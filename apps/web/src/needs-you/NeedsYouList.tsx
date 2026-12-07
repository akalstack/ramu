import { briefRows, type BriefRow } from '@ramu/shared/needsYou'
import { lowMemoryDetail } from '@ramu/shared/resources'
import {
  BellOff,
  CircleAlert,
  CircleX,
  GitPullRequest,
  Inbox,
  MemoryStick,
  MessageCircleQuestion,
  Sparkles,
  WifiOff,
} from '@/icons'
import { t, useLanguage } from '../i18n'
import { ListGroup, ListRow, SectionList } from '../navigation/SectionLayout'
import { useWorkspace } from '../workspace/workspace'
import { useHostThreads, MergedRow, type HostThreads } from '../work/hostThreads'
import { useLearningReviews } from '../learning/learningQueries'
import { rowRequest } from '../sidebar/projects/NeedsYouAction'
import { useNeedsYouModel } from './useNeedsYou'
import { useEffect, useRef } from 'react'
import { adjacentItem } from '@ramu/shared/navigation'
import { sectionOf } from '@ramu/shared/sections'
import { registerSidebarCycle } from '../navigation/sidebarCycle'
import { useHostSelection } from '../workspace/HostSelection'
import { saveNeedsYouTab } from './navigation'

/** Asks the overview in Needs you's center to show one of its tabs. */
export const NEEDS_YOU_TAB_EVENT = 'ramu:needs-you-tab'

type Group = 'asks' | 'failed' | 'pulls' | 'other' | 'offline'

const groupOf = (row: BriefRow): Group =>
  row.kind === 'failure'
    ? 'failed'
    : row.kind === 'pull-request'
      ? 'pulls'
      : row.kind === 'blocker'
        ? row.blocker.kind === 'approval' || row.blocker.kind === 'connector' || row.blocker.kind === 'question'
          ? 'asks'
          : row.blocker.kind === 'verification-failed'
            ? 'failed'
            : 'other'
        : 'other'

/**
 * Needs you's list: every thread waiting on the person across hosts, once each under its most urgent reason, as the
 * thread list's own rows with their one-click answers. Opening one shows the thread in the center on its request; the
 * overview (Brief, reminders, held and stranded threads, what was learned) is the first row.
 */
export function NeedsYouList() {
  useLanguage()
  const ws = useWorkspace()
  const { computers: all } = useNeedsYouModel()
  const computers = all?.computers ?? []
  const reviews = useLearningReviews(computers.filter((c) => c.status === 'connected').map((c) => c.id))
  const { model } = useNeedsYouModel({ everyHost: true, reviews })
  const sources = useHostThreads(computers)
  const rows = briefRows(model)
  const lastSeen = briefRows(model.offline)
  const many = computers.length > 1
  const overview = () => ws.showSection('needs-you', null)
  const { activeHost, select } = useHostSelection()
  // The threads in the order drawn, for Next and Previous thread.
  const order: { key: string; open: () => void }[] = []

  const threadRow = (row: Exclude<BriefRow, { kind: 'low-memory' }>) => {
    const source = sources.find((entry) => entry.host === row.chat.computerId)
    const task = source?.tasks.find((entry) => entry.id === row.chat.taskId)
    if (!source || !task) return null
    const key = `${source.host}:${task.id}`
    order.push({
      key,
      open: () => {
        if (source.host !== activeHost) select(source.host, { kind: 'task', taskId: task.id, section: 'needs-you' })
        focusRequest(source, task.id, row.chat.sessionId)
      },
    })
    return (
      <MergedRow
        key={key}
        task={task}
        source={source}
        onOpen={() => focusRequest(source, task.id, row.chat.sessionId)}
      />
    )
  }
  const memoryRow = (row: Extract<BriefRow, { kind: 'low-memory' }>) => {
    const { computerId, low } = row.memory
    const name = computers.find((computer) => computer.id === computerId)?.name ?? ''
    return (
      <ListRow
        key={`memory:${computerId}`}
        icon={<MemoryStick />}
        title={t('{0} is low on memory', { 0: name })}
        status={lowMemoryDetail(low)
          .map((line) => t(line.text, line.values))
          .join(' · ')}
        attention
        onClick={overview}
      />
    )
  }
  const groups: { key: Group; title: string; icon: typeof CircleAlert; rows: BriefRow[] }[] = [
    { key: 'asks', title: t('Approvals and questions'), icon: MessageCircleQuestion, rows },
    { key: 'failed', title: t('Failed'), icon: CircleX, rows },
    { key: 'pulls', title: t('Pull requests'), icon: GitPullRequest, rows },
    { key: 'other', title: t('Other'), icon: CircleAlert, rows },
    // What this window last saw on hosts it cannot reach: listed apart and left out of the badge.
    { key: 'offline', title: t('Last seen on offline hosts'), icon: WifiOff, rows: lastSeen },
  ]

  const groupRows = groups.map((group) => ({
    group,
    // Counted from the rows drawn, so a thread whose row cannot be drawn yet is not counted either.
    items: group.rows
      .filter((row) => group.key === 'offline' || groupOf(row) === group.key)
      .map((row) => (row.kind === 'low-memory' ? memoryRow(row) : threadRow(row)))
      .filter((row) => row !== null),
  }))
  const current = ws.ui.activeTaskId ? `${activeHost}:${ws.ui.activeTaskId}` : null
  useListCycle(order, current, sectionOf(ws.ui.sidebar) === 'needs-you')

  return (
    <SectionList label={t('Needs you')}>
      <ListRow
        icon={<Inbox />}
        title={t('Overview')}
        status={many ? t('Brief, reminders and cleanup on every host') : t('Brief, reminders and cleanup')}
        selected={!ws.ui.activeTaskId}
        onClick={overview}
      />
      {groupRows.map(({ group, items }) => {
        const learned = group.key === 'other' ? model.learnedCount : 0
        // Gone quiet items have no thread row of their own here; one row says how many and opens them.
        const quiet = group.key === 'other' ? model.quiet.length : 0
        if (!items.length && !learned && !quiet) return null
        return (
          <ListGroup
            key={group.key}
            id={`needs-you:${group.key}`}
            title={group.title}
            icon={group.icon}
            count={items.length + quiet + (learned ? 1 : 0)}
          >
            {items}
            {quiet > 0 && (
              <ListRow
                icon={<BellOff />}
                title={t('Gone quiet')}
                status={t(quiet === 1 ? '1 waiting for days' : '{0} waiting for days', { 0: quiet })}
                attention
                onClick={() => {
                  saveNeedsYouTab('brief')
                  window.dispatchEvent(new Event(NEEDS_YOU_TAB_EVENT))
                  overview()
                }}
              />
            )}
            {learned > 0 && (
              <ListRow
                icon={<Sparkles />}
                title={t('Learned')}
                status={t('{0} waiting for Apply', { 0: learned })}
                onClick={() => {
                  saveNeedsYouTab('learned')
                  window.dispatchEvent(new Event(NEEDS_YOU_TAB_EVENT))
                  overview()
                }}
              />
            )}
          </ListGroup>
        )
      })}
      {!rows.length && !lastSeen.length && !model.learnedCount && !model.quiet.length && (
        <p className="m-0 px-2 py-1 text-caption text-muted-foreground">{t('Nothing waits on you')}</p>
      )}
    </SectionList>
  )
}

/**
 * Registers Next and Previous thread for the list while it is shown. Once the thread on screen leaves the list (it was
 * answered), Next is the one that moved up into its place.
 */
function useListCycle(order: { key: string; open: () => void }[], current: string | null, shown: boolean) {
  const latest = useRef({ order, current, lastIndex: null as number | null })
  const at = current ? order.findIndex((entry) => entry.key === current) : -1
  latest.current = { order, current, lastIndex: at >= 0 ? at : latest.current.lastIndex }
  useEffect(() => {
    if (!shown) return
    return registerSidebarCycle((delta) => {
      const { order: rows, current: key, lastIndex } = latest.current
      const next = adjacentItem(
        rows.map((entry) => entry.key),
        key,
        delta,
        lastIndex,
      )
      if (next && next !== key) rows.find((entry) => entry.key === next)?.open()
    })
  }, [shown])
}

/**
 * Keeps an opened thread in Needs you on the host it lives on, and scrolls it to the request it waits on. Another
 * host's store is switched to by the row itself; its section is set here, since that store may have been elsewhere.
 */
function focusRequest(source: HostThreads, taskId: string, sessionId: string | null) {
  const store = source.store
  if (!store) return
  store.showSection('needs-you', taskId)
  const task = store.tasks.find((entry) => entry.id === taskId)
  const request = task ? rowRequest(task) : null
  if (request)
    store.openView(taskId, { kind: 'agent', sessionId: request.sessionId, focusRequestId: request.requestId })
  else if (sessionId) store.openView(taskId, { kind: 'agent', sessionId })
}
