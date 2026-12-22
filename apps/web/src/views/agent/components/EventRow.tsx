import { sameAgentSettings } from '@ramu/shared/chat/settingsChanges'
import { RecordingCard } from '../../../chat/RecordingCard'
import { ThreadsStartedCard, type ThreadNews } from './StartedThreads'
import { WorkSplitEvent } from '../../../ramu/SplitCard'
import { ReviewDraftCard } from './ReviewDraftCard'
import { CommandNote } from '../../../chat/CommandNote'
import { LocalInlineAction } from '@/components/inline-action'
import { ContinuedCard } from './ContinuedCard'
import { CheckoutClashCard } from './CheckoutClashCard'
import { ThemeCard } from '../../../theme/ThemeCard'
import { InlineUiCard } from '../../../chat/InlineUiCard'
import { PullRequestWritesCard } from '../../../git/PullRequestWritesCard'
import { SettingsChangeCard } from '../../../settings/SettingsChangeCard'
import { ToolSuggestionCard } from './ToolSuggestionCard'
import { ThreadArchivedCard, ThreadStartedLaterNote } from './ThreadArchivedCard'
import { ThreadQuestionCard } from './ThreadQuestionCard'
import { InteractiveContent } from '../../../interactive/InteractiveContent'
import { t as translate, useLanguage } from '../../../i18n'
import { resumeTime } from '../../../models/limitCopy'
import { AgentContentView } from '../../../chat/AgentContentView'
import { failedResult } from '@ramu/shared/chat/turnResult'
import { compactionLabel, compactionCounts, compactionSizes } from '@ramu/shared/chat/compaction'
import { changedLogin, CHOICE_REASONS, chosenByPerson, settingsReason } from '@ramu/shared/chat/settingsChanges'
import { ArrowRightLeft, CircleAlert, Minimize2, RotateCcw, Settings2, Undo2 } from '@/icons'
import type { Attachment, AgentEvent, AgentQuestion, ThreadReportOrigin } from '@ramu/shared/types'
import { RoutineChatCard } from '../../../routines/RoutinesPage'
import { useHost } from '../../../workspace/HostProvider'
import { errorText } from '../../../workspace/TaskPane'
import { ElicitationCard } from '../../../chat/ElicitationCard'
import { SecretRequestCard } from '../../../chat/SecretRequestCard'
import { QuestionRow } from '../../../chat/QuestionCard'
import { questionState, type QuestionState } from '@ramu/shared/chat/questions'
import type { RequestResolution } from '@ramu/shared/chat/resolvedApprovals'
import { notifyError } from '../../../chat/Notifications'
import { SettingsChange, SwitchBackButton } from './SettingsChange'
import { EarlierLoginMove } from './LimitMoves'
import { AssistantText } from './AssistantText'
import { TurnDiff } from './TurnDiff'
import { EarlierWork } from './EarlierWork'
import { ThinkingRow } from './ThinkingRow'
import { UserEntry } from './UserEntry'
import { PlanCard } from './PlanCard'
import { PermissionRequestCard } from './PermissionRequestCard'
import { CONVERSATION_SEPARATOR_CLASS, TURN_END_CLASS } from '../styles'
import { ErrorNote } from './ErrorNote'
import { RepeatCount } from './RepeatCount'
import { handoffLine } from '../handoffLine'
import { canReviewAccess, omissionsLine } from '../setupOmissions'

const MCP_ATTENTION_LABELS = {
  'approval-needed': 'Approval needed',
  'sign-in-required': 'Sign-in required',
  unsupported: 'Unsupported',
  'not-checked': 'Not checked',
} as const

/** Renders one transcript event by kind: messages, separators, plans, permission and question cards, results and errors. */
export function EventRow({
  event: e,
  sessionId,
  taskId,
  cwd,
  live,
  generating = false,
  fresh = false,
  news,
  reports,
  assistantActions = false,
  outcomes,
  resolutions,
  questionStates,
  askedQuestions,
  interactive,
  latest = false,
  editor,
  onEdit,
  onOpenAgent,
  onOpenQuestion,
  onReviewAccess,
  onRetry,
  readOnly = false,
  repeats,
  thought,
  forkSeq,
  inChat,
}: {
  event: AgentEvent
  sessionId: string
  taskId?: string
  /** The agent's working directory, so paths can be shown relative to it. */
  cwd: string
  live: boolean
  generating?: boolean
  /** Arrived while the chat was open: a reply writes out from its first word, however much came at once. */
  fresh?: boolean
  /** What came back from the threads this row started, which its rows show. */
  news?: ThreadNews
  /** The reports of this message still to draw here, when a started row above shows the others. */
  reports?: readonly ThreadReportOrigin[]
  assistantActions?: boolean
  outcomes: Map<string, string>
  resolutions?: ReadonlyMap<string, RequestResolution>
  questionStates: Map<string, QuestionState>
  askedQuestions?: Map<string, AgentQuestion[]>
  interactive?: import('../types').TranscriptContext['interactive']
  latest?: boolean
  editor?: React.ReactNode
  onEdit?: (text: string, attachments: Attachment[]) => void
  onOpenAgent?: (agentId: string) => void
  onOpenQuestion?: (requestId: string) => void
  /** Opens the thread's MCP access dialog from a switch notice. */
  onReviewAccess?: () => void
  /** Continues the thread from an error that ended it. */
  onRetry?: () => void
  /** A view-only device reads cards but cannot press their buttons. */
  readOnly?: boolean
  /** How many times this notice happened back to back, shown once. */
  repeats?: number
  /** The words of the thoughts back to back that this one, the first of them, stands for. */
  thought?: string
  /** A reply's event number, where it offers Fork from here. */
  forkSeq?: number
  /** The reply is in a chat, which starts threads from it rather than forking. */
  inChat?: boolean
}) {
  useLanguage()
  const { invoke } = useHost()
  switch (e.kind) {
    case 'host-slept':
      return (
        <div className={CONVERSATION_SEPARATOR_CLASS} role="status" data-host-slept="">
          <span className="inline-flex items-center gap-2">
            <RotateCcw size={14} aria-hidden="true" />
            {translate('The host slept {0}–{1} · work went on when it woke', {
              '0': resumeTime(e.from),
              '1': resumeTime(e.to),
            })}
          </span>
        </div>
      )
    case 'recovery':
      return (
        <div className={CONVERSATION_SEPARATOR_CLASS} role="status">
          <span className="min-w-0">
            <span className="inline-flex items-center gap-2">
              <RotateCcw size={14} aria-hidden="true" />
              {translate('Resumed after restart')}
              <RepeatCount count={repeats} />
            </span>
            {omissionsLine(e.setupOmissions, 'resume') && (
              <small>
                {omissionsLine(e.setupOmissions, 'resume')}
                {onReviewAccess && canReviewAccess(e.setupOmissions) && (
                  <>
                    {' '}
                    <LocalInlineAction onClick={onReviewAccess}>{translate('Review access')}</LocalInlineAction>
                  </>
                )}
              </small>
            )}
          </span>
        </div>
      )
    case 'compaction': {
      if (e.state === 'started') return null
      const counts = compactionCounts(e)
      const sizes = compactionSizes(e)
      const known = (count: string) => (count === 'Not reported' ? translate('Not reported') : count)
      const exact = [
        translate('{0} → {1} tokens', { '0': known(counts.before), '1': known(counts.after) }),
        ...(counts.window ? [translate('Context window: {0} tokens', { '0': counts.window })] : []),
      ].join(' · ')
      return (
        <div
          className="compaction-separator my-2.5 flex items-center gap-3 text-control text-muted-foreground"
          role="status"
        >
          <span className="h-px min-w-4 flex-1 bg-line" aria-hidden="true" />
          <span
            className="inline-flex min-w-0 flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center tabular-nums"
            title={e.state === 'completed' ? exact : undefined}
          >
            <Minimize2 size={14} className="flex-none" aria-hidden="true" />
            {e.state === 'completed'
              ? e.automatic
                ? sizes
                  ? translate('Compacted automatically · {0} → {1}', { 0: sizes.before, 1: sizes.after })
                  : translate('Compacted automatically')
                : sizes
                  ? translate('Compacted · {0} → {1}', { 0: sizes.before, 1: sizes.after })
                  : translate('Compacted')
              : e.state === 'unknown'
                ? translate('Compaction · {0}', { 0: e.providerStatus ?? 'Unknown status' })
                : translate(compactionLabel(e))}
            <RepeatCount count={repeats} />
          </span>
          <span className="h-px min-w-4 flex-1 bg-line" aria-hidden="true" />
        </div>
      )
    }
    case 'routine':
      return <RoutineChatCard routine={e.routine} />
    case 'threads-started':
      return (
        <ThreadsStartedCard
          threads={e.threads}
          news={news}
          here={taskId}
          {...(e.request ? { request: e.request } : {})}
        />
      )
    case 'thread-archived':
    case 'thread-done':
      return <ThreadArchivedCard event={e} />
    case 'thread-room-started':
      return <ThreadStartedLaterNote event={e} />
    case 'thread-question':
      return <ThreadQuestionCard event={e} here={taskId} />
    case 'work-split':
      return <WorkSplitEvent splitId={e.splitId} />
    case 'pull-request-writes':
      return <PullRequestWritesCard cardId={e.cardId} />
    case 'review-draft':
      return <ReviewDraftCard url={e.url} number={e.number} drafts={e.drafts} />
    case 'test-device-wait':
      return null
    case 'recording':
      return <RecordingCard recording={e.recording} />
    case 'settings-change':
      return <SettingsChangeCard cardId={e.cardId} />
    case 'tool-suggestion':
      return <ToolSuggestionCard cardId={e.cardId} />
    case 'settings':
      // The thread's session started over instead of compacting again: one line, as a compaction reads.
      if (e.handoffInfo?.cause === 'continued')
        return (
          <div
            className="compaction-separator my-2.5 flex items-center gap-3 text-control text-muted-foreground"
            role="status"
          >
            <span className="h-px min-w-4 flex-1 bg-line" aria-hidden="true" />
            <span className="inline-flex min-w-0 items-center justify-center gap-x-2 text-center">
              <Minimize2 size={14} className="flex-none" aria-hidden="true" />
              {translate('Continued in a fresh session')}
            </span>
            <span className="h-px min-w-4 flex-1 bg-line" aria-hidden="true" />
          </div>
        )
      return (
        <div className={CONVERSATION_SEPARATOR_CLASS}>
          <span className="min-w-0">
            <span className="inline-flex min-w-0 flex-wrap items-center justify-center gap-x-2 gap-y-1">
              {e.handoff ? (
                <ArrowRightLeft size={14} className="flex-none" aria-hidden="true" />
              ) : (
                <Settings2 size={14} className="flex-none" aria-hidden="true" />
              )}
              {e.handoff ? (
                translate('Context handoff')
              ) : (
                <span className="sr-only">{translate('Settings changed')}</span>
              )}
              <SettingsChange next={e.settings} previous={e.previous} />
              {e.previous && live && !sameAgentSettings(e.previous, e.settings) && (
                <SwitchBackButton
                  previous={e.previous}
                  next={e.settings}
                  title={translate('Go back to the previous model and settings')}
                  onClick={() =>
                    // Settings naming no login ran on the default one: name it, or the host keeps the current login.
                    void invoke('agent.configure', sessionId, { accountId: 'default', ...e.previous! }).catch((error) =>
                      notifyError(errorText(error), 'Model'),
                    )
                  }
                />
              )}
            </span>
            {settingsReason(e.reason) && (
              <small>{CHOICE_REASONS.includes(e.reason) ? translate(e.reason) : settingsReason(e.reason)}</small>
            )}
            {latest &&
              live &&
              !readOnly &&
              taskId &&
              chosenByPerson(e.reason) &&
              changedLogin(e.settings, e.previous) && (
                <EarlierLoginMove taskId={taskId} settings={e.settings} at={e.at} />
              )}
            {e.handoff && handoffLine(e.handoffInfo, translate) && (
              <small>{handoffLine(e.handoffInfo, translate)}</small>
            )}
            {e.mcpAttention && e.mcpAttention.length > 0 && (
              <small role="status">
                {translate('MCP connectors are not ready on this login: {servers}.', {
                  servers: e.mcpAttention
                    .map((entry) => `${entry.name} (${translate(MCP_ATTENTION_LABELS[entry.status])})`)
                    .join(', '),
                })}{' '}
                <LocalInlineAction onClick={() => window.dispatchEvent(new Event('ramu:mcp-status'))}>
                  {translate('Review access')}
                </LocalInlineAction>
              </small>
            )}
            {omissionsLine(e.setupOmissions) && (
              <small role="status">
                {omissionsLine(e.setupOmissions)}
                {onReviewAccess && canReviewAccess(e.setupOmissions) && (
                  <>
                    {' '}
                    <LocalInlineAction onClick={onReviewAccess}>{translate('Review access')}</LocalInlineAction>
                  </>
                )}
              </small>
            )}
          </span>
        </div>
      )
    case 'user':
      return (
        <UserEntry
          event={e}
          reports={reports}
          taskId={taskId}
          latest={latest}
          askedQuestions={askedQuestions}
          editor={editor}
          onEdit={onEdit}
          onOpenAgent={onOpenAgent}
        />
      )
    case 'text':
      return (
        <AssistantText
          event={e}
          generating={generating}
          fresh={fresh}
          actions={assistantActions}
          latest={latest}
          taskId={taskId}
          sessionId={sessionId}
          forkSeq={forkSeq}
          inChat={inChat}
        />
      )
    case 'turn-diff':
      return <TurnDiff diff={e.diff} />
    case 'thinking':
      return <ThinkingRow text={thought ?? e.text} event={e} active={generating} />
    case 'earlier-work':
      return <EarlierWork event={e} sessionId={sessionId} taskId={taskId} cwd={cwd} />
    case 'interactive':
      return (
        <InteractiveContent
          key={`${e.reference.id}:${e.reference.version}`}
          reference={e.reference}
          revision={interactive?.revisions.get(e.reference.id)}
          update={interactive?.updates.get(e.reference.id)}
        />
      )
    case 'theme':
      return <ThemeCard theme={e.theme} assets={e.assets} fresh={fresh && live} />
    case 'inline-ui':
      return <InlineUiCard surface={e.surface} sessionId={sessionId} live={live && !readOnly} />
    case 'content':
      return <AgentContentView content={e.content} taskId={taskId} />
    case 'plan':
      return <PlanCard id={e.messageId} entries={e.entries} />
    case 'elicitation':
      return (
        <ElicitationCard
          sessionId={sessionId}
          request={e}
          status={questionStates.get(e.requestId) ?? questionState([], e.requestId)}
          pending={live && !outcomes.has(e.requestId)}
        />
      )
    case 'secret-request':
      return (
        <SecretRequestCard
          sessionId={sessionId}
          request={e}
          pending={live && !outcomes.has(e.requestId)}
          outcome={outcomes.get(e.requestId)}
        />
      )
    case 'permission-request': {
      const outcome = outcomes.get(e.requestId)
      const pattern = resolutions?.get(e.requestId)?.pattern
      return (
        <PermissionRequestCard
          event={e}
          sessionId={sessionId}
          pending={live && !outcomes.has(e.requestId)}
          outcome={outcome}
          pattern={pattern}
          docked
        />
      )
    }
    case 'question':
      return (
        <QuestionRow
          request={e}
          status={questionStates.get(e.requestId) ?? { answers: {}, drafts: {}, waiting: false }}
          pending={(e.responseMode === 'message' || live) && !outcomes.has(e.requestId)}
          onOpen={onOpenQuestion}
          taskId={taskId}
        />
      )
    case 'result':
      // The provider's reason, with the step that fixes it, in the same card as any other error.
      if (failedResult(e)) return <ErrorNote message={e.text} onRetry={onRetry} repeats={repeats} />
      return e.isError ? (
        <div className={`${TURN_END_CLASS} error text-bad`}>
          <CircleAlert size={13} />
          {translate('Agent failed')}
          <RepeatCount count={repeats} />
        </div>
      ) : null
    case 'background-terminal-stop':
      return <CommandNote command={e.command} state="stop" repeats={repeats} />
    case 'background-command-end':
      return (
        <CommandNote
          command={e.command}
          commandId={e.commandId}
          state={e.failed ? 'failed' : 'finished'}
          repeats={repeats}
        />
      )
    case 'continued':
      return <ContinuedCard event={e} sessionId={sessionId} taskId={taskId} />
    case 'checkout-clash':
      return <CheckoutClashCard event={e} sessionId={sessionId} readOnly={readOnly} />
    case 'file-restore':
      return (
        <div className={CONVERSATION_SEPARATOR_CLASS} role="status">
          <span className="inline-flex items-center gap-2">
            <Undo2 size={14} aria-hidden="true" />
            {translate('Restored {0} files · message {1} onward', {
              '0': e.fileCount,
              '1': e.userSeq,
            })}
          </span>
        </div>
      )
    case 'error':
      return <ErrorNote message={e.message} onRetry={onRetry} repeats={repeats} />
    default:
      return null
  }
}
