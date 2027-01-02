import type { TranslationValues } from '@ramu/shared/i18n'
import { mergeThoughts } from '@ramu/shared/chat/workRow'
import type { AgentSessionState, AgentTask } from '@ramu/shared/types'
import { formatDuration } from '@ramu/shared/chat/agentActivity'
import { holdsTurn, turnWorkEnd } from '@ramu/shared/chat/helperPresentation'
import { approvalOutcome } from '@ramu/shared/chat/resolvedApprovals'
import { compactionsAtWork } from '@ramu/shared/chat/threadDivider'
import { turnShown } from '@ramu/shared/chat/turnResult'
import { continuedParts, routineWake, wakeOnlyOrigin } from '@ramu/shared/chat/turnContinuations'
import {
  answered,
  earlierStepsLabel,
  isNote,
  openNotesFrom,
  stepCount,
  type StepKinds,
} from '@ramu/shared/chat/turnNotes'
import { elapsedText } from '@ramu/shared/chat/agentActivity'
import {
  outcomeHeadline,
  pausedHeadline,
  turnOutcome,
  workingHeadline,
  type WorkingWait,
} from '@ramu/shared/chat/turnHeadline'
import {
  NO_PAUSES,
  pausedSince,
  pausedWithin,
  waitedLine,
  workClock,
  type TurnPause,
} from '@ramu/shared/chat/turnPauses'

export { formatDuration }

/** A message Ramu or another thread sent by itself (a report, a check result), not one the person wrote. */
const automatic = (item: TranscriptItem) =>
  item.kind === 'report' ||
  (item.kind === 'user' && !item.steered && !!item.from && item.from.kind !== 'channel-message')

/** One empty list, so a thread with no awaited commands asks the same of every turn each time. */
const NO_TASKS: readonly AgentTask[] = []

/** Translates English catalog copy; the caller passes the app's translator. */
type Say = (text: string, values?: TranslationValues) => string
// Node tests import this file directly, which cannot load the shared translator, so English is filled here.
export const english: Say = (text: string, values: TranslationValues = {}) =>
  text.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : placeholder,
  )
import type { TranscriptItem } from './types'

/**
 * The error a conversation ended on, by its row's id: nothing but turn ends and notes came after it. Only that one
 * offers Try again.
 */
export function endingError(items: readonly TranscriptItem[]): string | undefined {
  const last = items.findLast((item) => item.kind !== 'end' && item.kind !== 'note')
  return last?.kind === 'error' ? last.id : undefined
}

/**
 * Whether the rows drawn show the thread's running turn. A message sent from here that the host has not echoed yet
 * makes the thread busy before its turn has rows: until then the turn above it is over, so its answer is not streaming
 * and keeps its time and Copy, instead of dropping them for a moment and moving the chat.
 */
export function rowsShowRun(items: TranscriptItem[], running: boolean, nextSent: boolean): boolean {
  if (!running || !nextSent) return running
  const lastUser = items.findLastIndex((item) => item.kind === 'user')
  // What only remarks on a turn may follow its end. Anything else after it is the agent carrying on by itself.
  const newest = items.slice(lastUser + 1).findLast((item) => item.kind !== 'note' && item.kind !== 'memory')
  return newest?.kind !== 'end'
}

/** A background command that ended well is a routine step; one that failed, or a stop asked for, stays in view. */
const commandFinished = (item: TranscriptItem): item is Extract<TranscriptItem, { kind: 'note' }> =>
  item.kind === 'note' && item.command?.state === 'finished'

const settled = (item: TranscriptItem) =>
  item.kind === 'text' ||
  (item.kind === 'tool' &&
    item.status === 'completed' &&
    (!item.approval || approvalOutcome(item.approval.outcome).state === 'allowed')) ||
  item.kind === 'thinking' ||
  item.kind === 'earlier-work' ||
  (item.kind === 'note' && !!item.within) ||
  commandFinished(item) ||
  // Ramu saying the commands the agent waited on all passed is a step of the work, as on the desktop.
  (item.kind === 'user' && !item.steered && routineWake(item.from)) ||
  (item.kind === 'plan' && item.entries.every((entry) => entry.status === 'completed')) ||
  // As on the desktop, sub-agents that all finished fold with the work around them; one at work or failed stays in view.
  (item.kind === 'agents' && item.agents.every((agent) => agent.status === 'completed')) ||
  (item.kind === 'permission' && item.decision === 'allow') ||
  (item.kind === 'elicitation' && item.outcome !== undefined) ||
  (item.kind === 'secret' && !!item.outcome?.startsWith('saved'))

/** Marked copies stay the same object while their item does, so the list does not draw them again. */
const compactedWithin = new WeakMap<TranscriptItem, TranscriptItem>()
/** The turn with the compactions the agent went on after marked as part of its work, so they fold with it. */
function withWorkCompactions(turn: TranscriptItem[]): TranscriptItem[] {
  const steps = compactionsAtWork(turn, {
    compaction: (item) =>
      item.kind === 'note' && item.divider?.kind === 'compaction' && item.divider.state === 'completed',
    work: (item) => ['text', 'thinking', 'tool', 'agents', 'earlier-work'].includes(item.kind),
  })
  if (!steps.size) return turn
  return turn.map((item) => {
    if (!steps.has(item)) return item
    const marked = compactedWithin.get(item) ?? ({ ...item, within: true } as TranscriptItem)
    compactedWithin.set(item, marked)
    return marked
  })
}

/** What the note rules read the thread's items as, before and after calls are grouped. */
export const STEPS: StepKinds<TranscriptItem> = {
  reply: (item) => item.kind === 'text',
  text: (item) => (item.kind === 'text' ? item.text : ''),
  calls: (item) => {
    if (item.kind === 'tool') return 1
    if (item.kind === 'tools') return item.tools.length
    if (item.kind === 'agents') return item.agents.length
    return item.kind === 'earlier-work' ? item.steps : 0
  },
}

/** The note a turn was cut off on keeps its quiet row while its item does, so the list does not draw it again for news elsewhere. */
const quieted = new WeakMap<TranscriptItem, TranscriptItem>()
const quietNote = (item: TranscriptItem): TranscriptItem => {
  if (item.kind !== 'text' || !isNote(item, STEPS)) return item
  const known = quieted.get(item)
  if (known) return known
  const quiet = { ...item, quiet: true as const }
  quieted.set(item, quiet)
  return quiet
}

/**
 * A turn that was at work while the reader was away from the end of the chat, named by its first item, and where its open
 * steps began. Until they are back it is drawn as it was, even once it is done, so nothing folds under them.
 */
export interface HeldTurn {
  turn: string
  open?: string
}

/** Where the running turn's open steps begin in its rows, for `HeldTurn`. */
export function openStep(rows: readonly TranscriptItem[]): Pick<HeldTurn, 'open'> {
  const line = rows.findLast((row) => row.kind === 'summary' && !!(row.earlier ?? row.live?.open))
  const open = line?.kind === 'summary' ? (line.earlier?.open ?? line.live?.open) : undefined
  return open === undefined ? {} : { open }
}

const NOTHING_HELD: readonly HeldTurn[] = []

/** The agent's calls, here, starting sub-agents (whose card stands for the call) or left on the host until opened. */
const madeCalls = (item: TranscriptItem) =>
  item.kind === 'tool' || item.kind === 'agents' || (item.kind === 'earlier-work' && item.steps > 0)

/** A step the finished turn's line does not fold: a call that failed or was declined, or a sub-agent that did. */
const loose = (item: TranscriptItem) =>
  item.kind === 'tool' || item.kind === 'agents' || (item.kind === 'note' && !!item.command)

/** An update sent with the message before it: another thread's or Ramu's row, or a helper's report. */
const joinedTo = (item: TranscriptItem) => (item.kind === 'user' || item.kind === 'report') && !!item.joined

/**
 * A message that opened a part of a running turn: one sent into it, or a report it carried on from. Ramu only waking the
 * agent to go on is a step of its work.
 */
export const opensPart = (item: TranscriptItem) =>
  item.kind === 'report' ||
  (item.kind === 'user' && (!!item.steered || (automatic(item) && !wakeOnlyOrigin(item.from))))

/** The thread's items by turn, and where in them the agent carried a turn on by itself, as the desktop splits them. */
export function splitTurns(items: readonly TranscriptItem[]): {
  turns: TranscriptItem[][]
  resumes: Set<TranscriptItem>
} {
  const turns: TranscriptItem[][] = []
  // Work after a turn's end opens a turn too, unless the result it ended on says the agent carried the turn on.
  let ended = false
  let continues = false
  // Where the agent carried a turn on by itself: each starts a "Continued for" part.
  const resumes = new Set<TranscriptItem>()
  for (const item of items) {
    const output =
      item.kind === 'text' || item.kind === 'thinking' || item.kind === 'tool' || item.kind === 'earlier-work'
    if (ended && continues && turns.length && (output || automatic(item))) {
      resumes.add(item)
      turns.at(-1)!.push(item)
      ended = false
      continues = false
      continue
    }
    // A message steered into a running turn continues it: one start, one timer, one summary row.
    const opens = item.kind === 'user' && !(item.steered && turns.length)
    if (opens || !turns.length || (ended && output)) {
      // A message steered in while the answer was already being written: no step followed it, so the provider ran it as
      // this next turn. It heads that turn, as on the desktop, instead of sitting above an answer that never saw it.
      const before = !opens && turns.length ? turns.at(-1)! : []
      const at = before.findLastIndex((entry) => entry.kind === 'user' && entry.steered && !entry.joined)
      // Updates sent in the same request stay behind it.
      let end = at + 1
      while (end < before.length && joinedTo(before[end]!)) end++
      // A goal carrying on by itself after the result is its own work, not the turn of a message steered in before it.
      const carried = before.findLastIndex((entry) => entry.kind === 'end' && !!entry.carried)
      const late = at > 0 && at > carried && !before.slice(at + 1).some(madeCalls) ? before.splice(at, end - at) : []
      turns.push(late)
      ended = false
    }
    turns.at(-1)!.push(item)
    if (item.kind === 'end') {
      ended = true
      if (item.ended) continues = !!item.continues
    }
  }
  return { turns, resumes }
}

/**
 * The newest turn of a chat, named by what started it: the person's message mostly. A report or a wake the agent carried
 * a turn on from starts none.
 */
export const newestTurn = (items: readonly TranscriptItem[]): string | undefined =>
  splitTurns(items).turns.at(-1)?.[0]?.id

/**
 * Mirrors the desktop's per-turn layout. The running turn shows its steps as they come. Once a turn is done its routine
 * steps fold into one row ("Worked for 22s"); the answer, failed or open steps, and
 * unanswered prompts stay visible. That row keeps counting, saying what the turn is doing, while the thread is still at
 * work under it. Work the agent picks up by itself
 * after a clean result that carries the turn on (a goal still active, the commands it waited on ending, a helper
 * reporting back, a message from Ramu or another thread soon after) stays in the turn, so its clock never starts over:
 * like what follows a steer, it reads "Continued for …".
 */
export function foldTurns(
  items: TranscriptItem[],
  live: boolean,
  waiting: boolean,
  say: Say = english,
  /** Background commands the agent said it was waiting on; they are not transcript items. */
  awaited: readonly AgentTask[] = NO_TASKS,
  /** A message is on its way: the thread turning busy for it must not read as the finished turn above resuming. */
  nextSent = false,
  /** The thread's current state, when known, so an explicit stop or failure applies even without a result item. */
  threadState?: AgentSessionState,
  held: readonly HeldTurn[] = NOTHING_HELD,
  /** A goal is active: the running turn's time is the goal's. */
  goal = false,
  /** Tool calls are hidden: a turn whose every step would show beside its line has the line all the same, to hold them. */
  hidden = false,
  /** The thread's waits, which its turns' times leave out. */
  pauses: readonly TurnPause[] = NO_PAUSES,
): TranscriptItem[] {
  const { turns, resumes } = splitTurns(items)
  const helpersOf = (turn: TranscriptItem[]) => turn.flatMap((item) => (item.kind === 'agents' ? item.agents : []))
  const startOf = (turn: TranscriptItem[] | undefined) => turn?.find((item) => item.at !== undefined)?.at
  /** Whether a turn began with a message from the person. */
  const messaged = (turn: TranscriptItem[] | undefined) => turn?.[0]?.kind === 'user' && !automatic(turn[0])
  // Sub-agents and awaited commands still running keep the thread working after the main agent's result.
  const helpersWorking =
    awaited.some(holdsTurn) || items.some((item) => item.kind === 'agents' && item.agents.some(holdsTurn))
  // While a sub-agent still works, a question does not stop the turn: its clock counts on until that ends.
  if (waiting && helpersWorking && !pauses.some((pause) => pause.to === undefined)) {
    waiting = false
    live = true
  }
  const fold = (whole: TranscriptItem[], index: number): TranscriptItem[] => {
    const turn = withWorkCompactions(whole)
    const user = turn[0]?.kind === 'user' ? turn[0] : undefined
    // Notes stay where they happened, as on the desktop: a goal set between tools sits between them, not trailing every
    // new step. Only the notes after the turn's last step (a stop, a settings change) close it.
    const steps = turn.filter((item) => item !== user && item.kind !== 'end')
    let tail = steps.length
    while (tail > 0 && steps[tail - 1]!.kind === 'note') tail--
    const notes = steps.slice(tail)
    const body = steps.slice(0, tail)
    // A turn carried on after a result ends with what came after its last carry-on, not with that first result.
    const lastResume = turn.findLastIndex((item) => resumes.has(item))
    const ends = turn.filter(
      (item, at): item is Extract<TranscriptItem, { kind: 'end' }> => item.kind === 'end' && at > lastResume,
    )
    const result = ends.find((item) => item.ended)
    const isLast = index === turns.length - 1
    const finished = Boolean(result) || !isLast || (!live && !waiting)
    const activeHelpers: WorkingWait[] = [...helpersOf(turn), ...awaited]
      .filter(holdsTurn)
      .map((task) => ({ name: task.name, isCommand: task.taskType === 'local_bash' }))
    // A thread opens on its latest events first. It starts with a message, so a first turn without one of its own, or
    // headed by a message steered into it, began in events still to come: how long it took is not known yet.
    const cut = index === 0 && (!user || (user.kind === 'user' && !!user.steered))
    const startedAt = cut
      ? undefined
      : (user?.at ?? body.find((item) => item.kind !== 'note' && item.at !== undefined)?.at)
    // Each steered message starts a part, and so does a report that carried the turn on. A wake that only says the
    // agent's commands or helpers finished stays in the part it continues, as on the desktop: one row, one clock.
    const parts = continuedParts(body, {
      steer: (item) => item.kind === 'user' && !!item.steered,
      resume: (item) => resumes.has(item),
      heads: (item) => automatic(item) && opensPart(item),
    })
    const kept = held.find((entry) => entry.turn === turn[0]!.id)
    // A running turn shows its steps as they come, and so does one held where the reader is.
    const atWork = !finished || !!kept
    // While the agent carries a finished turn on by itself, the work before the wake stays folded with its reply in
    // view, and only the wake's own steps show as they come.
    const wake = atWork ? parts.findLastIndex((part) => part.continuedFrom !== undefined) : -1
    const clock = startedAt === undefined ? undefined : workClock(startedAt, pausedSince(pauses, startedAt))
    /** The row's clock, counting or standing still while the turn waits; `text` words it while it counts. */
    const clockRow = (text: string) =>
      clock && {
        since: clock.since,
        ...(clock.worked === undefined || !clock.why
          ? { text }
          : { worked: clock.worked, text: pausedHeadline(say, clock.why, '{0}') }),
      }
    const waitingLabel = pausedHeadline(
      say,
      'person',
      clock?.worked === undefined ? undefined : elapsedText(clock.worked),
    )
    const counting =
      !finished && live && !waiting ? clockRow(workingHeadline(say, { elapsed: '{0}', goal })) : undefined
    const didAnswer = answered(body, STEPS)
    const outcome = turnOutcome({
      resultFailed: result?.failed,
      resultInterrupted: result?.interrupted,
      endedFailed: !result && (ends.some((item) => item.failed) || body.some((item) => item.kind === 'error')),
      endedStopped: !result && ends.some((item) => item.interrupted),
      isLast,
      threadState,
      answered: didAnswer,
      unreported: !ends.length,
      nextMessage: messaged(turns[index + 1]),
    })
    const baseEnd =
      (result ?? ends[0])?.at ?? body.findLast((item) => item.kind !== 'note' && item.at !== undefined)?.at
    // A completed turn lasted until the sub-agents it started and the commands it waited on were done, since the
    // person watched them under it.
    const endedAt =
      outcome === 'worked' && baseEnd !== undefined
        ? turnWorkEnd(baseEnd, [...helpersOf(turn), ...awaited], startOf(turns[index + 1]))
        : baseEnd
    /** How long the agent worked between two times, without what it waited out. */
    const worked = (start: number, end: number) => Math.max(0, end - start - pausedWithin(pauses, start, end).ms)
    const duration = startedAt !== undefined && endedAt !== undefined ? worked(startedAt, endedAt) : undefined
    const ending = outcomeHeadline(outcome, say, duration === undefined ? undefined : formatDuration(duration))
    /** Names a part's rows, the same while it runs and once it is folded, and however many turns come before it. */
    const partId = (part: (typeof parts)[number], p: number) =>
      part.head?.id ?? (p > 0 ? part.items[0]?.id : undefined) ?? turn[0]!.id
    /** The steps of the parts at work: each part's older ones in one line, then the open ones. */
    const liveRows = (steps: { id: string | number; head: TranscriptItem | null; items: TranscriptItem[] }[]) => {
      const all = steps.flatMap((part) => part.items)
      const at = kept ? (kept.open === undefined ? 0 : all.findIndex((item) => item.id === kept.open)) : -1
      const from = openNotesFrom(all, STEPS, at < 0 ? undefined : at)
      const open = all[from]
      const older = new Set(
        all.slice(0, from).filter((item) => settled(item) && (item.kind !== 'text' || isNote(item, STEPS))),
      )
      return steps.flatMap(({ id, head, items }): TranscriptItem[] => {
        const folded = items.filter((item) => older.has(item))
        return [
          ...(head ? [head] : []),
          ...(folded.length && open
            ? [
                {
                  kind: 'summary' as const,
                  id: `earlier-${id}`,
                  label: earlierStepsLabel(stepCount(folded, STEPS), say),
                  earlier: { open: open.id },
                  items: folded,
                },
              ]
            : []),
          ...items.filter((item) => !older.has(item)),
        ]
      })
    }
    // What its line adds: that it waits for the person, or on a finished turn what it waited out.
    const waitedOut =
      finished && !(isLast && waiting) && startedAt !== undefined && endedAt !== undefined
        ? waitedLine(pausedWithin(pauses, startedAt, endedAt), say, formatDuration)
        : null
    const told = {
      ...(!finished && isLast && waiting ? { asks: true as const } : {}),
      ...(waitedOut ? { waited: waitedOut } : {}),
    }
    if (atWork && wake < 0) {
      const steps = liveRows(parts.map((part, p) => ({ id: partId(part, p), ...part })))
      const top = finished
        ? ending
        : isLast && waiting
          ? waitingLabel
          : // Without a clock while the turn's start is still on the host.
            workingHeadline(say, { goal })
      return [
        ...(user ? [user] : []),
        {
          kind: 'summary' as const,
          id: `summary-${turn[0]!.id}`,
          label: top,
          ...(counting ? { running: counting } : {}),
          ...told,
          live: steps[0] ? { from: steps[0].id } : {},
          items: [],
        },
        ...steps,
        ...notes,
      ]
    }
    const going = wake >= 0
    const shownParts = going
      ? [
          ...parts.slice(0, wake),
          { head: parts[wake]!.head, items: parts[wake]!.items.slice(0, parts[wake]!.continuedFrom) },
        ]
      : parts
    const wakeSteps = going
      ? liveRows([
          {
            id: `${partId(parts[wake]!, wake)}-wake`,
            head: null,
            items: parts[wake]!.items.slice(parts[wake]!.continuedFrom),
          },
          ...parts.slice(wake + 1).map((part, p) => ({ id: partId(part, wake + 1 + p), ...part })),
        ])
      : []
    // It ended in the middle of its work: its last reply is a note on that work, kept in view so there is something to
    // read.
    const cutShort = finished && outcome !== 'worked' && !didAnswer
    // The turn is done (or idle with no stop or failure), yet the thread or its helpers are still at work under it:
    // its clock keeps running until they stop.
    const resumed = isLast && outcome === 'worked' && !waiting && !nextSent && (live || helpersWorking)
    const resumedOpts = activeHelpers.length ? { waitingOn: activeHelpers } : {}
    const total =
      going && !finished
        ? waiting
          ? waitingLabel
          : workingHeadline(say, { goal })
        : resumed
          ? workingHeadline(say, { ...resumedOpts, goal })
          : ending
    // Updates sent with the message that heads each part stay right under it, above the work that folds.
    const leads = shownParts.map((part) => {
      let lead = 0
      while (lead < part.items.length && joinedTo(part.items[lead]!)) lead++
      return lead
    })
    // The answer is the agent's last reply, kept below the fold with what arrived after it for the person. Parts
    // before the one with the answer fold whole, since what the agent said there was overtaken by the steer.
    const results = turnShown(
      shownParts.map((part, p) => part.items.slice(leads[p])),
      { reply: (item) => item.kind === 'text', folds: settled },
    )
    let first = true
    const shown = shownParts.flatMap((part, p) => {
      const last = p === shownParts.length - 1
      const head = part.items.slice(0, leads[p])
      const shownItems = part.items.slice(leads[p])
      // Replies from before the agent last carried the part on by itself were overtaken by the ones after: only the
      // latest stays in view. The desktop has the turn's result between them, which ends the run of replies there.
      const wokeAt = part.continuedFrom === undefined ? -1 : part.continuedFrom - leads[p]!
      const overtaken = results[p]!.answer.filter((item) => shownItems.indexOf(item) < wokeAt)
      const answer = results[p]!.answer.filter((item) => !overtaken.includes(item))
      const work = [...results[p]!.work, ...overtaken].sort((a, b) => shownItems.indexOf(a) - shownItems.indexOf(b))
      const { after } = results[p]!
      const folded = work.filter(settled)
      const kept = work.filter((item) => !settled(item))
      const from = part.head && 'at' in part.head ? part.head.at : startedAt
      const to = last ? endedAt : part.items.findLast((item) => item.kind !== 'note' && item.at !== undefined)?.at
      const span = from !== undefined && to !== undefined ? worked(from, to) : undefined
      // The first fold carries the turn's whole time, later ones how long the work went on after their steer.
      const label = first
        ? total
        : span !== undefined
          ? say('Continued for {0}', { 0: formatDuration(span) })
          : say('Continued')
      const since = first ? startedAt : from
      const running = going
        ? first
          ? counting
          : last && counting && since !== undefined
            ? { since: workClock(since, pausedSince(pauses, since)).since, text: say('Continuing for {0}') }
            : undefined
        : resumed && since !== undefined && (first || last)
          ? first
            ? clockRow(workingHeadline(say, { ...resumedOpts, elapsed: '{0}', goal }))
            : { since: workClock(since, pausedSince(pauses, since)).since, text: say('Continuing for {0}') }
          : undefined
      const lead = first
      if (folded.length) first = false
      return [
        ...(part.head ? [part.head] : []),
        ...head,
        ...(folded.length
          ? [
              {
                kind: 'summary' as const,
                id: `summary-${partId(part, p)}`,
                label,
                ...(running ? { running } : {}),
                ...(lead ? told : {}),
                ...(lead && going ? { live: wakeSteps[0] ? { from: wakeSteps[0].id } : {} } : {}),
                items: folded,
              },
            ]
          : []),
        ...kept,
        ...(cutShort ? answer.map(quietNote) : answer),
        ...after,
      ]
    })
    const bare: TranscriptItem[] =
      hidden && first && [...body, ...notes].some(loose)
        ? [
            {
              kind: 'summary',
              id: `summary-${turn[0]!.id}`,
              label: total,
              ...(going && counting
                ? { running: counting }
                : resumed && clock
                  ? { running: clockRow(workingHeadline(say, { ...resumedOpts, elapsed: '{0}', goal })) }
                  : {}),
              ...told,
              ...(going ? { live: wakeSteps[0] ? { from: wakeSteps[0].id } : {} } : {}),
              bare: true,
              items: [],
            },
          ]
        : []
    return [...(user ? [user] : []), ...bare, ...shown, ...wakeSteps, ...notes]
  }
  const segments = turns.map((turn, index) => {
    if (index === turns.length - 1 || held.some((entry) => entry.turn === turn[0]!.id)) return fold(turn, index)
    // A turn with a turn after it is finished: its rows depend only on its own items and these, so an unchanged one
    // keeps the rows it folded to (and their objects) instead of folding again on every update of the last turn.
    const key: FoldKey = {
      index,
      say,
      awaited,
      nextStart: startOf(turns[index + 1]),
      nextMessage: messaged(turns[index + 1]),
      hidden,
      pauses,
    }
    const known = foldedTurns.get(turn[0]!)
    if (known && sameFold(known, key, turn, resumes)) return known.rows
    const rows = fold(turn, index)
    foldedTurns.set(turn[0]!, { ...key, items: turn, resumed: turn.map((item) => resumes.has(item)), rows })
    return rows
  })
  // Tools run together across turns only where a turn's rows open with a step, so the turns between such places group
  // alone, and unchanged ones keep their groups.
  const grouped: TranscriptItem[] = []
  let chunk: TranscriptItem[][] = []
  const flush = () => {
    if (!chunk.length) return
    const known = groupedTurns.get(chunk[0]!)
    const rows =
      known && known.segments.length === chunk.length && known.segments.every((segment, at) => segment === chunk[at])
        ? known.rows
        : groupTools(chunk.flat())
    groupedTurns.set(chunk[0]!, { segments: chunk, rows })
    for (const row of rows) grouped.push(row)
    chunk = []
  }
  for (const segment of segments) {
    if (segment.length && !isStep(segment[0]!)) flush()
    chunk.push(segment)
  }
  flush()
  return grouped
}

/** What a finished turn's rows depend on besides its items. */
interface FoldKey {
  index: number
  say: Say
  awaited: readonly AgentTask[]
  nextStart: number | undefined
  nextMessage: boolean
  hidden: boolean
  pauses: readonly TurnPause[]
}
const foldedTurns = new WeakMap<
  TranscriptItem,
  FoldKey & { items: readonly TranscriptItem[]; resumed: readonly boolean[]; rows: TranscriptItem[] }
>()
const groupedTurns = new WeakMap<readonly TranscriptItem[], { segments: TranscriptItem[][]; rows: TranscriptItem[] }>()

function sameFold(
  known: FoldKey & { items: readonly TranscriptItem[]; resumed: readonly boolean[] },
  key: FoldKey,
  turn: readonly TranscriptItem[],
  resumes: ReadonlySet<TranscriptItem>,
): boolean {
  return (
    known.index === key.index &&
    known.say === key.say &&
    known.awaited === key.awaited &&
    known.pauses === key.pauses &&
    known.nextStart === key.nextStart &&
    known.nextMessage === key.nextMessage &&
    known.hidden === key.hidden &&
    known.items.length === turn.length &&
    turn.every((item, at) => item === known.items[at] && resumes.has(item) === known.resumed[at])
  )
}

/** The rows `groupTools` gathers into a run of work. */
const isStep = (item: TranscriptItem) => item.kind === 'tool' || item.kind === 'thinking' || commandFinished(item)

type Step = Extract<TranscriptItem, { kind: 'tool' | 'thinking' | 'note' }>

/**
 * Consecutive tools share one disclosure with the reasoning and finished background commands around them, in arrival
 * order. Unlike the desktop, the
 * phone keeps a thought that is still streaming inside its group too, whose headline says Thinking meanwhile, so the
 * small screen holds one compact row of work rather than reasoning spread between tools. A lone tool keeps its own
 * row, and a step with no tool beside it stands alone. Thoughts back to back become one, as on the desktop.
 */
export function groupTools(items: TranscriptItem[]): TranscriptItem[] {
  const grouped: TranscriptItem[] = []
  let run: Step[] = []
  const flush = () => {
    const tools = run.filter((step) => step.kind === 'tool')
    if (tools.length && run.length > 1) {
      const first = run[0]!
      grouped.push({ kind: 'tools', id: first.id, at: first.at, tools, entries: run })
    } else grouped.push(...run)
    run = []
  }
  // Thoughts back to back read as one row, named by the first so it stays as the person left it.
  const steps = mergeThoughts(
    items,
    (item) => (item.kind === 'thinking' ? item.text : null),
    (first, text) => ({ ...first, text }) as TranscriptItem,
  )
  for (const item of steps) {
    if (isStep(item)) {
      run.push(item)
      continue
    }
    flush()
    grouped.push(item.kind === 'summary' ? { ...item, items: groupTools(item.items) } : item)
  }
  flush()
  return grouped
}
