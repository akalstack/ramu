import { rankHosts } from '@ramu/shared/continuation'
import { effortName, providerName } from '@ramu/shared/providers/providers'
import { useComputers } from '../../../workspace/computers'
import { useHostOverviews } from '../../../workspace/hostOverview'
import { useHost } from '../../../workspace/HostProvider'
import { t as translate, useLanguage } from '../../../i18n'
import { useEffect, useSyncExternalStore } from 'react'
import { Button } from '@/components/desktop-button'
import { Bot, ArrowUpRight, Eye, EyeOff, GitFork, GitMerge, MessageCircleDashed, Search, ShieldQuestion } from '@/icons'
import { formatKeys } from '../../../commands'
import { ProviderIcon } from '../../../models/ProviderIcon'
import type { MenuEntry } from '../../../Menu'
import { SessionCheckpointButton } from '../../../chat/SessionCheckpoint'
import { setToolCallDisplay, useToolCallDisplay } from '../../../chat/toolCallDisplay'
import { ThreadFollowersRow, ThreadOriginRow } from './StartedThreads'
import { ThreadCostLine, useThreadCostLine } from '../../../settings/Usage'
import { useModelChoiceName } from '../../../settings/ModelChoice'
import type { ThreadCost } from '@ramu/shared/usageCost'
import type { AgentEvent, AgentSettings, AgentTask } from '@ramu/shared/types'
import { LoginBadge, useThreadLoginBadge } from '../../../models/LoginBadge'
import { AGENT_HEADER_CLASS, GHOST_TEXT_BUTTON_CLASS } from '../styles'
import { InSummary } from '../../../workspace/summarySlot'
import { Pill } from '@/components/tone'
import { openModelList } from '../../../models/modelPickerRequest'
import { AgentRoster } from './AgentRoster'
import { ThreadProgressRow, ThreadResults } from './SummaryRows'
import { Row } from '../../../workspace/summaryParts'
import { clearTitleMenu, publishTitleMenu } from '../../../workspace/titleMenuSlot'

/** Below this width the summary card steps aside (see chat.css), so what it holds moves into the title menu. */
const NARROW = '(max-width: 900px)'

function useNarrow() {
  return useSyncExternalStore(
    (listener) => {
      const query = window.matchMedia(NARROW)
      query.addEventListener('change', listener)
      return () => query.removeEventListener('change', listener)
    },
    () => window.matchMedia(NARROW).matches,
  )
}

/**
 * What sits above a chat. The row itself holds only what waits on the person (Questions) and the prompt history; the
 * thread's own controls (agent, usage, goal, origin, commit) are drawn into the summary card, and its menu actions
 * (find, tool calls, continue, merge back) go into the menu on the thread's title, which the title bar draws.
 */
export function AgentHeader({
  history,
  goal,
  plan = null,
  sessionId,
  cost = null,
  settings,
  pendingQuestionCount,
  showQuestions,
  onToggleQuestions,
  asideMark,
  onToggleAside,
  readOnly = false,
  agentCount,
  agentsRunning,
  agentTasks,
  agentsLive,
  onOpenAgent,
  onStopAgent,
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
  summary = false,
}: {
  history?: React.ReactNode
  /** The thread's goal row, while it has one to show. */
  goal?: React.ReactNode
  /** The agent's latest list of steps. */
  plan?: Extract<AgentEvent, { kind: 'plan' }>['entries'] | null
  sessionId: string
  /** What the thread used so far, shown quietly while the row has room. */
  cost?: ThreadCost | null
  /** What the thread runs on now, for the badge of its login while its provider has several. */
  settings?: Pick<AgentSettings, 'provider' | 'accountId' | 'model' | 'effort'>
  pendingQuestionCount: number
  showQuestions: boolean
  onToggleQuestions: () => void
  /** Whether the thread has an aside, and whether an answer in it is unread on this device. */
  asideMark: 'unread' | 'present' | null
  onToggleAside: () => void
  readOnly?: boolean
  /** Every helper the thread has had, and how many are at work now. */
  agentCount: number
  agentsRunning: number
  agentTasks: AgentTask[]
  agentsLive: boolean
  onOpenAgent: (agentId: string) => void
  onStopAgent: (task: AgentTask) => void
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
  /** Whether this thread is the one on screen, so its controls go into the summary card while it is open. */
  summary?: boolean
}) {
  useLanguage()
  const narrow = useNarrow()
  const toolCalls = useToolCallDisplay(chat ? 'chats' : 'threads')
  const host = useHost()
  const login = useThreadLoginBadge(settings)
  const modelName = useModelChoiceName(settings ?? null)
  const costLine = useThreadCostLine(cost)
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
  const agentLine = settings
    ? [
        providerName(settings.provider),
        settings.model ? modelName : translate('Default model'),
        effortName(settings.effort),
      ]
        .filter(Boolean)
        .join(' · ')
    : ''
  // Past the card's reach (see NARROW), its agent, usage, agents and aside entries wait in the title menu instead.
  const narrowEntries: MenuEntry[] = narrow
    ? [
        ...(agentLine ? [{ key: 'agent-line', heading: agentLine }] : []),
        ...(costLine ? [{ key: 'cost-line', heading: costLine.line }] : []),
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
      ]
    : []
  const view: MenuEntry[] = [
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
    ...narrowEntries,
  ]
  const tail: MenuEntry[] = [
    ...(mergeTarget !== undefined && onMergeBack && !readOnly
      ? [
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
    ...(canContinue ? continueItems : []),
  ]
  // What the entries show; the title bar redraws when it changes and not on every token the conversation renders.
  const signature = JSON.stringify([
    toolCalls,
    chat,
    narrow,
    agentLine,
    costLine?.line,
    agentCount,
    agentsRunning,
    asideLabel,
    mergeTarget,
    !!onMergeBack,
    readOnly,
    canContinue,
    continuing,
    forking,
    otherHosts.map(({ host: computer, suggested, low }) => [computer.id, computer.name, suggested, low]),
  ])
  useEffect(() => {
    if (!summary || !taskId) return
    publishTitleMenu(taskId, signature, { view, tail })
  })
  useEffect(() => {
    if (!summary || !taskId) return
    return () => clearTitleMenu(taskId)
  }, [summary, taskId])
  // The chat's own model bar is the picker: open it on its model list rather than build a second one.
  const changeModel = () => {
    const trigger = document.querySelector<HTMLElement>('.agent-view .model-bar-trigger')
    if (trigger) openModelList(trigger)
  }
  return (
    <div className={AGENT_HEADER_CLASS}>
      {history}
      {/* The thread's own controls live in the summary card, so this row stays calm. */}
      <InSummary slot="agent" shown={summary}>
        {settings && (
          <>
            <Row
              icon={<ProviderIcon provider={settings.provider} size={16} className="flex-none" />}
              value={
                <>
                  {login && <LoginBadge badge={login.badge} name={login.name} size={16} />}
                  {!readOnly && (
                    <Button variant="ghost" size="xs" className="-mr-2 font-normal" onClick={changeModel}>
                      {translate('Change')}
                    </Button>
                  )}
                </>
              }
            >
              <span className="min-w-0 truncate" title={agentLine}>
                {settings.model ? modelName : translate('Default model')}
              </span>
              {effortName(settings.effort) && <Pill>{effortName(settings.effort)}</Pill>}
            </Row>
            <ThreadCostLine cost={cost} className="block px-0 pr-2 pb-1 pl-[34px] whitespace-normal" />
          </>
        )}
      </InSummary>
      <InSummary slot="goal" shown={summary}>
        {goal}
      </InSummary>
      <InSummary slot="progress" shown={summary && !!plan}>
        {plan && <ThreadProgressRow entries={plan} />}
      </InSummary>
      <InSummary slot="agents" shown={summary && agentCount > 0}>
        <AgentRoster
          inline
          tasks={agentTasks}
          live={agentsLive}
          onOpen={(task) => onOpenAgent(task.agentId)}
          onStop={onStopAgent}
          readOnly={readOnly}
        />
      </InSummary>
      <InSummary slot="results" shown={summary && !!taskId}>
        {taskId && <ThreadResults sessionId={sessionId} taskId={taskId} />}
      </InSummary>
      <InSummary slot="origin" shown={summary}>
        <ThreadOriginRow taskId={taskId} />
        <ThreadFollowersRow taskId={taskId} />
      </InSummary>
      <InSummary slot="checkpoint" shown={summary && !chat && !!settings}>
        <SessionCheckpointButton sessionId={sessionId} />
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
    </div>
  )
}
