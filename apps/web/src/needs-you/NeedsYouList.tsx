import { briefRows, type BriefRow, type ThreadBriefRow } from '@ramu/shared/needsYou'
import { lowMemoryDetail } from '@ramu/shared/resources'
import { lowDiskDetail } from '@ramu/shared/storage'
import { openResources } from '../chat/ResourcesStatus'
import {
  Pin,
  Rocket,
  BellOff,
  BellRing,
  CircleAlert,
  CircleX,
  CloudOff,
  GitBranch,
  GitPullRequest,
  Inbox,
  HardDrive,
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
import { useEffect, useRef, type ReactNode } from 'react'
import { placesOf, TRIAGE_ORDER, TRIAGE_TITLES, type NeedsYouPlace, type TriageGroup } from '@ramu/shared/needsYouOrder'
import { useNeedsYouItems } from './useNeedsYouItems'
import { heldDetail } from './heldDetail'
import { quietWhy } from './GoneQuiet'
import { adjacentItem } from '@ramu/shared/navigation'
import { sectionOf } from '@ramu/shared/sections'
import { registerSidebarCycle } from '../navigation/sidebarCycle'
import { useHostSelection } from '../workspace/HostSelection'
import { saveNeedsYouTab } from './navigation'
import { openPage } from '../pages/openPage'

/** Asks the overview in Needs you's center to show one of its tabs. */
export const NEEDS_YOU_TAB_EVENT = 'ramu:needs-you-tab'

const GROUP_ICONS: Record<TriageGroup, typeof CircleAlert> = {
  decide: MessageCircleQuestion,
  failed: CircleX,
  review: GitPullRequest,
  quiet: BellOff,
}

/**
 * Needs you's list beside a thread opened from it: everything waiting on the person across hosts, under Waiting's groups
 * (Decide, Failed, Ready for review, Gone quiet), so the first row's count, the Waiting tab and the rail's badge are one
 * number, and Next and Previous thread walk it. A thread is listed once under its most urgent reason, as the thread
 * list's own row; opening one shows it in the center on its request. The first row goes back to the inbox. What was
 * learned and what was last seen on offline hosts follow, uncounted.
 */
export function NeedsYouList() {
  useLanguage()
  const ws = useWorkspace()
  const items = useNeedsYouItems()
  const computers = items.computers?.computers ?? []
  const reviews = useLearningReviews(computers.filter((c) => c.status === 'connected').map((c) => c.id))
  const { model } = useNeedsYouModel({ everyHost: true, reviews })
  const sources = useHostThreads(computers)
  const lastSeen = briefRows(model.offline)
  const many = computers.length > 1
  const hostName = (id: string) => (many ? (computers.find((computer) => computer.id === id)?.name ?? '') : '')
  const overview = () => ws.showSection('needs-you', null)
  const { activeHost, select } = useHostSelection()
  const openTab = (tab: 'waiting' | 'learned') => {
    saveNeedsYouTab(tab)
    window.dispatchEvent(new Event(NEEDS_YOU_TAB_EVENT))
    overview()
  }
  // The threads in the order drawn, for Next and Previous thread.
  const order: { key: string; open: () => void }[] = []
  const openThread = (host: string, taskId: string) => select(host, { kind: 'task', taskId, section: 'needs-you' })

  const threadRow = (row: ThreadBriefRow) => {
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
  const diskRow = (row: Extract<BriefRow, { kind: 'low-disk' }>) => {
    const { computerId, low } = row.disk
    const name = computers.find((computer) => computer.id === computerId)?.name ?? ''
    return (
      <ListRow
        key={`disk:${computerId}`}
        icon={<HardDrive />}
        title={t('{0} is almost out of disk space', { 0: name })}
        status={lowDiskDetail(low)
          .map((line) => t(line.text, line.values))
          .join(' · ')}
        attention
        onClick={() => openResources(computerId)}
      />
    )
  }
  const rowsOf = (rows: BriefRow[]) =>
    rows
      .map((row) =>
        row.kind === 'low-memory' ? memoryRow(row) : row.kind === 'low-disk' ? diskRow(row) : threadRow(row),
      )
      .filter((row) => row !== null)
  const meta = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ')
  const drawn: Record<NeedsYouPlace, ReactNode[]> = {
    questions: rowsOf(items.groups.questions),
    approvals: rowsOf(items.groups.approvals),
    held: items.held.map(({ host, held }) => (
      <ListRow
        key={`held:${host}:${held.taskId}`}
        icon={<GitBranch />}
        title={held.title}
        status={meta(heldDetail(held), hostName(host))}
        attention
        selected={ws.ui.activeTaskId === held.taskId && host === activeHost}
        onClick={() => openThread(host, held.taskId)}
      />
    )),
    stranded: items.stranded.map(({ copy }) => {
      const home = computers.find((computer) => computer.hostId === copy.hostId)
      return (
        <ListRow
          key={`stranded:${copy.hostId}:${copy.taskId}`}
          icon={<CloudOff />}
          title={copy.title}
          status={t('{0} is offline', { 0: copy.hostName })}
          attention
          onClick={() => (home ? openThread(home.id, copy.taskId) : overview())}
        />
      )
    }),
    incidents: items.incidents.map(({ host, notice }) => (
      <ListRow
        key={`incident:${host}:${notice.id}`}
        icon={<Rocket />}
        title={notice.title}
        status={meta(notice.body, hostName(host))}
        attention
        onClick={() => (notice.taskId ? openThread(host, notice.taskId) : overview())}
      />
    )),
    pages: items.pages.map(({ host, notice }) => (
      <ListRow
        key={`page:${host}:${notice.id}`}
        icon={<Pin />}
        title={notice.title}
        status={meta(notice.body, hostName(host))}
        attention
        onClick={() => (notice.artifactId ? openPage(notice.artifactId, host) : overview())}
      />
    )),
    failed: rowsOf(items.groups.failed),
    reviews: rowsOf(items.groups.reviews),
    goals: rowsOf(items.groups.goals),
    other: rowsOf(items.groups.other),
    reminders: items.reminders.map(({ host, notice }) => (
      <ListRow
        key={`reminder:${host}:${notice.id}`}
        icon={<BellRing />}
        title={notice.title}
        status={meta(notice.body, hostName(host))}
        onClick={overview}
      />
    )),
    // Gone quiet items open where their next step is from the page, which says why each one waits.
    quiet: model.quiet.map(({ computerId, item }) => (
      <ListRow
        key={`quiet:${computerId}:${item.id}`}
        icon={<BellOff />}
        title={item.title}
        status={meta(quietWhy(item), hostName(computerId))}
        onClick={() => (item.taskId ? openThread(computerId, item.taskId) : openTab('waiting'))}
      />
    )),
  }
  const current = ws.ui.activeTaskId ? `${activeHost}:${ws.ui.activeTaskId}` : null
  useListCycle(order, current, sectionOf(ws.ui.sidebar) === 'needs-you')
  const learned = model.learnedCount

  return (
    <SectionList label={t('Needs you')}>
      <ListRow
        icon={<Inbox />}
        title={t('Needs you')}
        status={items.count ? t('{0} waiting on you', { 0: items.count }) : t('Nothing waits on you')}
        trailing={
          items.count > 0 && (
            <span className="flex-none text-caption tabular-nums text-muted-foreground">{items.count}</span>
          )
        }
        selected={!ws.ui.activeTaskId}
        onClick={() => openTab('waiting')}
      />
      {TRIAGE_ORDER.map((group) => {
        const rows = placesOf(group).flatMap((place) => drawn[place])
        return rows.length ? (
          <ListGroup
            key={group}
            id={`needs-you:${group}`}
            title={t(TRIAGE_TITLES[group])}
            icon={GROUP_ICONS[group]}
            count={rows.length}
          >
            {rows}
          </ListGroup>
        ) : null
      })}
      {learned > 0 && (
        // Counted on its own tab, not with what waits on the person.
        <ListRow
          icon={<Sparkles />}
          title={t('Learned')}
          status={t('{0} waiting for Apply', { 0: learned })}
          onClick={() => openTab('learned')}
        />
      )}
      {lastSeen.length > 0 && (
        // What this window last saw on hosts it cannot reach: listed apart and left out of the badge.
        <ListGroup
          id="needs-you:offline"
          title={t('Last seen on offline hosts')}
          icon={WifiOff}
          count={lastSeen.length}
        >
          {rowsOf(lastSeen)}
        </ListGroup>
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
