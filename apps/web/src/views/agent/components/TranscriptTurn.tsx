import { t as translate, useLanguage, currentLanguage, formatLocale } from '../../../i18n'
import { foldEventRuns, foldUpdates, quietLine, type EventFamily, type EventRun } from '@ramu/shared/chat/eventRuns'
import { threadNoteOf } from '@ramu/shared/chat/threadNotes'
import { changedLogin, chosenByPerson } from '@ramu/shared/chat/settingsChanges'
import { olderInGroup } from '@ramu/shared/chat/reportPlaces'
import { sameSender } from '@ramu/shared/chat/messageSender'
import { userMessageShown } from '@ramu/shared/chat/messageShown'
import { dividerEvent } from '@ramu/shared/chat/threadDivider'
import { foldSteps, workCompactions, type ChatBlock as Block } from '@ramu/shared/chat/chatFolding'
import { hiddenTurnSteps } from '@ramu/shared/chat/hiddenTurnFold'
import { answered, isNote, stepCount, type StepKinds } from '@ramu/shared/chat/turnNotes'
import { formatChatDate } from '@ramu/shared/chat/chatDates'
import { elapsedText } from '@ramu/shared/chat/agentActivity'
import {
  outcomeHeadline,
  pausedHeadline,
  toolCountsLine,
  turnOutcome,
  workingHeadline,
} from '@ramu/shared/chat/turnHeadline'
import { NO_PAUSES, pausedSince, pausedWithin, waitedLine, workClock } from '@ramu/shared/chat/turnPauses'
import type { Inside } from '@ramu/shared/chat/openFolds'
import type { AgentEvent, ChatGoal } from '@ramu/shared/types'
import { FoundEvent, includesEvent, InFoundRow } from '../../../chat/unfold'
import { GoalDone, GoalNote } from '../../../chat/GoalBar'
import { TurnChanges } from '../../../Changes'
import { ReplyActions } from './ReplyActions'
import { agentOf, blockAt, blockIndex, groupAgentRuns, movedOn, newestSettings, relativize } from '../lib/blocks'
import { formatDuration } from '../lib/format'
import { isLiveText } from '../lib/liveText'
import type { Turn, TranscriptContext } from '../types'
import { AgentGroup } from './AgentGroup'
import { AgentTaskRow } from './AgentTaskRow'
import { CARD_SURFACE } from '../../../chat/TranscriptRow'
import { DividerLine } from './DividerLine'
import { EventRow } from './EventRow'
import { EarlierSteps } from './EarlierSteps'
import { ThreadsStartedCard } from './StartedThreads'
import { UpdatesRow } from './UpdatesRow'
import { EarlierLoginMove } from './LimitMoves'
import { ThreadEvents } from './ThreadDividerRow'
import { ThreadNotes } from './ThreadNotes'
import { ToolGroup } from './ToolGroup'
import { toolKind } from '@ramu/shared/chat/agentTools'
import { TurnRunning, TurnSummary } from './TurnSummary'
import { turnThinking } from '../lib/turnThinking'
import { useElapsed } from '../hooks/useElapsed'
import { useLiveSteps } from '../hooks/useLiveSteps'
import { partAfter } from '@ramu/shared/chat/turnContinuations'
import { turnSequences } from '../lib/derive'
import { TURN_CLASS, TURN_FOOT_CLASS } from '../styles'
import { turnParts } from '../lib/turns'
import {
  agentsKey,
  blockOpenKeys,
  earlierKey,
  eventRunKey,
  hiddenTurnNames,
  summaryKey,
  useFold,
} from '../lib/openRows'
import { visibleReply } from '@ramu/shared/chat/visibleReply'
import { groupToolThinking, isLiveToolGroup, type ToolEntry } from '../lib/toolThinking'
import { conversationBlocks } from '../lib/conversationBlocks'
import { sameTurnProps } from '../lib/turnProps'
import { Fragment, memo, useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import { reducedMotion } from '../../../workspace/panelMotion'
import { TurnMemory } from '../../../learning/TurnMemory'

type ListItem = ReturnType<typeof groupToolThinking>[number]

/** The events a list row holds. */
const blockEvents = (item: unknown): AgentEvent[] => {
  const row = item as { kind?: string; event?: AgentEvent; items?: unknown[] }
  return row.kind === 'event' && row.event ? [row.event] : (row.items ?? []).flatMap(blockEvents)
}

const NOTHING_INSIDE: readonly Inside[] = []

type TurnReview = React.ComponentProps<typeof TurnChanges>['reviews'][number]

/** What the note rules read a turn's blocks as. */
const STEPS: StepKinds<Block> = {
  reply: (block) => block.kind === 'event' && block.event.kind === 'text',
  text: (block) => (block.kind === 'event' && block.event.kind === 'text' ? block.event.text : ''),
  calls: (block) =>
    block.kind === 'tools'
      ? block.tools.length
      : block.event.kind === 'earlier-work'
        ? block.event.steps
        : Number(block.event.kind === 'agent'),
}

/** A step of the agent's work or its words, which sit close together while the turn is at work. */
const stepBlock = (block: Block) =>
  block.kind === 'tools' || ['text', 'thinking', 'earlier-work', 'agent'].includes(block.event.kind)

/** One block of the transcript, wrapped in the element that carries its `data-block-index`. */
function TranscriptBlock({
  block: b,
  ctx,
  turn,
  finished,
  assistantActions,
  latest = false,
  toolEntries,
  thoughts,
  events,
  step = false,
  quiet = false,
  follows = false,
  listed = false,
  children,
}: {
  block: Block
  ctx: TranscriptContext
  turn: Turn
  /** The turn is done, so its tool rows no longer show live activity. */
  finished: boolean
  assistantActions: boolean
  latest?: boolean
  toolEntries?: ToolEntry[]
  /** Thoughts back to back that this block, the first of them, stands for: their words, and the blocks themselves. */
  thoughts?: { text: string; blocks: Block[] }
  /** Every event the row stands for, when that is more than its block. */
  events?: readonly AgentEvent[]
  /** One of the steps of a turn at work, which sit close together (`chat.css`). */
  step?: boolean
  /** The note a turn was cut off on: the same words in the quieter text colour (`chat.css`). */
  quiet?: boolean
  /** The message right above is from the same sender. */
  follows?: boolean
  /** Its calls are listed one by one: the person opened the line that holds them. */
  listed?: boolean
  children?: React.ReactNode
}) {
  const index = blockIndex(b, ctx.blocks)
  const row = useRef<HTMLDivElement>(null)
  // A run arrives with its first entry, which may be a thought that was on screen before the calls joined it.
  const event = toolEntries?.[0] ?? (b.kind === 'tools' ? b.tools[0] : b.event)
  const { claimArrival } = ctx
  const found = useContext(FoundEvent)
  const holdsFound = !!found && includesEvent([b, toolEntries, thoughts?.blocks, events], found)
  useLayoutEffect(() => {
    if (!event || !claimArrival?.(event) || reducedMotion()) return
    const node = row.current
    if (!node) return
    node.classList.add('transcript-arrival')
    // Taken off once played: a kept view shown again would otherwise play it again.
    const done = (ended: AnimationEvent) => {
      if (ended.target !== node) return
      node.classList.remove('transcript-arrival')
    }
    node.addEventListener('animationend', done)
    node.addEventListener('animationcancel', done)
    return () => {
      node.removeEventListener('animationend', done)
      node.removeEventListener('animationcancel', done)
    }
  }, [event, claimArrival])
  return (
    // A block with nothing to draw, such as a message meant for the agent alone, leaves no gap either.
    <div
      ref={row}
      className="empty:hidden"
      data-block-index={index}
      data-found-row={holdsFound ? '' : undefined}
      data-step={step ? '' : undefined}
      data-quiet={quiet ? '' : undefined}
    >
      <InFoundRow value={holdsFound}>
        {children ??
          // The asking thread's own row above shows it.
          (ctx.reports.asked.has(b) ? null : b.kind === 'tools' ? (
            <ToolGroup
              tools={b.tools}
              entries={toolEntries}
              results={ctx.results}
              approvals={ctx.toolApprovals}
              cwd={ctx.cwd}
              active={ctx.busyAgent && !finished}
              live={isLiveToolGroup(b, ctx.statusGroup, turn.items)}
              listed={listed}
              taskId={ctx.taskId}
              onBackground={ctx.onBackground}
              onForgetApproval={ctx.onForgetApproval}
              onOpenGoal={ctx.onOpenGoal}
            />
          ) : b.event.kind === 'goal' ? (
            ctx.goalNotes.has(b.event) ? (
              <GoalNote change={ctx.goalNotes.get(b.event)!} onOpenGoal={ctx.onOpenGoal} />
            ) : null
          ) : b.event.kind === 'agent' ? (
            <div className={CARD_SURFACE} data-card="">
              <AgentTaskRow
                card
                task={b.event}
                live={ctx.live}
                onOpen={() => ctx.onOpenAgent(b.event.kind === 'agent' ? b.event.agentId : null)}
                onOpenNewTab={
                  ctx.onOpenAgentInNewTab
                    ? () => {
                        if (b.event.kind === 'agent') ctx.onOpenAgentInNewTab?.(b.event.agentId)
                      }
                    : undefined
                }
                onStop={ctx.onStopTask}
                readOnly={ctx.readOnly}
              />
            </div>
          ) : (
            <EventRow
              event={
                b.event.kind === 'permission-request' && ctx.outcomes.has(b.event.requestId)
                  ? b.event
                  : relativize(b.event, ctx.cwd)
              }
              taskId={ctx.taskId}
              sessionId={ctx.sessionId}
              cwd={ctx.cwd}
              live={ctx.live}
              assistantActions={assistantActions}
              generating={
                ctx.working &&
                (isLiveText(b.event, ctx.liveText) ||
                  (b.event.kind === 'thinking' && (thoughts?.blocks ?? [b]).includes(turn.items.at(-1)!)))
              }
              thought={thoughts?.text}
              fresh={ctx.freshArrival?.(b.event)}
              outcomes={ctx.outcomes}
              resolutions={ctx.resolutions}
              questionStates={ctx.questionStates}
              askedQuestions={ctx.askedQuestions}
              interactive={ctx.interactive}
              latest={latest}
              news={ctx.reports.rows.get(b)}
              reports={ctx.reports.left.get(b)}
              later={ctx.reports.later.get(b)}
              older={ctx.reports.older.get(b)}
              follows={follows}
              forkSeq={ctx.canFork && b.event.kind === 'text' ? ctx.eventSequences.get(b.event) : undefined}
              inChat={ctx.chat}
              onEdit={
                ctx.onEditMessage && ctx.eventSequences.has(b.event)
                  ? (text, files) => ctx.onEditMessage?.(text, files, ctx.eventSequences.get(b.event))
                  : undefined
              }
              onOpenAgent={ctx.onOpenAgent}
              onOpenQuestion={ctx.onOpenQuestion}
              onReviewAccess={ctx.onReviewAccess}
              readOnly={ctx.readOnly}
              repeats={b.repeats}
              onRetry={!ctx.busyAgent && !ctx.needsInput && !movedOn(index, ctx.blocks) ? ctx.onRetry : undefined}
              onContinue={ctx.onContinue}
            />
          ))}
      </InFoundRow>
    </div>
  )
}

/** The day separator above a turn, and above a message just sent that will start one. */
export function TurnDate({ at, now }: { at: number; now: number }) {
  useLanguage()
  const shown = formatChatDate(at, now, currentLanguage())
  return (
    <div className="mb-1">
      <DividerLine label={shown}>
        <time
          dateTime={new Date(at).toISOString()}
          title={new Date(at).toLocaleString(formatLocale())}
          aria-hidden="true"
        >
          {shown}
        </time>
      </DividerLine>
    </div>
  )
}

/** While a sub-agent still works, a question does not stop the turn: its clock counts on until that ends. */
const turnActivity = ({
  needsInput,
  helpersWorking,
  pauses = NO_PAUSES,
  working,
}: Pick<TranscriptContext, 'needsInput' | 'helpersWorking' | 'pauses' | 'working'>) => {
  const asksWhileBusy = needsInput && helpersWorking && !pauses.some((pause) => pause.to === undefined)
  return { needsInput: needsInput && !asksWhileBusy, working: working || asksWhileBusy }
}

/** The thread's last turn is done when the agent reported a result or nothing is running any more. */
export const turnFinished = (turn: Turn, ctx: Parameters<typeof turnActivity>[0]) => {
  const { needsInput, working } = turnActivity(ctx)
  return !!turn.ended || (!working && !needsInput)
}

/**
 * One turn of the transcript: an optional day separator, the user's message, the work the agent did (folded into
 * "Worked for 35s" once it is done), its answer, and the file changes and goals that belong to the turn. Drawn again
 * only when what it is given changes for this turn (see `sameTurnProps`), so typing a message, or a reply streaming
 * into the newest turn, leaves every other turn alone.
 */
export const TranscriptTurn = memo(function TranscriptTurn({
  turn,
  isLast,
  statusFollows = false,
  dateSeparator,
  dateNow,
  reviews,
  completedGoals,
  steers,
  ctx,
}: {
  turn: Turn
  isLast: boolean
  /** The status line is the next row, and stands in this turn's foot while the turn runs. */
  statusFollows?: boolean
  /** When set, a day separator for this time is drawn above the turn. */
  dateSeparator: number | undefined
  dateNow: number
  reviews: TurnReview[] | undefined
  completedGoals: ChatGoal[] | undefined
  /** Steers the agent has not taken yet, each under the key it keeps once delivered. */
  steers?: readonly { key: string; node: ReactNode }[] | undefined
  ctx: TranscriptContext
}) {
  useLanguage()
  const { blocks, pauses = NO_PAUSES } = ctx
  const { needsInput, working } = turnActivity(ctx)
  // Only the conversation: the agent's work goes, and the status line under the transcript names its latest call.
  const display = ctx.toolCalls ?? 'shown'
  const workHidden = display === 'hidden'
  const finished = !isLast || turnFinished(turn, ctx)
  const steps = useLiveSteps(finished)
  // Each message steered in starts a part of the turn. The part with the agent's last reply ends in the answer, with
  // what arrived after it for the person; earlier parts fold whole once the turn is done, since what the agent said there
  // was overtaken by the steer.
  const split = turnParts(turn.items, turn.resumes)
  // The agent carrying the turn on by itself (a command or helper it started finished) keeps the work before it folded.
  const wake = split.findLastIndex((part) => part.continuedFrom !== undefined)
  const shown = turnThinking(
    split.map((part) => part.items),
    !steps.live,
    ctx.outcomes,
    ctx.results,
    ctx.toolApprovals,
    wake < 0 ? undefined : { part: wake, from: split[wake]!.continuedFrom! },
  )
  const parts = split.map((part, index) => ({ ...part, ...shown[index]! }))
  const folded = parts.flatMap((part) => part.folded)
  const kept = parts.flatMap((part) => [...part.kept, ...part.after, ...part.live])
  const answer = parts.flatMap((part) => part.answer)
  const atWork = parts.flatMap((part) => part.live)
  const live = new Set(atWork)
  const openFrom = steps.openFrom(atWork, STEPS, ctx.eventSequences)
  // The steps of a turn at work before its newest notes, but not what asks the person or shows them something.
  const older = new Set(
    atWork
      .slice(0, openFrom)
      .filter((b) => !(STEPS.reply(b) && !isNote(b, STEPS)) && !(b.kind === 'event' && b.event.kind === 'content')),
  )
  // With the work hidden the turn keeps one line for all of it, from its first step on: the notes and the steps in the
  // order they came, drawn once it is opened.
  const lineNames = workHidden ? hiddenTurnNames(turn, ctx.eventSequences) : undefined
  const lineKey = lineNames?.key
  const compactions = workHidden ? workCompactions(turn.items) : new Set<Block>()
  const work = workHidden
    ? turn.items.filter((b) => compactions.has(b) || !conversationBlocks([b], display).length)
    : []
  // It never closes by itself, so a call left open while calls were shown does not hold it open.
  const [lineOpen] = useFold(lineKey === undefined ? [] : [lineKey], NOTHING_INSIDE, lineNames?.before)
  const hiddenWork = new Set(work)
  const inLine = workHidden
    ? hiddenTurnSteps(
        parts.flatMap((part) => part.items),
        {
          ...STEPS,
          reply: (b) => STEPS.reply(b) || (b.kind === 'event' && b.event.kind === 'content'),
          hidden: (b) => hiddenWork.has(b),
        },
        { items: atWork, older: (b) => older.has(b), open: lineOpen },
      )
    : new Set<Block>()
  // What the agent did after a message sent into the turn stands under that message once the line is open, so the end of
  // the chat is where the turn is at. Closed, the one line holds all of it.
  const steered = parts.findIndex((part, index) => index > 0 && part.steer)
  const under = new Set(lineOpen && steered > 0 ? parts.slice(steered).flatMap((part) => part.items) : [])
  const atTop = (b: Block) => inLine.has(b) && !under.has(b)
  const didAnswer = answered(turn.items, STEPS)
  const renderBlock = (
    b: Block,
    latest = false,
    toolEntries?: ToolEntry[],
    first: Block = b,
    thoughts?: { text: string; blocks: Block[] },
    follows = false,
  ) => (
    <TranscriptBlock
      key={blockIndex(first, blocks)}
      block={b}
      toolEntries={toolEntries}
      thoughts={thoughts}
      ctx={ctx}
      turn={turn}
      finished={finished}
      assistantActions={finished && !cutShort && answer.includes(b) && !footed.has(b)}
      latest={latest}
      step={live.has(first) && stepBlock(b)}
      quiet={quiet.has(b)}
      follows={follows}
      listed={inLine.has(first)}
    />
  )
  const eventOf = (block: Block) => (block.kind === 'event' ? block.event : null)
  const familyOf = (block: Block): EventFamily | null => {
    const event = eventOf(block)
    if (!event) return null
    if (threadNoteOf(event)) return 'threads'
    if (dividerEvent(event)) return 'divider'
    // Threads started for one request keep their own heading and combined report.
    if (event.kind === 'threads-started') return event.request ? null : 'started'
    return ctx.goalNotes.has(event) ? 'goal' : null
  }
  /** Shown by a started thread's row above, or a goal's tick that no row tells. */
  const drawsNothing = (block: Block) =>
    ctx.reports.asked.has(block) || (eventOf(block)?.kind === 'goal' && !ctx.goalNotes.has(eventOf(block)!))
  /** Under the newest change of login the person made: the button that moves the threads started before it. */
  const movesEarlier = (items: readonly Block[]) => {
    const block = items.findLast((item) => newestSettings(blockIndex(item, blocks), blocks))
    const event = block && eventOf(block)
    if (event?.kind !== 'settings' || !ctx.live || ctx.readOnly || !ctx.taskId) return null
    if (!chosenByPerson(event.reason) || !changedLogin(event.settings, event.previous)) return null
    return <EarlierLoginMove taskId={ctx.taskId} settings={event.settings} at={event.at} />
  }
  const renderRun = ({ family, items }: EventRun<Block>) => {
    const [first] = items
    const events = items.map((block) => eventOf(block)!)
    if (family !== 'threads' && family !== 'divider' && items.length === 1) return renderBlock(first)
    return (
      <TranscriptBlock
        key={blockIndex(first, blocks)}
        block={first}
        ctx={ctx}
        turn={turn}
        finished={finished}
        assistantActions={false}
        events={events}
      >
        {family === 'divider' ? (
          <ThreadEvents
            events={events.flatMap((event) => dividerEvent(event) ?? [])}
            sessionId={ctx.sessionId}
            memoryKey={eventRunKey(first, ctx.eventSequences)}
            onReviewAccess={ctx.onReviewAccess}
            newest={ctx.live && !ctx.readOnly && items.some((item) => newestSettings(blockIndex(item, blocks), blocks))}
            moveEarlier={movesEarlier(items)}
          />
        ) : family === 'threads' ? (
          <ThreadNotes
            notes={events.flatMap((event) => threadNoteOf(event) ?? [])}
            memoryKey={eventRunKey(first, ctx.eventSequences)}
          />
        ) : family === 'started' ? (
          <ThreadsStartedCard
            threads={events.flatMap((event) => (event.kind === 'threads-started' ? event.threads : []))}
            news={new Map(items.flatMap((block) => [...(ctx.reports.rows.get(block) ?? [])]))}
            later={new Set(items.flatMap((block) => [...(ctx.reports.later.get(block) ?? [])]))}
            older={olderInGroup(
              ctx.reports,
              items.flatMap((key, index) => {
                const event = events[index]!
                return event.kind === 'threads-started' ? [{ key, threads: event.threads }] : []
              }),
            )}
            here={ctx.taskId}
          />
        ) : (
          <GoalNote
            change={ctx.goalNotes.get(events.at(-1)!)!}
            earlier={events.slice(0, -1).map((event) => ctx.goalNotes.get(event)!)}
            onOpenGoal={ctx.onOpenGoal}
          />
        )}
      </TranscriptBlock>
    )
  }
  // Several sub-agents in a row read as one line with a summary, expanding to a line per agent. `answers` marks the
  // newest reply among them, for a list that holds the turn's answer. Small event rows of one
  // family fold the same way, without the lines a started thread's own row above already shows.
  const renderList = (list: Block[], answers = false) => {
    const hidden = (item: ListItem) => !Array.isArray(item) && item.kind === 'event' && drawsNothing(item)
    const runs = foldEventRuns<ListItem>(
      groupToolThinking(groupAgentRuns(list)),
      (item) => (!Array.isArray(item) && item.kind === 'event' ? familyOf(item) : null),
      hidden,
    )
    type Row = (typeof runs)[number]
    /** The events of a row that is a small line. */
    const lineOf = (row: Row): AgentEvent[] | null => {
      if (Array.isArray(row)) return null
      const events = row.kind === 'event-run' ? row.items.flatMap(blockEvents) : row.kind === 'event' ? [row.event] : []
      const goalOf = (event: AgentEvent) => ctx.goalNotes.get(event)?.type
      return events.length && events.every((event) => quietLine(event, goalOf(event))) ? events : null
    }
    const renderRow = (item: Row) =>
      !Array.isArray(item) && item.kind === 'event-run' ? (
        renderRun(item as EventRun<Block>)
      ) : Array.isArray(item) ? (
        <TranscriptBlock
          key={blockIndex(item[0]!, blocks)}
          block={item[0]!}
          ctx={ctx}
          turn={turn}
          finished={finished}
          assistantActions={false}
          events={item.flatMap(blockEvents)}
          step={live.has(item[0]!)}
        >
          <AgentGroup
            memoryKey={agentsKey(agentOf(item[0]!).agentId)}
            tasks={item.map(agentOf)}
            live={ctx.live}
            onOpen={ctx.onOpenAgent}
            onOpenNewTab={ctx.onOpenAgentInNewTab}
            onStop={ctx.onStopTask}
            readOnly={ctx.readOnly}
          />
        </TranscriptBlock>
      ) : item.kind === 'work' ? (
        renderBlock(item.block, false, item.entries, item.first)
      ) : item.kind === 'thoughts' ? (
        renderBlock(item.block, false, undefined, item.block, item)
      ) : (
        renderBlock(item, answers && item === ctx.latestAssistant)
      )
    return foldUpdates<Row>(
      runs,
      (row) => !!lineOf(row),
      (row) => !Array.isArray(row) && row.kind !== 'event-run' && hidden(row),
    ).map((row) => {
      if (Array.isArray(row) || row.kind !== 'updates') return renderRow(row as Row)
      const lines = row.items as Row[]
      const first = blockEvents(lines[0]!)[0]!
      const events = lines.flatMap((line) => lineOf(line) ?? [])
      return (
        <UpdatesRow
          key={`updates:${ctx.eventSequences.get(first) ?? ''}`}
          events={events}
          memoryKey={`updates:${ctx.eventSequences.get(first) ?? ''}`}
        >
          {lines.map(renderRow)}
        </UpdatesRow>
      )
    })
  }
  const outcome = turnOutcome({
    resultFailed: turn.ended && !!turn.failed,
    resultInterrupted: turn.ended && !!turn.interrupted,
    endedFailed: !turn.ended && !!turn.failed,
    endedStopped: !turn.ended && !!turn.interrupted,
    isLast,
    threadStopped: !!ctx.stopped,
    threadFailed: !!ctx.failed,
    ...(ctx.restored ? { threadState: 'restored' as const } : {}),
    answered: didAnswer,
    unreported: !!turn.unreported,
    nextMessage: !!turn.nextMessage,
  })
  // It ended in the middle of its work: its last reply is a note on that work, kept in view so there is something to read.
  const cutShort = finished && outcome !== 'worked' && !didAnswer
  const quiet = new Set(cutShort ? answer.filter((b) => isNote(b, STEPS)) : [])
  // The buttons of a part's last reply stand in the part's foot, under all that belongs to the reply.
  const replies = parts.map((part) =>
    finished && !cutShort ? part.answer.findLast((b) => STEPS.reply(b) && visibleReply(STEPS.text(b)).trim()) : null,
  )
  const footed = new Set<Block | null | undefined>(replies)
  // The turn is done (or idle with no stop or failure), yet the thread is still at work under it: sub-agents or
  // awaited commands it started are running, or the agent picked the work up again and has shown nothing new. Its clock
  // keeps running until the thread stops.
  const resumed = isLast && finished && outcome === 'worked' && !needsInput && (working || ctx.helpersWorking)
  // A turn still running counts at its top, where the "Worked for" line will be.
  const running = isLast && !finished && working && !needsInput
  const startedAt = turn.cut
    ? isLast && (running || resumed)
      ? (ctx.turnStartedAt ?? undefined)
      : undefined
    : (turn.startedAt ?? (folded[0] ? blockAt(folded[0]) : undefined))
  const from = startedAt ?? (turn.user && !turn.cut ? blockAt(turn.user) : undefined)
  // The waits of a turn whose start is not loaded may not be either, so its host's own count is read.
  const standing =
    from !== undefined && isLast && (running || resumed || needsInput)
      ? workClock(from, turn.cut ? ctx.turnPaused : pausedSince(pauses, from))
      : undefined
  const still = standing?.worked
  const counted = useElapsed(standing?.since, !ctx.offline && (resumed || running) && still === undefined)
  const clock = ctx.offline ? null : (still ?? counted)
  const endedAt =
    clock !== null && standing && startedAt !== undefined
      ? standing.since + clock
      : (turn.endedAt ??
        (finished || needsInput ? turn.items.map(blockAt).findLast((at) => at !== undefined) : undefined))
  /** How long the agent worked between two times, without what it waited out. */
  const worked = (start: number, end: number) => Math.max(0, end - start - pausedWithin(pauses, start, end).ms)
  const duration =
    startedAt === undefined || endedAt === undefined
      ? undefined
      : clock !== null && standing
        ? clock
        : worked(startedAt, endedAt)
  // Every way a turn ends but a clean result: its line says how, from explicit evidence only.
  const ended = finished && !resumed
  const time = (ms: number | undefined) => (ms === undefined ? undefined : formatDuration(ms))
  const workingOpts = {
    goal: ctx.goalActive,
    starting: isLast && !!ctx.starting,
  }
  // What the turn changed is shown once it is done: while the agent is still at work the files keep changing, and the
  // block would sit above work that is still coming.
  const shownReviews = isLast && (running || resumed) ? undefined : reviews
  // A review belongs where its work ended: before the first message steered in after it, as on the phone. Pinned to
  // the turn's end it slid down under everything a later steer started.
  const heads = parts.map((part) =>
    part.steer?.kind === 'event' ? ctx.eventSequences.get(part.steer.event) : undefined,
  )
  const reviewPart = (review: TurnReview) => partAfter(heads, review.endSeq ?? Infinity)
  const steerKey = (block: Block) => {
    const seq = block.kind === 'event' ? ctx.eventSequences.get(block.event) : undefined
    return ctx.steerKeys?.get(String(seq)) ?? blockIndex(block, blocks)
  }
  // Every review that ends in one part shares one card, so a long part never stacks a card per review.
  const partChanges = (index: number) => {
    const shown = shownReviews?.filter((review) => reviewPart(review) === index) ?? []
    return shown.length ? <TurnChanges key={shown.map((review) => review.id).join(',')} reviews={shown} /> : null
  }
  // What the turn did with memory, in one row where its work ended. What was learned from work that ended before a later
  // steer stays above that steer; the rest, a skill fixed part-way through included, waits for the turn's end with the
  // notes: while the turn runs, more may still be read or saved.
  const sequences = turnSequences(turn, ctx.eventSequences)
  const partMemory = (index: number) => {
    const last = index === parts.length
    return (
      <TurnMemory
        sessionId={ctx.sessionId}
        sequences={sequences}
        here={(seq) => (!last || turn.ended) && partAfter(heads, seq) === index}
        work={last && finished && !resumed ? { user: turn.user, items: turn.items, results: ctx.results } : undefined}
        memoryKey={`memory:${sequences[0] ?? ''}:${last ? 'end' : index}`}
        readOnly={ctx.readOnly}
      />
    )
  }
  /**
   * What ends a part of the turn, in one order everywhere: what the agent did with memory, what it changed, a goal it
   * finished, then the reply's buttons and time as the last row. `chat.css` keeps one step between them.
   */
  const partFoot = (index: number) => {
    const part = parts[index - 1]
    const reply = replies[index - 1]
    const last = index === parts.length
    const event = reply && eventOf(reply)
    const behind = reply ? part!.items.slice(part!.items.indexOf(reply) + 1) : []
    // Drawn between the reply and this foot, such as a report that came after it.
    const between = behind.some((b) => !drawsNothing(b) && !atTop(b) && !part!.folded.includes(b))
    return (
      <div className={TURN_FOOT_CLASS} data-under-reply={reply && !between ? '' : undefined}>
        {(last || parts[index]?.steer) && partMemory(index)}
        {partChanges(index)}
        {last && completedGoals?.map((done) => <GoalDone key={done.id} goal={done} onOpenGoal={ctx.onOpenGoal} />)}
        {event?.kind === 'text' && (
          <ReplyActions
            event={event}
            latest={reply === ctx.latestAssistant}
            forkSeq={ctx.canFork ? ctx.eventSequences.get(event) : undefined}
            inChat={ctx.chat}
            className="group-hover/turn:opacity-100"
          />
        )}
      </div>
    )
  }
  // The steps a part of a turn at work shows: its older ones in one line, then the open ones.
  const renderLive = ({ items, live: steps }: { items: Block[]; live: Block[] }) => {
    if (workHidden) return renderList(steps.filter((b) => !atTop(b)))
    const { folded: past, kept: held } = foldSteps(
      steps.filter((b) => older.has(b)),
      ctx.outcomes,
      ctx.results,
      ctx.toolApprovals,
    )
    return [
      ...(past.length
        ? [
            <EarlierSteps
              key={`earlier-${blockIndex(past[0]!, blocks)}`}
              steps={stepCount(past, STEPS)}
              memoryKey={earlierKey(items[0]!, ctx.eventSequences)}
              events={past}
              inside={past.flatMap((block) => blockOpenKeys(block, ctx.eventSequences))}
            >
              {() => renderList(past)}
            </EarlierSteps>,
          ]
        : []),
      ...renderList([...held, ...steps.filter((b) => !older.has(b))]),
    ]
  }
  // The line that says how long the turn has run so far, which the status line under the chat defers to while in view.
  const clockRef = isLast && (running || resumed) && (clock !== null || ctx.offline) ? ctx.turnClock.row : undefined
  const waitingOnPerson = isLast && !finished && needsInput
  const stillFor = still === undefined ? undefined : elapsedText(still)
  const waitingLabel = pausedHeadline(translate, 'person', ctx.offline ? undefined : stillFor)
  const pausedLabel =
    !ctx.offline && standing?.why && stillFor !== undefined ? pausedHeadline(translate, standing.why, stillFor) : null
  // A finished turn's time is its work; what it waited out is told on hover.
  const waited =
    ended && startedAt !== undefined && endedAt !== undefined
      ? (waitedLine(pausedWithin(pauses, startedAt, endedAt), translate, formatDuration) ?? undefined)
      : undefined
  // The turn's whole time, from its message to its end, through every steer and every time the agent carried it on by
  // itself; each later part says how long it went on from there ("Continued for").
  const wholeLabel = ended
    ? outcomeHeadline(outcome, translate, time(duration))
    : waitingOnPerson
      ? waitingLabel
      : ctx.offline
        ? `${translate('Last known')} · ${workingHeadline(translate, workingOpts)}`
        : (pausedLabel ??
          workingHeadline(translate, {
            ...workingOpts,
            ...(duration === undefined ? {} : { elapsed: elapsedText(duration) }),
          }))
  // Once work is folded (a wake carrying the turn on), its row counts instead, so the clock is not shown twice.
  const topLine = (() => {
    if (workHidden && (inLine.size || folded.length)) return wholeLabel
    if (folded.length) return null
    if (ended) return steps.live || outcome !== 'worked' ? outcomeHeadline(outcome, translate, time(duration)) : null
    if (isLast && needsInput) return waitingLabel
    if (!running) return null
    if (ctx.offline) return `${translate('Last known')} · ${workingHeadline(translate, workingOpts)}`
    if (pausedLabel) return pausedLabel
    return workingHeadline(translate, { ...workingOpts, ...(clock !== null ? { elapsed: elapsedText(clock) } : {}) })
  })()
  /** Nothing stands between a message steered in and the one before it, and one sender wrote both. */
  const follows = (index: number) => {
    for (let at = index - 1; at >= 0; at--) {
      if (parts[at]!.items.length || partChanges(at + 1)) return false
      const above = parts[at]!.steer ?? (topLine === null ? turn.user : null)
      if (!above) return false
      const event = eventOf(above)
      if (event?.kind !== 'user') return false
      const own = eventOf(parts[index]!.steer!)
      if (userMessageShown(event)) return own?.kind === 'user' && sameSender(event.from, own.from)
    }
    return false
  }
  return (
    <div
      className={`group/turn ${TURN_CLASS} [&_>_[data-block-index]:has(.msg.user)]:flex [&_>_[data-block-index]:has(.msg.user)]:justify-end`}
      data-open-end={statusFollows && !finished ? '' : undefined}
    >
      {dateSeparator !== undefined && <TurnDate at={dateSeparator} now={dateNow} />}
      {turn.user && renderBlock(turn.user, isLast && !answer.length && !kept.length && !folded.length)}
      {/* A turn whose only steps show outside its line keeps the line, with nothing to open. */}
      {topLine !== null &&
        (inLine.size && lineKey !== undefined ? (
          <TurnSummary
            clockRef={clockRef}
            label={topLine}
            asks={waitingOnPerson}
            hint={waited}
            memoryKey={lineKey}
            before={lineNames?.before}
            events={[...inLine]}
            holds={() =>
              [...inLine].map((b) =>
                b.kind === 'tools' ? [b, b.tools.map((tool) => ctx.results.get(tool.toolUseId))] : b,
              )
            }
          >
            {() => renderList([...inLine].filter(atTop))}
          </TurnSummary>
        ) : (
          <TurnRunning label={topLine} clockRef={clockRef} asks={waitingOnPerson} hint={waited} />
        ))}
      {/* One list, so a waiting steer and the part it starts once delivered are siblings under the same key. */}
      {parts
        .map((part, index) => {
          // The turn's first fold carries its whole time; each part after a steer says how long it went on from there.
          const first = parts.findIndex((p) => p.folded.length) === index
          const partEnd =
            index === parts.length - 1 ? endedAt : part.items.map(blockAt).findLast((at) => at !== undefined)
          const partStart = part.steer ? blockAt(part.steer) : startedAt
          const partDuration = partStart !== undefined && partEnd !== undefined ? worked(partStart, partEnd) : undefined
          const settled = ended || index < parts.length - 1
          const label = first
            ? wholeLabel
            : waitingOnPerson && index === parts.length - 1
              ? waitingLabel
              : partDuration !== undefined
                ? translate(settled ? 'Continued for {0}' : 'Continuing for {0}', {
                    '0': settled ? formatDuration(partDuration) : elapsedText(partDuration),
                  })
                : translate(settled ? 'Continued' : 'Continuing')
          return (
            <Fragment
              key={
                part.steer ? steerKey(part.steer) : index > 0 ? `resume-${blockIndex(part.items[0]!, blocks)}` : 'start'
              }
            >
              {index > 0 && partFoot(index)}
              {part.steer && renderBlock(part.steer, false, undefined, part.steer, undefined, follows(index))}
              {!workHidden && part.folded.length > 0 && (
                <TurnSummary
                  clockRef={first ? clockRef : undefined}
                  label={label}
                  asks={waitingOnPerson && (first || index === parts.length - 1)}
                  hint={first ? waited : undefined}
                  detail={
                    ended
                      ? toolCountsLine(
                          part.folded.flatMap((b) => (b.kind === 'tools' ? b.tools.map(toolKind) : [])),
                          translate,
                        )
                      : undefined
                  }
                  memoryKey={summaryKey(part.folded[0]!, ctx.eventSequences)}
                  inside={[
                    earlierKey(part.items[0]!, ctx.eventSequences),
                    ...part.folded.flatMap((block) => blockOpenKeys(block, ctx.eventSequences)),
                  ]}
                  events={part.folded}
                  sourceIndex={ctx.hasSourceSeq ? blockIndex(part.folded[0]!, blocks) : undefined}
                >
                  {renderList(part.folded)}
                </TurnSummary>
              )}
              {/* One list, so a reply keeps its place as it becomes the answer when the turn ends. In a list of its own it
                was mounted again, and its whole Markdown parsed and painted over. */}
              {workHidden
                ? [
                    ...renderList(
                      part.items.filter((b) => !atTop(b) && !live.has(b)),
                      true,
                    ),
                    ...renderLive(part),
                  ]
                : [
                    // With no answer between them, what stayed and what came after read as one list.
                    ...(part.answer.length
                      ? [
                          ...renderList(part.kept),
                          ...part.answer.map((b) => renderBlock(b, b === ctx.latestAssistant)),
                          ...renderList(part.after),
                        ]
                      : renderList([...part.kept, ...part.after])),
                    ...renderLive(part),
                  ]}
            </Fragment>
          )
        })
        .concat(
          <Fragment key="foot">{partFoot(parts.length)}</Fragment>,
          ...(steers ?? []).map((steer) => <Fragment key={steer.key}>{steer.node}</Fragment>),
        )}
    </div>
  )
}, sameTurnProps)
