import type { TranslationValues } from '@ramu/shared/i18n'
import { mergeThoughts } from '@ramu/shared/chat/workRow'
import type { AgentSessionState, AgentTask } from '@ramu/shared/types'
import { formatDuration } from '@ramu/shared/chat/agentActivity'
import { holdsTurn, turnWorkEnd } from '@ramu/shared/chat/helperPresentation'
import { approvalOutcome } from '@ramu/shared/chat/resolvedApprovals'
import { turnShown } from '@ramu/shared/chat/turnResult'
import { continuedParts, routineWake, wakeOnlyOrigin } from '@ramu/shared/chat/turnContinuations'
import {
  outcomeHeadline,
  turnOutcome,
  workingHeadline,
  type TurnCall,
  type WorkingWait,
} from '@ramu/shared/chat/turnHeadline'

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
const english: Say = (text: string, values: TranslationValues = {}) =>
  text.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : placeholder,
  )
import type { TranscriptItem } from './types'

/** The thread stopped on this error: only end markers and notes came after it, so continuing from it makes sense. */
export function endedOnError(items: TranscriptItem[], id: string): boolean {
  const index = items.findIndex((item) => item.id === id)
  return index >= 0 && items.slice(index + 1).every((item) => item.kind === 'end' || item.kind === 'note')
}

/**
 * A report from another thread that the agent answered since: a reply follows it before the next message. The newest
 * report stays open even then, so only a report with a newer one after it counts.
 */
export function reportAnswered(items: TranscriptItem[], id: string): boolean {
  let answered = answeredRows.get(items)
  if (!answered) {
    answered = answeredIn(items)
    answeredRows.set(items, answered)
  }
  return answered.has(id)
}

/** Each report row asks; read once for a thread's rows rather than once per report drawn. */
const answeredRows = new WeakMap<readonly TranscriptItem[], ReadonlySet<string>>()

/** The ids `reportAnswered` holds for, read from the end: whether a later report and a reply before the next message. */
function answeredIn(items: readonly TranscriptItem[]): ReadonlySet<string> {
  const answered = new Set<string>()
  let laterReport = false
  let reply = false
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index]!
    // An id seen again earlier is asked about at its first place, as `findIndex` reads it.
    if (laterReport && reply) answered.add(item.id)
    else answered.delete(item.id)
    if (item.kind === 'user') {
      reply = false
      if (item.from?.kind === 'thread-report') laterReport = true
    } else if (item.kind === 'text') reply = true
  }
  return answered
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
  commandFinished(item) ||
  // Ramu saying the commands the agent waited on all passed is a step of the work, as on the desktop.
  (item.kind === 'user' && !item.steered && routineWake(item.from)) ||
  (item.kind === 'plan' && item.entries.every((entry) => entry.status === 'completed')) ||
  // As on the desktop, sub-agents that all finished fold with the work around them; one at work or failed stays in view.
  (item.kind === 'agents' && item.agents.every((agent) => agent.status === 'completed')) ||
  (item.kind === 'permission' && item.decision === 'allow') ||
  (item.kind === 'elicitation' && item.outcome !== undefined) ||
  (item.kind === 'secret' && !!item.outcome?.startsWith('saved'))

/** The agent's calls, here, starting sub-agents (whose card stands for the call) or left on the host until opened. */
const madeCalls = (item: TranscriptItem) =>
  item.kind === 'tool' || item.kind === 'agents' || (item.kind === 'earlier-work' && item.steps > 0)

/** An update sent with the message before it: another thread's or Ramu's row, or a helper's report. */
const joinedTo = (item: TranscriptItem) => (item.kind === 'user' || item.kind === 'report') && !!item.joined

/** A tool row as the turn's headline counts it: the file it touched, or the command or query it ran. */
const turnCall = (item: TranscriptItem, activeTurn: boolean): TurnCall[] =>
  item.kind === 'tool'
    ? [
        {
          kind: item.source.kind,
          name: item.source.name,
          subject:
            item.file?.path ??
            (item.source.kind === 'execute' && item.source.summary && !/^[{[]/.test(item.source.summary.trim())
              ? item.source.summary
              : item.subject),
          ...(item.ramu ? { label: item.ramu.running } : {}),
          running: activeTurn && item.status === 'in_progress',
        },
      ]
    : []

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
): TranscriptItem[] {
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
  const helpersOf = (turn: TranscriptItem[]) => turn.flatMap((item) => (item.kind === 'agents' ? item.agents : []))
  const startOf = (turn: TranscriptItem[] | undefined) => turn?.find((item) => item.at !== undefined)?.at
  // Sub-agents and awaited commands still running keep the thread working after the main agent's result.
  const helpersWorking =
    awaited.some(holdsTurn) || items.some((item) => item.kind === 'agents' && item.agents.some(holdsTurn))
  const fold = (turn: TranscriptItem[], index: number): TranscriptItem[] => {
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
    const calls = turn.flatMap((item) => turnCall(item, !finished))
    const lastBody = body.at(-1)
    const isThinking =
      !calls.some((call) => call.running) &&
      (lastBody?.kind === 'thinking' ? true : calls.length === 0 && !body.some((item) => item.kind === 'text'))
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
      heads: (item) => automatic(item) && !(item.kind === 'user' && wakeOnlyOrigin(item.from)),
    })
    // While the agent carries a finished turn on by itself, the work before the wake stays folded with its reply in
    // view, and only the wake's own steps show as they come.
    const wake = finished ? -1 : parts.findLastIndex((part) => part.continuedFrom !== undefined)
    // A running turn shows its steps as they come; the status line above the composer says it is working.
    // It counts at its top, on the row its summary will take, so nothing moves when the steps fold.
    const liveOpts = { thinking: isThinking }
    const counting =
      live && !waiting && startedAt !== undefined
        ? { since: startedAt, text: workingHeadline(calls, say, { ...liveOpts, elapsed: '{0}' }) }
        : undefined
    if (!finished && wake < 0)
      return [
        ...(user ? [user] : []),
        ...(counting
          ? [
              {
                kind: 'summary' as const,
                id: `summary-${user?.id ?? index}`,
                label: workingHeadline(calls, say, liveOpts),
                running: counting,
                items: [],
              },
            ]
          : []),
        ...body,
        ...notes,
      ]
    const going = wake >= 0
    const shownParts = going
      ? [
          ...parts.slice(0, wake),
          { head: parts[wake]!.head, items: parts[wake]!.items.slice(0, parts[wake]!.continuedFrom) },
        ]
      : parts
    const wakeSteps = going
      ? [
          ...parts[wake]!.items.slice(parts[wake]!.continuedFrom),
          ...parts.slice(wake + 1).flatMap((part) => [...(part.head ? [part.head] : []), ...part.items]),
        ]
      : []
    const outcome = turnOutcome({
      resultFailed: result?.failed,
      resultInterrupted: result?.interrupted,
      endedFailed: !result && (ends.some((item) => item.failed) || body.some((item) => item.kind === 'error')),
      endedStopped: !result && ends.some((item) => item.interrupted),
      isLast,
      threadState,
    })
    const baseEnd =
      (result ?? ends[0])?.at ?? body.findLast((item) => item.kind !== 'note' && item.at !== undefined)?.at
    // A completed turn lasted until the sub-agents it started and the commands it waited on were done, since the
    // person watched them under it.
    const endedAt =
      outcome === 'worked' && baseEnd !== undefined
        ? turnWorkEnd(baseEnd, [...helpersOf(turn), ...awaited], startOf(turns[index + 1]))
        : baseEnd
    // The turn is done (or idle with no stop or failure), yet the thread or its helpers are still at work under it:
    // its clock keeps running until they stop.
    const resumed = isLast && outcome === 'worked' && !waiting && !nextSent && (live || helpersWorking)
    const duration = startedAt !== undefined && endedAt !== undefined ? Math.max(0, endedAt - startedAt) : undefined
    const resumedOpts = activeHelpers.length ? { waitingOn: activeHelpers } : {}
    const total = going
      ? waiting
        ? say('Waiting for you')
        : workingHeadline(calls, say, liveOpts)
      : resumed
        ? workingHeadline(calls, say, resumedOpts)
        : outcomeHeadline(outcome, say, duration === undefined ? undefined : formatDuration(duration))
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
      const span = from !== undefined && to !== undefined ? Math.max(0, to - from) : undefined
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
            ? { since, text: say('Continuing for {0}') }
            : undefined
        : resumed && since !== undefined && (first || last)
          ? {
              since,
              text: first ? workingHeadline(calls, say, { ...resumedOpts, elapsed: '{0}' }) : say('Continuing for {0}'),
            }
          : undefined
      if (folded.length) first = false
      return [
        ...(part.head ? [part.head] : []),
        ...head,
        ...(folded.length
          ? [
              {
                kind: 'summary' as const,
                id: `summary-${part.head?.id ?? (p > 0 ? part.items[0]?.id : undefined) ?? user?.id ?? index}`,
                label,
                ...(running ? { running } : {}),
                items: folded,
              },
            ]
          : []),
        ...kept,
        ...answer,
        ...after,
      ]
    })
    return [...(user ? [user] : []), ...shown, ...wakeSteps, ...notes]
  }
  const segments = turns.map((turn, index) => {
    if (index === turns.length - 1) return fold(turn, index)
    // A turn with a turn after it is finished: its rows depend only on its own items and these, so an unchanged one
    // keeps the rows it folded to (and their objects) instead of folding again on every update of the last turn.
    const key: FoldKey = { index, say, awaited, nextStart: startOf(turns[index + 1]) }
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
    known.nextStart === key.nextStart &&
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
