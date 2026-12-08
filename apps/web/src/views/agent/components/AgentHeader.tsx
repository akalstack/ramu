import { rankHosts } from '@ramu/shared/continuation'
import { useComputers } from '../../../workspace/computers'
import { useHostOverviews } from '../../../workspace/hostOverview'
import { useHost } from '../../../workspace/HostProvider'
import { t as translate, useLanguage } from '../../../i18n'
import { Button } from '@/components/desktop-button'
import {
  AppWindow,
  Bot,
  ArrowUpRight,
  GitFork,
  LoaderCircle,
  MessageCircle,
  MoreHorizontal,
  PanelRight,
  Search,
  ShieldQuestion,
} from '@/icons'
import type { AgentSessionState } from '@ramu/shared/types'
import { formatKeys } from '../../../commands'
import { CommitPushButton } from '../../../git/CommitPushButton'
import { Menu } from '../../../Menu'
import { SessionChangesButton } from '../../../Changes'
import { SessionCheckpointButton } from '../../../chat/SessionCheckpoint'
import { STATE_LABEL } from '../constants'
import { ThreadFollowersChip, ThreadOriginChip } from './StartedThreads'
import { AGENT_HEADER_CLASS, GHOST_TEXT_BUTTON_CLASS, ICON_BUTTON_CLASS } from '../styles'

/**
 * The toolbar above a chat: thread-level actions only (changes, checkpoint, state, Questions while any wait, Aside,
 * the agents panel with how many are at work, find and more). Live helpers and background work are also in the
 * composer tray, beside the message box.
 */
export function AgentHeader({
  history,
  sessionId,
  state,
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
  onMakePage,
  latestRequest,
  bare = false,
  inspectorOpen,
  onToggleInspector,
  goal,
}: {
  history?: React.ReactNode
  sessionId: string
  state: AgentSessionState | undefined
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
  /** Asks the agent to turn this thread's results into a page to keep. */
  onMakePage?: () => void
  /** The person's latest message, for suggesting a host whose platform it names. */
  latestRequest?: string
  /** Ramu's chat: Find sits in its page title, and it has no project to continue in, aside to ask or checkpoint to save
   * (its chores undo through Ramu's trash), so this row shows only Questions and helpers while there are any. */
  bare?: boolean
  /** The inspector on the right (Goal, Checks, Changes); absent where the view has none. */
  inspectorOpen?: boolean
  onToggleInspector?: () => void
  /** The thread's goal chip, beside its title. */
  goal?: React.ReactNode
}) {
  useLanguage()
  const host = useHost()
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
          <GitFork size={13} /> {translate('Continue in new thread')}
        </>
      ),
      onSelect: onContinue,
    },
    // One entry however many hosts there are: the best match for the latest request, with the others to pick from in
    // the dialog it opens.
    ...otherHosts.slice(0, 1).map(({ host: computer, suggested, low }) => ({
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
  return (
    <div className={AGENT_HEADER_CLASS}>
      {history}
      {goal}
      <SessionChangesButton sessionId={sessionId} taskId={taskId} />
      {taskId && !readOnly && <CommitPushButton taskId={taskId} />}
      {!bare && <SessionCheckpointButton sessionId={sessionId} />}
      <ThreadOriginChip taskId={taskId} />
      <ThreadFollowersChip taskId={taskId} />
      {bare && state && STATE_LABEL[state] && (
        <span
          className={`state [&.running]:text-brand [&.starting]:text-brand [&.needs-input]:text-need [&.failed]:text-bad [&::before]:[content:''] [&::before]:w-1.5 [&::before]:h-1.5 [&::before]:rounded-full [&::before]:[background:var(--text-2)] [&.idle::before]:[background:var(--ok)] [&.running::before]:[background:var(--accent)] [&.running::before]:[animation:pulse_1.6s_ease-in-out_infinite] [&.starting::before]:[background:var(--accent)] [&.starting::before]:[animation:pulse_1.6s_ease-in-out_infinite] [&.needs-input::before]:[background:var(--need)] [&.failed::before]:[background:var(--bad)] [&:empty]:hidden tabular-nums text-muted-foreground whitespace-nowrap inline-flex items-center gap-1.5 p-[2px_9px_2px_8px] rounded-full bg-hover text-caption ${state}`}
        >
          {STATE_LABEL[state]}
        </span>
      )}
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
          {translate('Questions · ')}
          {pendingQuestionCount}
        </Button>
      )}
      {!bare && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={`${ICON_BUTTON_CLASS} asides-chip aria-pressed:bg-hover aria-pressed:text-foreground`}
          aria-pressed={asideOpen}
          aria-label={
            asideMark === 'unread'
              ? translate('Aside, new answer')
              : asideMark === 'present'
                ? translate('Aside, has questions')
                : translate('Aside')
          }
          title={`${translate('Side questions about this thread')} (${formatKeys('mod+shift+a')})`}
          onClick={onToggleAside}
        >
          <span className="relative inline-flex">
            <MessageCircle size={14} />
            {/* Only a thread with an aside is marked, brighter while an answer there is unread. */}
            {asideMark && (
              <span
                aria-hidden="true"
                className={`absolute -right-0.5 -top-0.5 size-1.5 rounded-full ring-2 ring-(--background) ${asideMark === 'unread' ? 'bg-(--primary)' : 'bg-muted-foreground'}`}
              />
            )}
          </span>
        </Button>
      )}
      {agentCount > 0 && (
        <Button
          variant="ghost"
          size={agentsRunning ? 'sm' : 'icon-xs'}
          className={`${agentsRunning ? GHOST_TEXT_BUTTON_CLASS : ICON_BUTTON_CLASS} agents-chip tabular-nums aria-pressed:bg-hover aria-pressed:text-foreground`}
          aria-pressed={agentsOpen}
          aria-label={
            agentsRunning
              ? translate('Agents, {0} running', { 0: agentsRunning })
              : translate('Agents, {0} in this thread', { 0: agentCount })
          }
          title={`${translate('All agents in this thread')} (${formatKeys('mod+alt+a')})`}
          onClick={onToggleAgents}
        >
          <Bot size={14} />
          {agentsRunning > 0 && <span className="text-caption text-brand">{agentsRunning}</span>}
        </Button>
      )}
      {!bare && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          aria-label={translate('Find in conversation')}
          title={translate('Find in conversation ({0})', { '0': formatKeys('mod+f') })}
          onClick={onFind}
        >
          <Search size={14} />
        </Button>
      )}
      {onToggleInspector && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={`${ICON_BUTTON_CLASS} inspector-toggle aria-pressed:bg-hover aria-pressed:text-foreground`}
          aria-pressed={!!inspectorOpen}
          aria-label={translate('Inspector')}
          title={`${translate('Goal, checks and changes')} (${formatKeys('mod+\\')})`}
          onClick={onToggleInspector}
        >
          <PanelRight size={14} />
        </Button>
      )}
      {/* Always in its place, waiting while the thread loads: appearing later moved every button beside it. */}
      {!bare && (
        <Menu
          disabled={!canContinue}
          label={translate('More actions')}
          icon={
            continuing ? (
              <LoaderCircle size={14} className="spin [animation:spin_0.9s_linear_infinite]" />
            ) : (
              <MoreHorizontal size={14} />
            )
          }
          className={ICON_BUTTON_CLASS}
          align="end"
          items={[
            ...(canContinue ? continueItems : []),
            ...(canContinue && onMakePage && !readOnly
              ? [
                  {
                    key: 'make-page',
                    label: (
                      <>
                        <AppWindow size={13} /> {translate('Make an artifact from this thread')}
                      </>
                    ),
                    onSelect: onMakePage,
                  },
                ]
              : []),
          ]}
        />
      )}
    </div>
  )
}

/**
 * The toolbar of a thread that is still being started: the same row, with Aside, Find and More waiting for the thread, so the
 * conversation under it is already where the thread will show it.
 */
export function StartingAgentHeader() {
  useLanguage()
  return (
    <div className={AGENT_HEADER_CLASS}>
      <span className="grow flex-1 min-w-0 text-left" />
      <Button variant="ghost" size="icon-xs" className={ICON_BUTTON_CLASS} aria-label={translate('Aside')} disabled>
        <MessageCircle size={14} />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        className={ICON_BUTTON_CLASS}
        aria-label={translate('Find in conversation')}
        disabled
      >
        <Search size={14} />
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
