import { transcriptRowShown, type ToolCallDisplay, type TranscriptRowRole } from '@ramu/shared/chat/toolCallDisplay'
import { hiddenTurnSteps } from '@ramu/shared/chat/hiddenTurnFold'
import { hiddenLine } from './openFolds'
import { groupTools, opensPart, splitTurns, STEPS } from './turns'
import type { TranscriptItem } from './types'

/** The device setting (kept in drafts) that hides the agent's tool calls in every thread on this phone. Older apps know only this key. */
export const TOOL_CALLS_KEY = 'tool-calls'

/** The device setting that shows them in chats; without it chats hide them. Older apps never read it. */
export const CHAT_TOOL_CALLS_KEY = 'tool-calls-chats'

function itemRole(item: TranscriptItem): TranscriptRowRole {
  switch (item.kind) {
    case 'user':
    case 'text':
    case 'report':
    case 'image':
      return 'message'
    case 'question':
    case 'permission':
    case 'elicitation':
    case 'secret':
    case 'thread-question':
      return 'request'
    case 'error':
      return 'failure'
    case 'changes':
    case 'turn-diff':
      return 'changes'
    case 'summary':
      return item.running ? 'working' : 'summary'
    case 'thinking':
      return 'thinking'
    case 'earlier-work':
    case 'tool':
    case 'tools':
      return 'tool'
    case 'note':
      return item.command ? 'tool' : 'other'
    default:
      return 'other'
  }
}

/** A turn keeps the rows it was drawn as while its own do not change, so a long project is not sorted again on each update. */
const drawnTurns = new WeakMap<TranscriptItem, { turn: TranscriptItem[]; open: boolean; rows: TranscriptItem[] }>()

type Summary = Extract<TranscriptItem, { kind: 'summary' }>

/** The rows of a turn with each summary opened out, in order. */
const leaves = (item: TranscriptItem): TranscriptItem[] =>
  item.kind === 'summary' ? item.items.flatMap(leaves) : [item]

/** What of a row stays in view with tool calls hidden, sub-agents that failed among them, and what goes. */
function split(item: TranscriptItem): { shown?: TranscriptItem; gone?: TranscriptItem } {
  if (item.kind === 'note' && item.within) return { gone: item }
  if (item.kind !== 'agents') return transcriptRowShown(itemRole(item), 'hidden') ? { shown: item } : { gone: item }
  const failed = item.agents.filter((agent) => agent.status === 'failed')
  if (!failed.length) return { gone: item }
  if (failed.length === item.agents.length) return { shown: item }
  return {
    shown: { ...item, agents: failed },
    gone: { ...item, agents: item.agents.filter((agent) => agent.status !== 'failed') },
  }
}

const list = (row: TranscriptItem): TranscriptItem => (row.kind === 'tools' ? { ...row, listed: true } : row)
/** Steps as rows of an opened line. */
const listed = (rows: TranscriptItem[]) => groupTools(rows).map(list)

/**
 * The rows of each turn, as `splitTurns` splits the thread's items, and what started it. A row that stands for no item of
 * its own, such as what the turn changed, belongs to the turn it follows.
 */
function rowTurns(rows: readonly TranscriptItem[], source: readonly TranscriptItem[]) {
  const turnOf = new Map<string, string>()
  for (const turn of splitTurns(source).turns) for (const item of turn) turnOf.set(item.id, turn[0]!.id)
  const ofRow = (row: TranscriptItem): string | undefined => {
    if (row.kind === 'summary')
      return turnOf.get(row.id.replace(/^summary-/, '')) ?? row.items.map(ofRow).find((turn) => turn !== undefined)
    return turnOf.get(row.id) ?? (row.kind === 'tools' ? turnOf.get(row.entries[0]!.id) : undefined)
  }
  const turns: { id: string; rows: TranscriptItem[] }[] = []
  for (const row of rows) {
    const id = ofRow(row) ?? turns.at(-1)?.id ?? row.id
    if (turns.at(-1)?.id !== id) turns.push({ id, rows: [] })
    turns.at(-1)!.rows.push(row)
  }
  return turns
}

/**
 * The rows `display` draws, from the folded turns. With tool calls hidden the agent's work goes from the conversation:
 * tool calls, however they ended, and sub-agents but those that failed. The turn keeps the line at its top, once
 * ("Working for 12s", then "Worked for 22s"), which holds that work with the notes around it, in the order they came
 * (see `hiddenTurnSteps`), opened by a tap. What of the conversation a summary folded otherwise (a reply a steer
 * overtook, an answered question) follows where its line was. Opened, what the agent did after a message sent into the
 * turn stands under that message, so the end of the chat is where the turn is at.
 */
export function conversationRows(
  items: readonly TranscriptItem[],
  display: ToolCallDisplay,
  /** The thread's own items, which say the order the steps came in. */
  source: readonly TranscriptItem[],
  /** Whether the person has a turn's line open, by its id. */
  opened: (line: string) => boolean = () => false,
): TranscriptItem[] {
  if (display === 'shown') return [...items]
  let places: Map<string, number> | undefined
  const placeOf = (item: TranscriptItem) =>
    (places ??= new Map(source.map((row, index) => [row.id, index]))).get(item.id) ?? Infinity
  /** The steps in the order they came: a failed call stood apart from the rows folded around it. */
  const inOrder = (rows: TranscriptItem[]) =>
    listed(
      rows
        .flatMap((row): TranscriptItem[] => (row.kind === 'tools' ? row.entries : [row]))
        .sort((a, b) => placeOf(a) - placeOf(b) || 0),
    )
  /** The rows from a message sent into the turn on, their steps in order; what has no place of its own keeps the one it has. */
  const inPlace = (rows: TranscriptItem[]) => {
    let last = -1
    return listed(
      rows
        .flatMap((row): TranscriptItem[] => (row.kind === 'tools' ? row.entries : [row]))
        .map((row) => {
          const place = placeOf(row)
          if (place !== Infinity) last = Math.max(last, place)
          return { row, place: place === Infinity ? last : place }
        })
        .sort((a, b) => a.place - b.place)
        .map(({ row }) => row),
    )
  }
  return rowTurns(items, source).flatMap(({ id, rows: turn }) => {
    const summaries = turn.filter((item): item is Summary => item.kind === 'summary')
    const line = summaries.find((item) => !item.earlier)
    const lineId = hiddenLine(id)
    const open = !!line && opened(lineId)
    const drawn = drawnTurns.get(turn[0]!)
    if (drawn?.open === open && drawn.turn.length === turn.length && turn.every((row, at) => row === drawn.turn[at]))
      return drawn.rows
    const draw = (rows: TranscriptItem[]) => {
      const message = under.size ? rows.findIndex((row, at) => at > 0 && opensPart(row)) : -1
      const placed = message < 0 ? rows : [...rows.slice(0, message), ...inPlace(rows.slice(message))]
      drawnTurns.set(turn[0]!, { turn, open, rows: placed })
      return placed
    }
    const from = summaries.find((item) => item.live)?.live?.from
    const liveAt = from === undefined ? -1 : turn.findIndex((item) => item.id === from)
    const live = liveAt < 0 ? [] : turn.slice(liveAt).flatMap(leaves)
    const past = summaries.filter((item) => item.earlier)
    const older = new Set(past.flatMap(leaves))
    const steps = hiddenTurnSteps(
      // A message sent in between does not end a run of replies, as on the desktop.
      [...(liveAt < 0 ? turn : turn.slice(0, liveAt)).flatMap(leaves), ...live].filter((item) => !opensPart(item)),
      { ...STEPS, hidden: (item) => !!split(item).gone },
      { items: live.filter((item) => !opensPart(item)), older: (item) => older.has(item), open },
    )
    const all = turn.flatMap(leaves)
    const message = open ? all.findIndex((item, at) => at > 0 && opensPart(item)) : -1
    const under = new Set(message < 0 ? [] : all.slice(message).filter((item) => steps.has(item)))
    const held = line ? [...steps].filter((item) => !under.has(item)).map((item) => split(item).gone ?? item) : []
    // What the turn's own summary folded is in order already.
    const items = line && held.every((item) => line.items.includes(item)) ? held.map(list) : inOrder(held)
    const beside = (row: TranscriptItem) => {
      if (under.has(row)) return [row]
      const { shown } = split(row)
      return shown && (shown !== row || !steps.has(row)) ? [shown] : []
    }
    const rows = (part: readonly TranscriptItem[]) =>
      part.flatMap((item) => [
        ...(item === line && !(line.bare && !items.length && !under.size)
          ? [{ ...line, id: lineId, items, ...(under.size ? { under: true as const } : {}) }]
          : []),
        ...leaves(item).flatMap(beside),
      ])
    if (liveAt < 0) return draw(rows(turn))
    const after = rows(turn.slice(liveAt))
    // The first step may have been a call, which is in the line: the steps now begin with the first one still drawn.
    const begins = { ...(after[0] ? { from: after[0].id } : {}), ...(past[0]?.earlier ?? {}) }
    return draw([
      ...rows(turn.slice(0, liveAt)).map((row) =>
        row.kind === 'summary' && row.live ? { ...row, live: begins } : row,
      ),
      ...after,
    ])
  })
}
