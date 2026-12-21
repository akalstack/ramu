import { rankHosts } from '@ramu/shared/continuation'
import { effortName, providerName } from '@ramu/shared/providers/providers'
import { useComputers } from '../../../workspace/computers'
import { useHostOverviews } from '../../../workspace/hostOverview'
import { useHost } from '../../../workspace/HostProvider'
import { t as translate, useLanguage } from '../../../i18n'
import { useSyncExternalStore } from 'react'
import { Button } from '@/components/desktop-button'
import { ShieldQuestion } from '@/icons'
import { ProviderIcon } from '../../../models/ProviderIcon'
import { SessionCheckpointButton } from '../../../chat/SessionCheckpoint'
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
import { usePublishedHeading, useThreadScreen } from '../../../workspace/threadScreen'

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
  onOpenAside,
  readOnly = false,
  agentCount,
  agentsRunning,
  agentTasks,
  agentsLive,
  onOpenAgent,
  onStopAgent,
  onFind,
  taskId,
  canContinue,
  onContinue,
  onContinueOnHost,
  onMergeBack,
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
  onOpenAside: () => void
  readOnly?: boolean
  /** Every helper the thread has had, and how many are at work now. */
  agentCount: number
  agentsRunning: number
  agentTasks: AgentTask[]
  agentsLive: boolean
  onOpenAgent: (agentId: string) => void
  onStopAgent: (task: AgentTask) => void
  onFind: () => void
  /** The chat's checkout, for Changes and Commit & push. */
  taskId?: string
  canContinue: boolean
  onContinue: () => void
  onContinueOnHost: (hostId: string) => void
  /** Sends a fork's outcome to the thread it came from; absent for any other thread. */
  onMergeBack?: () => void
  /** The person's latest message, for suggesting a host whose platform it names. */
  latestRequest?: string
  /** One of the person's chats: it has no project, so changes, commits and checkpoints are left out. */
  chat?: boolean
  /** Whether this thread is the one on screen, so its controls go into the summary card while it is open. */
  summary?: boolean
}) {
  useLanguage()
  const narrow = useNarrow()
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
  const agentLine = settings
    ? [
        providerName(settings.provider),
        settings.model ? modelName : translate('Default model'),
        effortName(settings.effort),
      ]
        .filter(Boolean)
        .join(' · ')
    : ''
  // The menu on the thread's title and on its list row is one menu; what it asks of the conversation runs here.
  const screen = summary ? taskId : undefined
  const bestHost = otherHosts[0]?.host.id
  useThreadScreen(screen, {
    find: onFind,
    agents: () => onOpenAgent('*'),
    aside: onOpenAside,
    ...(canContinue && !readOnly ? { continue: onContinue } : {}),
    // The best match for the latest request leads; the dialog lists the others.
    ...(canContinue && !readOnly && bestHost ? { 'continue-host': () => onContinueOnHost(bestHost) } : {}),
    ...(onMergeBack && !readOnly ? { 'merge-back': onMergeBack } : {}),
  })
  // Past the card's reach (see NARROW), what it says about the thread waits over the title's menu instead.
  usePublishedHeading(
    screen,
    narrow
      ? [
          agentLine,
          costLine?.line,
          agentsRunning ? translate('Agents, {0} running', { 0: agentsRunning }) : '',
          asideMark === 'unread' ? translate('Aside, new answer') : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : '',
  )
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
