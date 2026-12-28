import { RecordingCard } from '../../../chat/RecordingCard'
import { ThreadsStartedCard, type ThreadNews } from './StartedThreads'
import { WorkSplitEvent } from '../../../ramu/SplitCard'
import { ReviewDraftCard } from './ReviewDraftCard'
import { CommandNote } from '../../../chat/CommandNote'
import { Button } from '@/components/desktop-button'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { ContinuedCard } from './ContinuedCard'
import { CheckoutClashCard } from './CheckoutClashCard'
import { ProjectContextRow } from './ProjectContextRow'
import { ProjectChosenRow } from './ProjectChosenRow'
import { ProjectStartedRow } from './ProjectStartedRow'
import { ThemeCard } from '../../../theme/ThemeCard'
import { InlineUiCard } from '../../../chat/InlineUiCard'
import { PullRequestWritesCard } from '../../../git/PullRequestWritesCard'
import { SettingsChangeCard } from '../../../settings/SettingsChangeCard'
import { ToolSuggestionCard } from './ToolSuggestionCard'
import { ThreadQuestionCard } from './ThreadQuestionCard'
import { InteractiveContent } from '../../../interactive/InteractiveContent'
import { t as translate, useLanguage } from '../../../i18n'
import { resumeTime } from '../../../models/limitCopy'
import { AgentContentView } from '../../../chat/AgentContentView'
import { stripMemoryMarks } from '@ramu/shared/chat/memoryUse'
import { failedResult } from '@ramu/shared/chat/turnResult'
import { compactionLabel, compactionCounts, compactionSizes } from '@ramu/shared/chat/compaction'
import { changedLogin, chosenByPerson } from '@ramu/shared/chat/settingsChanges'
import { SUBAGENT_HOLD_LINES } from '@ramu/shared/subagents'
import { QUEUE_SENT_LINES } from '@ramu/shared/chat/queueSent'
import { CLAUDE_CREDENTIAL_HELD, CLAUDE_CREDENTIAL_HELD_DETAIL } from '@ramu/shared/providers/claudeCredentials'
import { Bot, CircleAlert, KeyRound, Minimize2, Play, RotateCcw, Undo2 } from '@/icons'
import type { Attachment, AgentEvent, AgentQuestion, ThreadReportOrigin } from '@ramu/shared/types'
import { RoutineChatCard } from '../../../routines/RoutinesPage'
import { ElicitationCard } from '../../../chat/ElicitationCard'
import { SecretRequestCard } from '../../../chat/SecretRequestCard'
import { QuestionRow } from '../../../chat/QuestionCard'
import { questionState, type QuestionState } from '@ramu/shared/chat/questions'
import type { RequestResolution } from '@ramu/shared/chat/resolvedApprovals'
import { SettingsRow } from './SettingsRow'
import { EarlierLoginMove } from './LimitMoves'
import { AssistantText } from './AssistantText'
import { TurnDiff } from './TurnDiff'
import { EarlierWork } from './EarlierWork'
import { ThinkingRow } from './ThinkingRow'
import { UserEntry } from './UserEntry'
import { PlanCard } from './PlanCard'
import { PermissionRequestCard } from './PermissionRequestCard'
import { ErrorNote } from './ErrorNote'
import { RepeatCount } from './RepeatCount'
import { canReviewAccess, omissionsLine } from '../setupOmissions'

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
  later,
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
  onContinue,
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
  /** The threads named here whose card is further up. */
  later?: ReadonlySet<string>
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
  /** Opens Continue in new thread, from an error only that gets past. */
  onContinue?: () => void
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
  switch (e.kind) {
    case 'host-slept': {
      const words = translate('The host slept {0}–{1} · work went on when it woke', {
        '0': resumeTime(e.from),
        '1': resumeTime(e.to),
      })
      return <TranscriptRow label={words} role="status" icon={<RotateCcw />} title={words} data-host-slept="" />
    }
    case 'recovery': {
      const omitted = omissionsLine(e.setupOmissions, 'resume')
      return (
        <TranscriptRow
          label={translate('Resumed after restart')}
          role="status"
          icon={<RotateCcw />}
          title={translate('Resumed after restart')}
          aside={<RepeatCount count={repeats} />}
          line={omitted ? { text: omitted, tone: 'warn', preview: true } : undefined}
          actions={
            onReviewAccess &&
            canReviewAccess(e.setupOmissions) && (
              <Button variant="ghost" size="xs" onClick={onReviewAccess}>
                {translate('Review access')}
              </Button>
            )
          }
        >
          {omitted && <p className="m-0 text-caption text-muted-foreground">{omitted}</p>}
        </TranscriptRow>
      )
    }
    case 'compaction': {
      if (e.state === 'started') return null
      const counts = compactionCounts(e)
      const sizes = compactionSizes(e)
      const known = (count: string) => (count === 'Not reported' ? translate('Not reported') : count)
      const exact = [
        translate('{0} → {1} tokens', { '0': known(counts.before), '1': known(counts.after) }),
        ...(counts.window ? [translate('Context window: {0} tokens', { '0': counts.window })] : []),
      ].join(' · ')
      const words =
        e.state === 'completed'
          ? e.automatic
            ? sizes
              ? translate('Compacted automatically · {0} → {1}', { 0: sizes.before, 1: sizes.after })
              : translate('Compacted automatically')
            : sizes
              ? translate('Compacted · {0} → {1}', { 0: sizes.before, 1: sizes.after })
              : translate('Compacted')
          : e.state === 'unknown'
            ? translate('Compaction · {0}', { 0: e.providerStatus ?? 'Unknown status' })
            : translate(compactionLabel(e))
      return (
        <TranscriptRow
          label={words}
          role="status"
          icon={<Minimize2 />}
          title={words}
          titleText={e.state === 'completed' ? exact : undefined}
          aside={<RepeatCount count={repeats} />}
          data-compaction=""
        />
      )
    }
    case 'routine':
      return <RoutineChatCard routine={e.routine} taskId={taskId} />
    case 'threads-started':
      return (
        <ThreadsStartedCard
          threads={e.threads}
          news={news}
          later={later}
          here={taskId}
          {...(e.request ? { request: e.request } : {})}
        />
      )
    case 'subagent-held': {
      const words = translate(SUBAGENT_HOLD_LINES[e.why])
      return <TranscriptRow label={words} role="status" icon={<Bot />} title={words} />
    }
    case 'queue-resumed': {
      const words = translate('Messages resumed by “{0}”.', { '0': e.by.title })
      return <TranscriptRow label={words} role="status" icon={<Play />} title={words} />
    }
    case 'queue-sent': {
      const words = translate(e.stopped ? QUEUE_SENT_LINES.stopped : QUEUE_SENT_LINES.sent, { '0': e.by.title })
      return <TranscriptRow label={words} role="status" icon={<Play />} title={words} />
    }
    case 'claude-token-held': {
      const words = translate(CLAUDE_CREDENTIAL_HELD, { 0: e.names.join(', ') })
      return (
        <TranscriptRow
          label={words}
          role="status"
          icon={<KeyRound />}
          title={words}
          below={<p className="m-0 text-caption text-muted-foreground">{translate(CLAUDE_CREDENTIAL_HELD_DETAIL)}</p>}
        />
      )
    }
    case 'thread-question':
      return <ThreadQuestionCard event={e} here={taskId} />
    case 'work-split':
      return <WorkSplitEvent splitId={e.splitId} />
    case 'pull-request-writes':
      return <PullRequestWritesCard cardId={e.cardId} />
    case 'review-draft':
      return <ReviewDraftCard taskId={taskId} url={e.url} number={e.number} drafts={e.drafts} />
    case 'test-device-wait':
      return null
    case 'recording':
      return <RecordingCard recording={e.recording} />
    case 'settings-change':
      return <SettingsChangeCard cardId={e.cardId} />
    case 'tool-suggestion':
      return <ToolSuggestionCard cardId={e.cardId} />
    case 'settings':
      return (
        <SettingsRow
          event={e}
          sessionId={sessionId}
          live={live}
          onReviewAccess={onReviewAccess}
          moveEarlier={
            latest &&
            live &&
            !readOnly &&
            taskId &&
            chosenByPerson(e.reason) &&
            changedLogin(e.settings, e.previous) ? (
              <EarlierLoginMove taskId={taskId} settings={e.settings} at={e.at} />
            ) : undefined
          }
        />
      )
    case 'user':
      return (
        <UserEntry
          event={e}
          reports={reports}
          news={news}
          later={later}
          taskId={taskId}
          latest={latest}
          askedQuestions={askedQuestions}
          editor={editor}
          onEdit={onEdit}
          onOpenAgent={onOpenAgent}
        />
      )
    case 'text':
      // Only a memory citation, which the line at the turn's end shows, or a reply still to write its first word.
      if (!stripMemoryMarks(e.text).trim()) return null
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
      if (!e.diff.trim()) return null
      return <TurnDiff diff={e.diff} />
    case 'thinking':
      if (!generating && !(thought ?? e.text).trim()) return null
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
        <TranscriptRow
          label={translate('Agent failed')}
          role="alert"
          icon={<CircleAlert className="text-bad" />}
          title={translate('Agent failed')}
          aside={<RepeatCount count={repeats} />}
          ongoing
        />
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
      return <CheckoutClashCard event={e} sessionId={sessionId} taskId={taskId} readOnly={readOnly} />
    case 'project-context':
      return taskId ? <ProjectContextRow event={e} taskId={taskId} readOnly={readOnly} /> : null
    case 'project-chosen':
      return taskId ? <ProjectChosenRow event={e} taskId={taskId} readOnly={readOnly} /> : null
    case 'project-started':
      return <ProjectStartedRow event={e} />
    case 'file-restore': {
      const words = translate('Restored {0} files · message {1} onward', { '0': e.fileCount, '1': e.userSeq })
      return <TranscriptRow label={words} role="status" icon={<Undo2 />} title={words} />
    }
    case 'error':
      return (
        <ErrorNote message={e.message} onRetry={onRetry} onContinue={onContinue} inChat={inChat} repeats={repeats} />
      )
    default:
      return null
  }
}
