import { rankHosts } from '@ramu/shared/continuation'
import { useComputers } from '../../../workspace/computers'
import { useHostOverviews } from '../../../workspace/hostOverview'
import { useWorkspace } from '../../../workspace/workspace'
import { useHost } from '../../../workspace/HostProvider'
import { t as translate, useLanguage } from '../../../i18n'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import {
  Bot,
  ArrowUpRight,
  Eye,
  EyeOff,
  GitFork,
  GitMerge,
  LoaderCircle,
  MessageCircleDashed,
  MoreHorizontal,
  Search,
  ShieldQuestion,
  SlidersHorizontal,
} from '@/icons'
import type { Task } from '@ramu/shared/types'
import { formatKeys } from '../../../commands'
import { CommitPushButton } from '../../../git/CommitPushButton'
import { Menu, type MenuEntry } from '../../../Menu'
import { SessionCheckpointButton } from '../../../chat/SessionCheckpoint'
import { setToolCallDisplay, useToolCallDisplay } from '../../../chat/toolCallDisplay'
import { StartedThreadCounts, ThreadFollowersChip, ThreadOriginChip } from './StartedThreads'
import { ThreadCostLine } from '../../../settings/Usage'
import type { ThreadCost } from '@ramu/shared/usageCost'
import type { AgentSettings } from '@ramu/shared/types'
import { LoginBadge, useThreadLoginBadge } from '../../../models/LoginBadge'
import { useOpenThreadMenu } from '../../../workspace/threadMenu'
import { useReportBackMenu } from '../../../workspace/stopReporting'
import { AGENT_HEADER_CLASS, AGENT_HEADER_COMPACT_CLASS, GHOST_TEXT_BUTTON_CLASS, ICON_BUTTON_CLASS } from '../styles'
import { InSummary } from '../../../workspace/summarySlot'
import { newHeaderFit, nextHeaderFit, rowContentWidth } from '../lib/headerFit'

/**
 * Whether the header row needs its compact form to stay one line. Its own width and every item's are watched, since a
 * chip appearing or its counts growing changes what fits as much as the thread narrowing does.
 */
function useCompactHeader() {
  const ref = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    const row = ref.current
    if (!row) return
    let fit = newHeaderFit()
    const measure = () => {
      fit = nextHeaderFit(fit, { content: rowContentWidth(row), width: row.clientWidth })
      setCompact(fit.compact)
    }
    const sizes = new ResizeObserver(measure)
    const watch = () => {
      sizes.disconnect()
      sizes.observe(row)
      for (const item of Array.from(row.children)) sizes.observe(item)
      measure()
    }
    const items = new MutationObserver(watch)
    items.observe(row, { childList: true })
    watch()
    return () => {
      items.disconnect()
      sizes.disconnect()
    }
  }, [])
  return [ref, compact] as const
}

/**
 * **More actions**: the header's own entries with the same thread actions the thread's row offers (rename, pin, pull
 * requests, mark done, archive, stop reporting back…), set apart from them by a divider. Those come from the thread's
 * menu, so the phone's and the list's stay in step.
 */
function MoreMenu({
  task,
  reportBack,
  busy,
  build,
}: {
  task: Task | undefined
  /** What the thread reports to, for a thread whose menu is not available yet. */
  reportBack: MenuEntry[]
  busy: boolean
  build: (thread: MenuEntry[]) => MenuEntry[]
}) {
  return task ? (
    <ThreadMoreMenu task={task} busy={busy} build={build} />
  ) : (
    <MoreButton busy={busy} items={build(reportBack)} />
  )
}

function ThreadMoreMenu({
  task,
  busy,
  build,
}: {
  task: Task
  busy: boolean
  build: (thread: MenuEntry[]) => MenuEntry[]
}) {
  const menu = useOpenThreadMenu(task)
  return (
    <>
      <MoreButton
        busy={busy}
        items={build(menu.entries.length ? [{ key: 'sep-thread', separator: true }, ...menu.entries] : [])}
      />
      {menu.dialogs}
    </>
  )
}

function MoreButton({ busy, items }: { busy: boolean; items: MenuEntry[] }): ReactNode {
  return (
    <Menu
      label={translate('More actions')}
      icon={
        busy ? (
          <LoaderCircle size={14} className="spin [animation:spin_0.9s_linear_infinite]" />
        ) : (
          <MoreHorizontal size={14} />
        )
      }
      className={ICON_BUTTON_CLASS}
      align="end"
      items={items}
    />
  )
}

/**
 * The toolbar above a chat: thread-level actions only (changes, checkpoint, Questions while any wait, Aside,
 * the agents panel with how many are at work, find and more). Live helpers and background work are also in the
 * composer tray, beside the message box.
 */
export function AgentHeader({
  history,
  goal,
  sessionId,
  cost = null,
  settings,
  pendingQuestionCount,
  showQuestions,
  onToggleQuestions,
  asideOpen,
  asideMark,
  onToggleAside,
  readOnly = false,
  agentCount,
  agentsRunning,
  agentsOpen,
  onToggleAgents,
  onFind,
  taskId,
  canContinue,
  continuing,
  onContinue,
  onContinueOnHost,
  mergeTarget,
  onMergeBack,
  forking = false,
  latestRequest,
  chat = false,
  onChangeModel,
  summary = false,
}: {
  history?: React.ReactNode
  /** The thread's goal chip, while it has one to show. */
  goal?: React.ReactNode
  sessionId: string
  /** What the thread used so far, shown quietly while the row has room. */
  cost?: ThreadCost | null
  /** What the thread runs on now, for the badge of its login while its provider has several. */
  settings?: Pick<AgentSettings, 'provider' | 'accountId'>
  pendingQuestionCount: number
  showQuestions: boolean
  onToggleQuestions: () => void
  asideOpen: boolean
  /** Whether the thread has an aside, and whether an answer in it is unread on this device. */
  asideMark: 'unread' | 'present' | null
  onToggleAside: () => void
  readOnly?: boolean
  /** Every helper the thread has had, and how many are at work now. */
  agentCount: number
  agentsRunning: number
  agentsOpen: boolean
  onToggleAgents: () => void
  onFind: () => void
  /** The chat's checkout, for Changes and Commit & push. */
  taskId?: string
  canContinue: boolean
  continuing: boolean
  onContinue: () => void
  onContinueOnHost: (hostId: string) => void
  /** The title of the thread this one was forked from, which Merge back sends the fork's outcome to. */
  mergeTarget?: string
  onMergeBack?: () => void
  /** A Fork from here on one of this thread's replies is starting its thread. */
  forking?: boolean
  /** The person's latest message, for suggesting a host whose platform it names. */
  latestRequest?: string
  /** One of the person's chats: it has no project, so changes, commits and checkpoints are left out. */
  chat?: boolean
  /** Opens bulk model/login change for this chat and its nested threads. */
  onChangeModel?: () => void
  /** Whether this thread is the one on screen, so its controls go into the summary card while it is open. */
  summary?: boolean
}) {
  useLanguage()
  const [row, compact] = useCompactHeader()
  const toolCalls = useToolCallDisplay(chat ? 'chats' : 'threads')
  const host = useHost()
  const reportBack = useReportBackMenu(taskId)
  const login = useThreadLoginBadge(settings)
  const task = useWorkspace().task(taskId ?? '')
  const computers = useComputers()
  const connected = (computers?.computers ?? []).filter(
    (computer) => computer.id !== host.id && computer.status === 'connected',
  )
  const overviews = useHostOverviews(connected.map((computer) => computer.id))
  const otherHosts = rankHosts(
    connected.map((computer, index) => ({ ...computer, resources: overviews[index]?.data?.resources })),
    latestRequest ?? '',
  )
  const continueItems = [
    {
      key: 'continue',
      disabled: readOnly || continuing,
      label: (
        <>
          <GitFork size={13} /> {chat ? translate('Continue in new chat') : translate('Continue in new thread')}
        </>
      ),
      onSelect: onContinue,
    },
    // One entry however many hosts there are: the best match for the latest request, with the others to pick from in
    // the dialog it opens. A chat stays on its host: there it would arrive as a thread, not a chat.
    ...otherHosts.slice(0, chat ? 0 : 1).map(({ host: computer, suggested, low }) => ({
      key: `continue:${computer.id}`,
      disabled: readOnly,
      label: (
        <>
          <ArrowUpRight size={13} />{' '}
          {otherHosts.length === 1
            ? translate('Continue on {0}', { 0: computer.name })
            : translate('Continue on another host…')}
          {otherHosts.length === 1 && computer.resources?.platform && (
            <span className="text-muted-foreground">
              {' '}
              · {[computer.resources.platform, ...(computer.resources.testDevices ?? [])].join(', ')}
            </span>
          )}
          {otherHosts.length > 1 && (
            <span className="text-muted-foreground">
              {' '}
              · {computer.name}
              {suggested ? ` · ${translate('Suggested')}` : ''}
            </span>
          )}
          {low && <span className="text-need"> · {translate('Low memory')}</span>}
        </>
      ),
      onSelect: () => onContinueOnHost(computer.id),
    })),
  ]
  const asideLabel =
    asideMark === 'unread'
      ? translate('Aside, new answer')
      : asideMark === 'present'
        ? translate('Aside, has questions')
        : translate('Aside')
  const agentsLabel = agentsRunning
    ? translate('Agents, {0} running', { 0: agentsRunning })
    : chat
      ? translate('Agents, {0} in this chat', { 0: agentCount })
      : translate('Agents, {0} in this thread', { 0: agentCount })
  // Narrow, Aside and the agents panel move into More; what waits on the person stays in the row: the
  // questions, and an aside with an answer not yet read. The composer tray still shows agents at work.
  const asideInRow = !compact || asideMark === 'unread'
  const moved = compact
    ? [
        ...(asideInRow
          ? []
          : [
              {
                key: 'aside',
                label: (
                  <>
                    <MessageCircleDashed size={13} /> {asideLabel}
                  </>
                ),
                keys: formatKeys('mod+shift+a'),
                onSelect: onToggleAside,
              },
            ]),
        ...(agentCount > 0
          ? [
              {
                key: 'agents',
                label: (
                  <>
                    <Bot size={13} /> {agentsLabel}
                  </>
                ),
                keys: formatKeys('mod+alt+a'),
                onSelect: onToggleAgents,
              },
            ]
          : []),
      ]
    : []
  return (
    <div
      ref={row}
      className={cn(AGENT_HEADER_CLASS, compact && AGENT_HEADER_COMPACT_CLASS)}
      data-compact={compact || undefined}
    >
      {history}
      {/* The thread's own controls live in the summary card, so this row stays calm. */}
      <InSummary shown={summary}>
        {goal}
        {!chat && taskId && !readOnly && <CommitPushButton taskId={taskId} />}
        {!chat && <SessionCheckpointButton sessionId={sessionId} />}
        <ThreadOriginChip taskId={taskId} />
        <ThreadFollowersChip taskId={taskId} />
        <StartedThreadCounts taskId={taskId} />
        <ThreadCostLine cost={cost} />
        {login && <LoginBadge badge={login.badge} name={login.name} size={16} />}
      </InSummary>
      <span className="grow flex-1 min-w-0 text-left" />
      {pendingQuestionCount > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className={GHOST_TEXT_BUTTON_CLASS}
          aria-pressed={showQuestions}
          onClick={onToggleQuestions}
        >
          <ShieldQuestion size={14} />
          <span className="header-label">{translate('Questions · ')}</span>
          {pendingQuestionCount}
        </Button>
      )}
      {asideInRow && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={cn(
            ICON_BUTTON_CLASS,
            'asides-chip relative aria-pressed:bg-hover aria-pressed:text-foreground',
            asideMark && 'text-foreground',
          )}
          aria-pressed={asideOpen}
          aria-label={asideLabel}
          title={`${chat ? translate('Side questions about this chat') : translate('Side questions about this thread')} (${formatKeys('mod+shift+a')})`}
          onClick={onToggleAside}
        >
          <MessageCircleDashed size={14} />
          {/* A thread with an aside shows the icon at full strength; an unread answer adds an accent badge in the
            button's corner, clear of the bubble's stroke. */}
          {asideMark === 'unread' && (
            <span aria-hidden="true" className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-(--primary)" />
          )}
        </Button>
      )}
      {!compact && agentCount > 0 && (
        <Button
          variant="ghost"
          size={agentsRunning ? 'sm' : 'icon-xs'}
          className={`${agentsRunning ? GHOST_TEXT_BUTTON_CLASS : ICON_BUTTON_CLASS} agents-chip tabular-nums aria-pressed:bg-hover aria-pressed:text-foreground`}
          aria-pressed={agentsOpen}
          aria-label={agentsLabel}
          title={`${chat ? translate('All agents in this chat') : translate('All agents in this thread')} (${formatKeys('mod+alt+a')})`}
          onClick={onToggleAgents}
        >
          <Bot size={14} />
          {agentsRunning > 0 && <span className="text-caption text-brand">{agentsRunning}</span>}
        </Button>
      )}
      {/* Always in its place, waiting while the thread loads: appearing later moved every button beside it. */}
      <MoreMenu
        task={task}
        reportBack={reportBack.entries}
        busy={continuing || forking}
        build={(thread) => [
          // The window's own search finds across Ramu; this one finds in this conversation, so it waits here with ⌘F.
          {
            key: 'find',
            label: (
              <>
                <Search size={13} /> {translate('Find in conversation')}
              </>
            ),
            keys: formatKeys('mod+f'),
            onSelect: onFind,
          },
          // The same device choice as Settings › Appearance, here where the person reads, for every chat or every thread at once, as this one is.
          {
            key: 'tool-calls',
            label:
              toolCalls === 'shown' ? (
                <>
                  <EyeOff size={13} /> {translate('Hide tool calls')}
                </>
              ) : (
                <>
                  <Eye size={13} /> {translate('Show tool calls')}
                </>
              ),
            onSelect: () => setToolCallDisplay(chat ? 'chats' : 'threads', toolCalls === 'shown' ? 'hidden' : 'shown'),
          },
          ...moved,
          ...(chat && onChangeModel && !readOnly
            ? [
                {
                  key: 'change-model',
                  label: (
                    <>
                      <SlidersHorizontal size={13} /> {translate('Change model for this chat and its threads…')}
                    </>
                  ),
                  onSelect: onChangeModel,
                },
              ]
            : []),
          ...thread,
          ...(mergeTarget !== undefined && onMergeBack && !readOnly
            ? [
                { key: 'sep-merge', separator: true as const },
                {
                  key: 'merge-back',
                  label: (
                    <>
                      <GitMerge size={13} /> {translate('Merge back into {0}', { 0: mergeTarget })}
                    </>
                  ),
                  onSelect: onMergeBack,
                },
              ]
            : []),
          ...(canContinue ? [{ key: 'sep-continue', separator: true as const }, ...continueItems] : []),
        ]}
      />
      {reportBack.dialog}
    </div>
  )
}

/**
 * The toolbar of a thread that is still being started: the same row, with Aside and More waiting for the thread, so the
 * conversation under it is already where the thread will show it.
 */
export function StartingAgentHeader() {
  useLanguage()
  return (
    <div className={AGENT_HEADER_CLASS}>
      <span className="grow flex-1 min-w-0 text-left" />
      <Button variant="ghost" size="icon-xs" className={ICON_BUTTON_CLASS} aria-label={translate('Aside')} disabled>
        <MessageCircleDashed size={14} />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        className={ICON_BUTTON_CLASS}
        aria-label={translate('More actions')}
        disabled
      >
        <MoreHorizontal size={14} />
      </Button>
    </div>
  )
}
