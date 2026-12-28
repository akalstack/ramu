// The work of a long thread's earlier turns (its calls, their output and its thoughts) is nearly all of the thread, and
// sits folded under replies that say what came of it. A client that asks is given each run of it as one marker, which
// reads the run when it is opened. What people said and were told is always there.
import type { AgentEvent } from '../types'
import { groupMarkIndex, toolKind } from './agentTools'
import { fileToolLine } from './fileTools'
import { describeRamuTool, normalizeToolUse, ramuPairedCalls, ramuTool } from './ramuTools'
import { readMarkdown } from './readText'
import { thoughtWorkRow } from './thoughtLine'
import { compactTools, summarizeTools, type SummaryTool } from './toolSummary'
import { earlierStepsLabel } from '@ramu/shared/chat/turnNotes'
import { isViewImageTool, toolImageName, workRowIcon, type WorkRowIcon } from './workRow'

/** The newest rows, which stay whole: what is on screen, and what the thread's current state is read from. */
export const WHOLE_ROWS = 600

/**
 * The longest stretch of one turn that is kept whole for the turn's sake: a turn longer than this is folded where the
 * newest rows begin, since keeping all of it would undo what folding is for.
 */
export const MAX_WHOLE_TURN = 2_000

/**
 * The last row to fold, so no turn is folded in part: the newest `WHOLE_ROWS` of `head` rows stay whole, and so does the
 * rest of the turn they begin in. `turnStart` is the newest turn's first row at or before the first whole row.
 */
export function foldEdge(head: number, turnStart: number | undefined): number {
  const edge = head - WHOLE_ROWS
  if (edge <= 0) return 0
  const start = Math.min(turnStart ?? 1, edge + 1)
  return edge - (start - 1) > MAX_WHOLE_TURN ? edge : start - 1
}

export interface Row {
  seq: number
  event: AgentEvent
}

export type EarlierWork = Extract<AgentEvent, { kind: 'earlier-work' }>

/**
 * Bookkeeping neither app draws, such as the context size after each call. It stays, and never splits a run: the steps
 * on both sides of it read as one.
 */
const UNSEEN: ReadonlySet<AgentEvent['kind']> = new Set([
  'context',
  'usage',
  'title',
  'queue',
  'request-resolved',
  'question-state',
  'turn-pause',
])

/** Artifact rows are read from their calls' own input and results, by name even when the catalog made the call. */
const READ_BY_NAME = /artifact_|tool_invoke/

/**
 * `rows` with each run of finished work up to `edge` as one marker. A call goes only together with its result, and
 * stays when it failed or is still running (failures are never out of sight), when another row stands on it (`keep`, the calls that started helpers), or
 * when a helper made it, since that helper's own screen reads it.
 */
export function leaveOutWork<T extends Row>(rows: T[], edge: number, keep: ReadonlySet<string>): (T | Row)[] {
  const { cardCalls } = ramuPairedCalls(rows.map(({ event }) => event))
  const calls = new Map<string, { used?: boolean; done?: boolean; kept?: boolean }>()
  for (const { seq, event } of rows) {
    if (seq > edge || event.agentId || (event.kind !== 'tool-use' && event.kind !== 'tool-result')) continue
    const call = calls.get(event.toolUseId) ?? {}
    calls.set(event.toolUseId, call)
    if (event.kind === 'tool-use') {
      call.used = true
      if (READ_BY_NAME.test(event.name) || event.status === 'failed') call.kept = true
    } else {
      call.done = !event.running
      if (event.isError || event.status === 'failed') call.kept = true
    }
  }
  const leaves = ({ seq, event }: Row) => {
    if (seq > edge || event.agentId) return false
    if (event.kind === 'thinking') return true
    if (event.kind !== 'tool-use' && event.kind !== 'tool-result') return false
    const call = calls.get(event.toolUseId)
    return !!call?.used && !!call.done && !call.kept && !keep.has(event.toolUseId)
  }
  const shown: (T | Row)[] = []
  for (let start = 0; start < rows.length; start++) {
    if (!leaves(rows[start]!)) {
      shown.push(rows[start]!)
      continue
    }
    let end = start
    for (let next = start + 1; next < rows.length; next++)
      if (leaves(rows[next]!)) end = next
      else if (!UNSEEN.has(rows[next]!.event.kind)) break
    const between = rows.slice(start, end + 1)
    const run = between.filter(leaves)
    const steps = run.filter(({ event }) => event.kind === 'tool-use' && !cardCalls.has(event.toolUseId)).length
    // A run of output alone, or of calls shown elsewhere, has no row of its own to stand for.
    if (steps || run.some(({ event }) => event.kind === 'thinking' && event.text.trim())) {
      const at = run.find(({ event }) => event.at !== undefined)?.event.at
      const endedAt = run.findLast(({ event }) => event.at !== undefined)?.event.at
      shown.push({
        // Between two rows, so neither row can take its place when one is read or changes.
        seq: run[0]!.seq - 0.5,
        event: {
          kind: 'earlier-work',
          from: run[0]!.seq,
          to: run.at(-1)!.seq,
          steps,
          ...(at === undefined ? {} : { at }),
          ...(endedAt === undefined ? {} : { endedAt }),
          ...workLook(
            run.map(({ event }) => event),
            cardCalls,
          ),
        },
      })
    }
    shown.push(...between.filter((row) => !leaves(row)))
    start = end
  }
  return shown
}

/** The first words of a thought a closed row can show; the rest is read when it is opened. */
const THOUGHT_START = 400

/**
 * What a run's marker shows closed, as the folded group of the same calls shows it: the summary line and the mark of
 * its calls, or the start of its first thought when it has none. The calls Ramu draws on their own are not among them.
 */
function workLook(run: AgentEvent[], cardCalls: ReadonlySet<string>): Pick<EarlierWork, 'tools' | 'mark' | 'thought'> {
  const results = new Map(
    run.flatMap((event) => (event.kind === 'tool-result' ? [[event.toolUseId, event] as const] : [])),
  )
  const calls = run
    .filter(
      (event): event is Extract<AgentEvent, { kind: 'tool-use' }> =>
        event.kind === 'tool-use' && !cardCalls.has(event.toolUseId),
    )
    .map(normalizeToolUse)
  if (!calls.length) {
    const thought = run.find((event) => event.kind === 'thinking' && event.text.trim())
    return thought?.kind === 'thinking' ? { thought: thought.text.trim().slice(0, THOUGHT_START) } : {}
  }
  const tools = calls.map((call): SummaryTool => {
    const result = results.get(call.toolUseId)
    const own = ramuTool(call)
    const row = own ? describeRamuTool(own, result) : null
    const file = own ? null : fileToolLine(call, result)
    return {
      name: call.name,
      running: false,
      subject: file?.name ?? call.summary,
      kind: toolKind(call),
      ...(own && row ? { ramu: { key: own.name, done: row.done, running: row.running, subject: row.subject } } : {}),
      ...(isViewImageTool(call.name) ? { image: { name: toolImageName(call) } } : {}),
      ...(file?.verb === 'Wrote' ? { write: true } : {}),
      ...(call.input ? { input: call.input } : {}),
      ...(call.title ? { title: call.title } : {}),
    }
  })
  const marked = calls[groupMarkIndex(calls.map((call) => toolKind(call)))]!
  const mark = workRowIcon({
    name: marked.name,
    kind: toolKind(marked),
    ramu: !!ramuTool(marked),
    image: !!results.get(marked.toolUseId)?.content?.some((item) => item.type === 'image'),
  })
  return { tools: compactTools(tools), mark }
}

type Say = (text: string, values?: Record<string, string | number>) => string

/**
 * A marker's closed row, as both apps draw it: the mark and words of the folded group its calls make ("Ran pnpm test,
 * Read 3 files"), or of its first thought ("Thought · …"). A path under `cwd` is named from there, as a group's are.
 */
export function earlierWorkRow(
  { steps, tools, mark, thought }: EarlierWork,
  say: Say,
  cwd = '',
): { icon: WorkRowIcon; title: string; thought: boolean } {
  if (tools?.length)
    return {
      icon: mark ?? 'other',
      title: summarizeTools(
        cwd
          ? tools.map((tool) => (tool.subject ? { ...tool, subject: tool.subject.split(`${cwd}/`).join('') } : tool))
          : tools,
        say,
      ),
      thought: false,
    }
  if (!steps) {
    const row = thoughtWorkRow(thought ?? '', false, say)
    return { icon: row.icon, title: row.title, thought: true }
  }
  // A host from before markers carried their summary.
  return {
    icon: mark ?? 'other',
    title: earlierStepsLabel(steps, say),
    thought: false,
  }
}

/** The most rows one read of earlier work asks for. */
export const MAX_WORK_ROWS = 2_000

/** The reads that bring back every run left out of `events`, for a search that must see them all. */
export function workSpans(events: Iterable<AgentEvent>): { from: number; to: number }[] {
  const spans: { from: number; to: number }[] = []
  for (const event of events) {
    if (event.kind !== 'earlier-work') continue
    const last = spans.at(-1)
    if (last && event.to - last.from < MAX_WORK_ROWS) last.to = event.to
    else spans.push({ from: event.from, to: event.to })
  }
  return spans
}

/**
 * Puts rows `from` to `to`, as read, where their markers stood. A row already held stays, since it may have changed
 * since that read.
 */
export function openWork<T>(
  held: Map<number, T>,
  { from, to }: { from: number; to: number },
  read: readonly Row[],
  eventOf: (item: T) => AgentEvent,
  itemOf: (row: Row) => T,
): void {
  for (const [seq, item] of [...held]) {
    const event = eventOf(item)
    if (event.kind === 'earlier-work' && event.from >= from && event.to <= to) held.delete(seq)
  }
  for (const row of read) if (!held.has(row.seq)) held.set(row.seq, itemOf(row))
}

/** Names a marker by the rows it stands for: one that grew is read again. */
export const workKey = ({ from, to }: Pick<EarlierWork, 'from' | 'to'>) => `${from}-${to}`

/** The rows each marker read so far stands for, by `workKey`. */
export type ReadWork = ReadonlyMap<string, readonly Row[]>

/**
 * Reads what `markers` stand for, a bounded part at a time, and hands each part to `take` for as long as it returns
 * true. What is read stays beside the conversation: only `openWork` puts work back into it.
 */
export async function readWork(
  markers: readonly EarlierWork[],
  read: (from: number, to: number) => Promise<readonly Row[]>,
  take: (part: ReadWork) => boolean,
): Promise<void> {
  for (const { from, to } of workSpans(markers)) {
    const rows = await read(from, to)
    const part = new Map<string, Row[]>()
    for (const marker of markers)
      if (marker.from >= from && marker.to <= to) part.set(workKey(marker), workOf(marker, rows))
    if (!take(part)) return
  }
}

/** One marker's rows among those of a read, with its calls' results, which can follow later. */
function workOf({ from, to }: EarlierWork, rows: readonly Row[]): Row[] {
  const calls = new Set<string>()
  for (const { seq, event } of rows)
    if (event.kind === 'tool-use' && seq >= from && seq <= to) calls.add(event.toolUseId)
  return rows.filter(
    ({ seq, event }) => (seq >= from && seq <= to) || (event.kind === 'tool-result' && calls.has(event.toolUseId)),
  )
}

/** Whether work read from the host holds quoted words: their first line, in what a step was given, printed or thought. */
export function workHolds(rows: readonly Row[], quote: string): boolean {
  const line = quote
    .split('\n')
    .find((each) => each.trim())
    ?.trim()
    .toLowerCase()
  if (!line) return false
  const holds = (value: unknown): boolean => {
    if (typeof value === 'string') return value.toLowerCase().includes(line)
    return !!value && typeof value === 'object' && Object.values(value).some(holds)
  }
  return rows.some(({ event }) =>
    holds(event.kind === 'thinking' ? [event.text, readMarkdown(event.text).text] : event),
  )
}
