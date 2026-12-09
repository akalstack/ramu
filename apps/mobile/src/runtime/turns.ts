import type { TranslationValues } from '@ramu/shared/i18n'
import type { AgentTask } from '@ramu/shared/types'
import { holdsTurn, turnWorkEnd } from '@ramu/shared/chat/helperPresentation'
import { approvalOutcome } from '@ramu/shared/chat/resolvedApprovals'
import { turnShown } from '@ramu/shared/chat/turnResult'

/** A message Ramu or another thread sent by itself (a report, a check result), not one the person wrote. */
const automatic = (item: TranscriptItem) =>
  item.kind === 'report' ||
  (item.kind === 'user' && !item.steered && !!item.from && item.from.kind !== 'channel-message')

/** Translates English catalog copy; the caller passes the app's translator. */
type Say = (text: string, values?: TranslationValues) => string
// Node tests import this file directly, which cannot load the shared translator, so English is filled here.
const english: Say = (text: string, values: TranslationValues = {}) =>
  text.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : placeholder,
  )
import type { TranscriptItem } from './types'

/** "35s", "12m 48s", "1h 5m": the desktop's duration format. */
export function formatDuration(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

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
  const index = items.findIndex((item) => item.id === id)
  if (index < 0) return false
  const later = items.slice(index + 1)
  if (!later.some((item) => item.kind === 'user' && item.from?.kind === 'thread-report')) return false
  const next = later.findIndex((item) => item.kind === 'user')
  return (next < 0 ? later : later.slice(0, next)).some((item) => item.kind === 'text')
}

/**
 * Whether the rows drawn show the thread's running turn. A message sent from here that the host has not echoed yet
 * makes the thread busy before its turn has rows: until then the turn above it is over, so its answer is not streaming
 * and keeps its time and Copy, instead of dropping them for a moment and moving the chat.
 */
export function rowsShowRun(items: TranscriptItem[], running: boolean, nextSent: boolean): boolean {
  if (!running || !nextSent) return running
  const lastUser = items.findLastIndex((item) => item.kind === 'user')
  return !items.slice(lastUser + 1).some((item) => item.kind === 'end')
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
  (item.kind === 'plan' && item.entries.every((entry) => entry.status === 'completed')) ||
  (item.kind === 'permission' && item.decision === 'allow') ||
  (item.kind === 'elicitation' && item.outcome !== undefined) ||
  (item.kind === 'secret' && !!item.outcome?.startsWith('saved'))

/** The agent's calls, here, starting sub-agents (whose card stands for the call) or left on the host until opened. */
const madeCalls = (item: TranscriptItem) =>
  item.kind === 'tool' || item.kind === 'agents' || (item.kind === 'earlier-work' && item.steps > 0)

/** An update sent with the message before it: another thread's or Ramu's row, or a helper's report. */
const joinedTo = (item: TranscriptItem) => (item.kind === 'user' || item.kind === 'report') && !!item.joined

/**
 * Mirrors the desktop's per-turn layout. The running turn shows its steps as they come. Once a turn is done its routine
 * steps fold into one "Worked for …" row; the answer, failed or open steps, and unanswered prompts stay visible. That
 * row keeps counting as "Working for …" while the thread is still at work under it. Work the agent picks up by itself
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
  awaited: readonly AgentTask[] = [],
  /** A message is on its way: the thread turning busy for it must not read as the finished turn above resuming. */
  nextSent = false,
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
    // A message steered into a running turn continues it: one start, one timer, one "Worked for".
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
  return groupTools(
    turns.flatMap((turn, index) => {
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
      // A thread opens on its latest events first. It starts with a message, so a first turn without one of its own, or
      // headed by a message steered into it, began in events still to come: how long it took is not known yet.
      const cut = index === 0 && (!user || (user.kind === 'user' && !!user.steered))
      const startedAt = cut
        ? undefined
        : (user?.at ?? body.find((item) => item.kind !== 'note' && item.at !== undefined)?.at)
      // A running turn shows its steps as they come; the status line above the composer says it is working.
      // It counts at its top, on the row its "Worked for" summary will take, so nothing moves when the steps fold.
      if (!finished) {
        const counting =
          live && !waiting && startedAt !== undefined
            ? [
                {
                  kind: 'summary' as const,
                  id: `summary-${user?.id ?? index}`,
                  label: say('Working'),
                  running: { since: startedAt, text: 'Working for {0}' as const },
                  items: [],
                },
              ]
            : []
        return [...(user ? [user] : []), ...counting, ...body, ...notes]
      }
      const clean = !!result && !result.interrupted
      // A clean result's turn lasted until the sub-agents it started and the commands it waited on were done, since the
      // person watched them under it.
      const endedAt = clean
        ? turnWorkEnd(result.at, [...helpersOf(turn), ...awaited], startOf(turns[index + 1]))
        : ((result ?? ends[0])?.at ?? body.findLast((item) => item.kind !== 'note' && item.at !== undefined)?.at)
      // The result is in, yet the thread is still at work under this turn: its clock keeps running until the thread stops.
      const resumed = isLast && clean && !waiting && !nextSent && (live || helpersWorking)
      // A message steered into a running turn starts the next turn before the result; with no stop, failure or idle
      // in between, the agent carried on rather than stopped.
      const done = result ? !result.interrupted : !isLast && !ends.length
      const duration = startedAt !== undefined && endedAt !== undefined ? Math.max(0, endedAt - startedAt) : undefined
      const total = done
        ? duration !== undefined
          ? say('Worked for {0}', { 0: formatDuration(duration) })
          : say('Worked')
        : duration !== undefined
          ? say('Stopped after {0}', { 0: formatDuration(duration) })
          : say('Stopped')
      // Each steered message starts a part. The part with the agent's last reply ends in the answer; earlier ones fold
      // whole, since what the agent said there was overtaken by the steer. The first fold carries the turn's whole time, later ones how long
      // the work went on after their steer.
      // Carrying on again before the person steers (several commands ending one after another) stays in the first
      // "Continued for" part, as on the desktop, so what the agent said while it waited folds into it.
      const parts: { steer?: TranscriptItem; resumedAt?: number; items: TranscriptItem[] }[] = [{ items: [] }]
      let carryingOn = false
      for (const item of body)
        if (item.kind === 'user' && item.steered) {
          carryingOn = false
          parts.push({ steer: item, items: [] })
        } else if (resumes.has(item) && carryingOn) parts.at(-1)!.items.push(item)
        else if (resumes.has(item)) {
          carryingOn = true
          if (automatic(item)) parts.push({ steer: item, items: [] })
          else parts.push({ ...('at' in item && item.at !== undefined ? { resumedAt: item.at } : {}), items: [item] })
        } else parts.at(-1)!.items.push(item)
      // Updates sent with the message that heads each part stay right under it, above the work that folds.
      const leads = parts.map((part) => {
        let lead = 0
        while (lead < part.items.length && joinedTo(part.items[lead]!)) lead++
        return lead
      })
      // The answer is the agent's last reply, kept below the fold with what arrived after it for the person.
      const results = turnShown(
        parts.map((part, p) => part.items.slice(leads[p])),
        { reply: (item) => item.kind === 'text', folds: settled },
      )
      let first = true
      const shown = parts.flatMap((part, p) => {
        const last = p === parts.length - 1
        const head = part.items.slice(0, leads[p])
        const { work, answer, after } = results[p]!
        const folded = work.filter(settled)
        const kept = work.filter((item) => !settled(item))
        const from = part.steer && 'at' in part.steer ? part.steer.at : (part.resumedAt ?? startedAt)
        const to = last ? endedAt : part.items.findLast((item) => item.kind !== 'note' && item.at !== undefined)?.at
        const span = from !== undefined && to !== undefined ? Math.max(0, to - from) : undefined
        const label = first
          ? total
          : span !== undefined
            ? say('Continued for {0}', { 0: formatDuration(span) })
            : say('Continued')
        const since = first ? startedAt : from
        const running =
          resumed && since !== undefined && (first || last)
            ? { since, text: first ? ('Working for {0}' as const) : ('Continuing for {0}' as const) }
            : undefined
        if (folded.length) first = false
        return [
          ...(part.steer ? [part.steer] : []),
          ...head,
          ...(folded.length
            ? [
                {
                  kind: 'summary' as const,
                  id: `summary-${part.steer?.id ?? (p > 0 ? part.items[0]?.id : undefined) ?? user?.id ?? index}`,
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
      return [...(user ? [user] : []), ...shown, ...notes]
    }),
  )
}

type Step = Extract<TranscriptItem, { kind: 'tool' | 'thinking' | 'note' }>

/**
 * Consecutive tools share one disclosure with the reasoning and finished background commands around them, in arrival
 * order. Unlike the desktop, the
 * phone keeps a thought that is still streaming inside its group too, whose headline says Thinking meanwhile, so the
 * small screen holds one compact row of work rather than reasoning spread between tools. A lone tool keeps its own
 * row, and a step with no tool beside it stands alone.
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
  for (const item of items) {
    if (item.kind === 'tool' || item.kind === 'thinking' || commandFinished(item)) {
      run.push(item)
      continue
    }
    flush()
    grouped.push(item.kind === 'summary' ? { ...item, items: groupTools(item.items) } : item)
  }
  flush()
  return grouped
}
