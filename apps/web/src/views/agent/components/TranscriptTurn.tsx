import { t as translate, useLanguage, currentLanguage, formatLocale } from '../../../i18n'
import { type ChatBlock as Block } from '@ramu/shared/chat/chatFolding'
import { foldEventRuns, type EventFamily, type EventRun } from '@ramu/shared/chat/eventRuns'
import { threadNoteOf } from '@ramu/shared/chat/threadNotes'
import { foldedNotes } from '@ramu/shared/chat/hiddenTurnFold'
import { formatChatDate } from '@ramu/shared/chat/chatDates'
import { elapsedText } from '@ramu/shared/chat/agentActivity'
import { outcomeHeadline, toolCountsLine, turnOutcome, workingHeadline } from '@ramu/shared/chat/turnHeadline'
import type { ChatGoal } from '@ramu/shared/types'
import { GoalDone, GoalNote } from '../../../chat/GoalBar'
import { TurnChanges } from '../../../Changes'
import { agentOf, blockAt, blockIndex, groupAgentRuns, movedOn, newestSettings, relativize } from '../lib/blocks'
import { formatDuration } from '../lib/format'
import { isLiveText } from '../lib/liveText'
import type { Turn, TranscriptContext } from '../types'
import { AgentGroup } from './AgentGroup'
import { AgentTaskRow } from './AgentTaskRow'
import { EventRow } from './EventRow'
import { ThreadsStartedCard } from './StartedThreads'
import { ThreadNotes } from './ThreadNotes'
import { ToolGroup } from './ToolGroup'
import { toolKind } from '@ramu/shared/chat/agentTools'
import { Marker, MarkerContent } from '@/components/ui/marker'
import { TurnRunning, TurnSummary } from './TurnSummary'
import { turnThinking } from '../lib/turnThinking'
import { useElapsed } from '../hooks/useElapsed'
import { turnParts } from '../lib/turns'
import { agentsKey, blockOpenKeys, eventRunKey, summaryKey } from '../lib/openRows'
import { groupToolThinking, isLiveToolGroup, type ToolEntry } from '../lib/toolThinking'
import { conversationBlocks } from '../lib/conversationBlocks'
import { sameTurnProps } from '../lib/turnProps'
import { Fragment, memo, useLayoutEffect, useRef, type ReactNode } from 'react'
import { reducedMotion } from '../../../workspace/panelMotion'
import { TurnLearning } from '../../../learning/TurnLearning'
import { TurnMemory } from '../../../learning/TurnMemory'

type TurnReview = React.ComponentProps<typeof TurnChanges>['reviews'][number]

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
  children?: React.ReactNode
}) {
  const index = blockIndex(b, ctx.blocks)
  const row = useRef<HTMLDivElement>(null)
  // A run arrives with its first entry, which may be a thought that was on screen before the calls joined it.
  const event = toolEntries?.[0] ?? (b.kind === 'tools' ? b.tools[0] : b.event)
  const { claimArrival } = ctx
  useLayoutEffect(() => {
    if (!event || !claimArrival?.(event) || reducedMotion()) return
    row.current?.classList.add('transcript-arrival')
  }, [event, claimArrival])
  return (
    <div ref={row} data-block-index={index}>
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
          <AgentTaskRow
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
            latest={latest || (b.event.kind === 'settings' && newestSettings(index, ctx.blocks))}
            news={ctx.reports.rows.get(b)}
            reports={ctx.reports.left.get(b)}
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
          />
        ))}
    </div>
  )
}

/** The day separator above a turn, and above a message just sent that will start one. */
export function TurnDate({ at, now }: { at: number; now: number }) {
  useLanguage()
  return (
    <Marker className="mt-5 mb-6 justify-center text-control [.turn:first-child_&]:mt-1">
      <MarkerContent>
        <time
          className="text-muted-foreground"
          dateTime={new Date(at).toISOString()}
          title={new Date(at).toLocaleString(formatLocale())}
        >
          {formatChatDate(at, now, currentLanguage())}
        </time>
      </MarkerContent>
    </Marker>
  )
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
  dateSeparator,
  dateNow,
  reviews,
  completedGoals,
  steers,
  ctx,
}: {
  turn: Turn
  isLast: boolean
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
  const { blocks, working, needsInput } = ctx
  // Only the conversation: the agent's work goes, and the status line under the transcript says it is at work.
  const workHidden = ctx.toolCalls === 'hidden'
  // A turn is done when the agent reported a result, a later message exists, or nothing is running any more.
  const finished = turn.ended || !isLast || (!working && !needsInput)
  // Each message steered in starts a part of the turn. The part with the agent's last reply ends in the answer, with
  // what arrived after it for the person; earlier parts fold whole once the turn is done, since what the agent said there
  // was overtaken by the steer.
  const split = turnParts(turn.items, turn.resumes)
  // The agent carrying the turn on by itself (a command or helper it started finished) keeps the work before it folded.
  const wake = split.findLastIndex((part) => part.continuedFrom !== undefined)
  const shown = turnThinking(
    split.map((part) => part.items),
    finished,
    ctx.outcomes,
    ctx.results,
    ctx.toolApprovals,
    wake < 0 ? undefined : { part: wake, from: split[wake]!.continuedFrom! },
  )
  const parts = split.map((part, index) => ({ ...part, ...shown[index]! }))
  const folded = parts.flatMap((part) => part.folded)
  const kept = parts.flatMap((part) => [...part.kept, ...part.after])
  const answer = parts.flatMap((part) => part.answer)
  const renderBlock = (
    b: Block,
    latest = false,
    toolEntries?: ToolEntry[],
    first: Block = b,
    thoughts?: { text: string; blocks: Block[] },
  ) => (
    <TranscriptBlock
      key={blockIndex(first, blocks)}
      block={b}
      toolEntries={toolEntries}
      thoughts={thoughts}
      ctx={ctx}
      turn={turn}
      finished={finished}
      assistantActions={finished && answer.includes(b)}
      latest={latest}
    />
  )
  const eventOf = (block: Block) => (block.kind === 'event' ? block.event : null)
  const familyOf = (block: Block): EventFamily | null => {
    const event = eventOf(block)
    if (!event) return null
    if (threadNoteOf(event)) return 'threads'
    // Threads started for one request keep their own heading and combined report.
    if (event.kind === 'threads-started') return event.request ? null : 'started'
    return ctx.goalNotes.has(event) ? 'goal' : null
  }
  /** Shown by a started thread's row above, or a goal's tick that no row tells. */
  const drawsNothing = (block: Block) =>
    ctx.reports.asked.has(block) || (eventOf(block)?.kind === 'goal' && !ctx.goalNotes.has(eventOf(block)!))
  const renderRun = ({ family, items }: EventRun<Block>) => {
    const [first] = items
    const events = items.map((block) => eventOf(block)!)
    if (family !== 'threads' && items.length === 1) return renderBlock(first)
    return (
      <TranscriptBlock
        key={blockIndex(first, blocks)}
        block={first}
        ctx={ctx}
        turn={turn}
        finished={finished}
        assistantActions={false}
      >
        {family === 'threads' ? (
          <ThreadNotes
            notes={events.flatMap((event) => threadNoteOf(event) ?? [])}
            memoryKey={eventRunKey(first, ctx.eventSequences)}
          />
        ) : family === 'started' ? (
          <ThreadsStartedCard
            threads={events.flatMap((event) => (event.kind === 'threads-started' ? event.threads : []))}
            news={new Map(items.flatMap((block) => [...(ctx.reports.rows.get(block) ?? [])]))}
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
  const renderList = (list: Block[], answers = false) =>
    foldEventRuns(
      groupToolThinking(groupAgentRuns(list)),
      (item) => (!Array.isArray(item) && item.kind === 'event' ? familyOf(item) : null),
      (item) => !Array.isArray(item) && item.kind === 'event' && drawsNothing(item),
    ).map((item) =>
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
      ),
    )
  const outcome = turnOutcome({
    resultFailed: turn.ended && !!turn.failed,
    resultInterrupted: turn.ended && !!turn.interrupted,
    endedFailed: !turn.ended && !!turn.failed,
    endedStopped: !turn.ended && !!turn.interrupted,
    isLast,
    threadStopped: !!ctx.stopped,
    threadFailed: !!ctx.failed,
  })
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
  const live = useElapsed(
    startedAt ?? (turn.user && !turn.cut ? blockAt(turn.user) : undefined),
    !ctx.offline && (resumed || running),
  )
  const endedAt =
    live !== null && startedAt !== undefined
      ? startedAt + live
      : (turn.endedAt ??
        (finished || needsInput ? turn.items.map(blockAt).findLast((at) => at !== undefined) : undefined))
  const duration = startedAt !== undefined && endedAt !== undefined ? Math.max(0, endedAt - startedAt) : undefined
  // Distinguish an error failure from a user stop using explicit evidence only; a missing result never implies a stop.
  const failed = finished && outcome === 'failed'
  const stopped = finished && outcome === 'stopped'
  // With the work hidden, the notes the agent wrote between its calls fold under the "Worked for" row, like its work.
  const notes = workHidden
    ? foldedNotes(
        parts.flatMap((part) => part.items),
        {
          reply: (b) => b.kind === 'event' && (b.event.kind === 'text' || b.event.kind === 'content'),
          text: (b) =>
            b.kind === 'event' && 'text' in b.event && typeof b.event.text === 'string' ? b.event.text : '',
          calls: (b) => b.kind === 'tools' || (b.kind === 'event' && ['agent', 'earlier-work'].includes(b.event.kind)),
        },
        finished && outcome === 'worked' && !resumed,
      )
    : new Set<Block>()
  const workingOpts = {
    goal: ctx.goalActive,
    starting: isLast && !!ctx.starting,
  }
  // What the turn changed is shown once it is done: while the agent is still at work the files keep changing, and the
  // block would sit above work that is still coming.
  const shownReviews = isLast && (running || resumed) ? undefined : reviews
  // A review belongs where its work ended: before the first message steered in after it, as on the phone. Pinned to
  // the turn's end it slid down under everything a later steer started.
  const reviewPart = (review: TurnReview) => {
    const at = parts.findIndex((part) => {
      const seq = part.steer?.kind === 'event' ? ctx.eventSequences.get(part.steer.event) : undefined
      return seq !== undefined && review.endSeq !== undefined && seq > review.endSeq
    })
    return at < 0 ? parts.length : at
  }
  const steerKey = (block: Block) => {
    const seq = block.kind === 'event' ? ctx.eventSequences.get(block.event) : undefined
    return ctx.steerKeys?.get(String(seq)) ?? blockIndex(block, blocks)
  }
  // Every review that ends in one part shares one card, so a long part never stacks a card per review.
  const partChanges = (index: number) => {
    const shown = shownReviews?.filter((review) => reviewPart(review) === index) ?? []
    return shown.length ? <TurnChanges key={shown.map((review) => review.id).join(',')} reviews={shown} /> : null
  }
  return (
    <div className="turn [&_>_[data-block-index]:has(.msg.user)]:flex [&_>_[data-block-index]:has(.msg.user)]:justify-end flex flex-col gap-4 min-w-0">
      {dateSeparator !== undefined && <TurnDate at={dateSeparator} now={dateNow} />}
      {turn.user && renderBlock(turn.user, isLast && !answer.length && !kept.length && !folded.length)}
      {/* Once work is folded (a wake carrying the turn on), its row counts instead, so the clock is not shown twice. */}
      {!workHidden && running && !folded.length && (
        <TurnRunning
          label={
            ctx.offline
              ? `${translate('Last known')} · ${workingHeadline(translate, workingOpts)}`
              : workingHeadline(translate, {
                  ...workingOpts,
                  ...(live !== null ? { elapsed: elapsedText(live) } : {}),
                })
          }
        />
      )}
      {/* A stopped or failed turn keeps its duration here when it has no folded work. */}
      {finished && !resumed && !folded.length && (stopped || failed) && (
        <div className="turn-working text-muted-foreground tabular-nums" role="status">
          <span>
            {outcomeHeadline(outcome, translate, duration === undefined ? undefined : formatDuration(duration))}
          </span>
        </div>
      )}
      {/* One list, so a waiting steer and the part it starts once delivered are siblings under the same key. */}
      {parts
        .map((part, index) => {
          // The turn's first fold carries its whole time; each part after a steer says how long it went on from there.
          const first = parts.findIndex((p) => p.folded.length) === index
          const partEnd =
            index === parts.length - 1 ? endedAt : part.items.map(blockAt).findLast((at) => at !== undefined)
          const partStart = part.steer ? blockAt(part.steer) : startedAt
          const partDuration =
            partStart !== undefined && partEnd !== undefined ? Math.max(0, partEnd - partStart) : undefined
          const settled = finished && outcome === 'worked' && !resumed
          const waitingOnPerson = isLast && !finished && needsInput
          // The turn's whole time, from its message to its end, through every steer and every time the agent carried it on
          // by itself; each later part says how long it went on from there ("Continued for").
          const elapsed =
            duration === undefined
              ? undefined
              : settled || stopped || failed
                ? formatDuration(duration)
                : elapsedText(duration)
          const label = first
            ? settled
              ? outcomeHeadline('worked', translate, elapsed)
              : failed
                ? outcomeHeadline('failed', translate, elapsed)
                : stopped
                  ? outcomeHeadline('stopped', translate, elapsed)
                  : waitingOnPerson
                    ? translate('Waiting for you')
                    : ctx.offline
                      ? `${translate('Last known')} · ${workingHeadline(translate, workingOpts)}`
                      : workingHeadline(translate, { ...workingOpts, elapsed })
            : waitingOnPerson && index === parts.length - 1
              ? translate('Waiting for you')
              : partDuration !== undefined
                ? translate(settled || index < parts.length - 1 ? 'Continued for {0}' : 'Continuing for {0}', {
                    '0': settled || index < parts.length - 1 ? formatDuration(partDuration) : elapsedText(partDuration),
                  })
                : translate(settled || index < parts.length - 1 ? 'Continued' : 'Continuing')
          return (
            <Fragment
              key={
                part.steer ? steerKey(part.steer) : index > 0 ? `resume-${blockIndex(part.items[0]!, blocks)}` : 'start'
              }
            >
              {partChanges(index)}
              {part.steer && renderBlock(part.steer)}
              {/* With the work hidden a finished turn keeps only its summary line, with nothing to open. */}
              {workHidden && first && (settled || stopped || failed) && !notes.size && (
                <div className="turn-working text-muted-foreground tabular-nums">
                  <span>{label}</span>
                </div>
              )}
              {workHidden && first && notes.size > 0 && (
                <TurnSummary label={label} memoryKey={summaryKey([...notes][0]!, ctx.eventSequences)}>
                  {renderList([...notes])}
                </TurnSummary>
              )}
              {!workHidden && part.folded.length > 0 && (
                <TurnSummary
                  label={label}
                  detail={
                    settled
                      ? toolCountsLine(
                          part.folded.flatMap((b) => (b.kind === 'tools' ? b.tools.map(toolKind) : [])),
                          translate,
                        )
                      : undefined
                  }
                  memoryKey={summaryKey(part.folded[0]!, ctx.eventSequences)}
                  inside={part.folded.flatMap((block) => blockOpenKeys(block, ctx.eventSequences))}
                  sourceIndex={ctx.hasSourceSeq ? blockIndex(part.folded[0]!, blocks) : undefined}
                >
                  {renderList(part.folded)}
                </TurnSummary>
              )}
              {/* One list, so a reply keeps its place as it becomes the answer when the turn ends. In a list of its own it
                was mounted again, and its whole Markdown parsed and painted over. */}
              {workHidden
                ? renderList(
                    conversationBlocks(part.items, 'hidden').filter((b) => !notes.has(b)),
                    true,
                  )
                : part.answer.length
                  ? [
                      ...renderList(part.kept),
                      ...part.answer.map((b) => renderBlock(b, b === ctx.latestAssistant)),
                      ...renderList(part.after),
                    ]
                  : renderList([...part.kept, ...part.after])}
            </Fragment>
          )
        })
        .concat(
          <Fragment key="changes">{partChanges(parts.length)}</Fragment>,
          ...(steers ?? []).map((steer) => <Fragment key={steer.key}>{steer.node}</Fragment>),
        )}
      {/* After the turn's answer, once its work is done: while it runs, more notes may still be read or saved. */}
      {finished && !resumed && (
        <TurnMemory user={turn.user} items={turn.items} results={ctx.results} readOnly={ctx.readOnly} />
      )}
      {turn.ended && (
        <TurnLearning
          sessionId={ctx.sessionId}
          items={turn.items}
          sequences={ctx.eventSequences}
          readOnly={ctx.readOnly}
        />
      )}
      {completedGoals?.map((done) => (
        <GoalDone key={done.id} goal={done} onOpenGoal={ctx.onOpenGoal} />
      ))}
    </div>
  )
}, sameTurnProps)
