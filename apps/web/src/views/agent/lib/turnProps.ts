import type { ChatBlock as Block } from '@ramu/shared/chat/chatFolding'
import type { AgentEvent, ChatGoal } from '@ramu/shared/types'
import type { TranscriptContext, Turn } from '../types'
import { blockIndex, movedOn, newestSettings } from './blocks'
import { isLiveText } from './liveText'
import { sameValue } from '../../../lib/shareValues'

/** What a transcript turn is drawn from. */
export interface TurnProps {
  turn: Turn
  isLast: boolean
  statusFollows?: boolean
  dateSeparator: number | undefined
  dateNow: number
  reviews: readonly unknown[] | undefined
  completedGoals: ChatGoal[] | undefined
  /** Steers waiting for the agent, drawn at the end of the newest turn. */
  steers?: readonly unknown[] | undefined
  ctx: TranscriptContext
}

const sameItems = <T>(a: readonly T[] | undefined, b: readonly T[] | undefined) =>
  a === b || (!!a && !!b && a.length === b.length && a.every((item, index) => item === b[index]))

const ownBlocks = (turn: Turn): Block[] => (turn.user ? [turn.user, ...turn.items] : turn.items)
const eventsOf = (block: Block): AgentEvent[] => (block.kind === 'tools' ? block.tools : [block.event])
const callsOf = (turn: Turn) => turn.items.flatMap((block) => (block.kind === 'tools' ? block.tools : []))

/** Whether a tools row stands for a group in this turn, which then reads as the live one. */
const holds = (turn: Turn, group: Block | undefined) =>
  group?.kind === 'tools' &&
  turn.items.some(
    (block) => block === group || (block.kind === 'tools' && group.tools.some((tool) => block.tools.includes(tool))),
  )

/**
 * The transcript's lookups cover the whole thread and are new objects whenever anything in it changes. A turn reads
 * only its own entries, so for these it is drawn again only when one of its entries differs.
 */
const OWN_ENTRIES: Partial<{
  [K in keyof TranscriptContext]: (turn: Turn, a: TranscriptContext[K], b: TranscriptContext[K]) => boolean
}> = {
  blocks: (turn, a, b) =>
    ownBlocks(turn).every((block) => {
      const at = blockIndex(block, a)
      return (
        at === blockIndex(block, b) &&
        movedOn(at, a) === movedOn(at, b) &&
        newestSettings(at, a) === newestSettings(at, b)
      )
    }),
  results: (turn, a, b) => callsOf(turn).every((tool) => a.get(tool.toolUseId) === b.get(tool.toolUseId)),
  toolApprovals: (turn, a, b) => callsOf(turn).every((tool) => a?.get(tool.toolUseId) === b?.get(tool.toolUseId)),
  eventSequences: (turn, a, b) =>
    ownBlocks(turn).every((block) => eventsOf(block).every((event) => a.get(event) === b.get(event))),
  liveText: (turn, a, b) =>
    ownBlocks(turn).every(
      (block) => block.kind === 'tools' || isLiveText(block.event, a) === isLiveText(block.event, b),
    ),
  statusGroup: (turn, a, b) => !holds(turn, a) && !holds(turn, b),
  latestAssistant: (turn, a, b) => !ownBlocks(turn).some((block) => block === a || block === b),
  reports: (turn, a, b) =>
    ownBlocks(turn).every(
      (block) =>
        sameValue([...(a.rows.get(block) ?? [])], [...(b.rows.get(block) ?? [])]) &&
        sameValue(a.left.get(block), b.left.get(block)) &&
        sameValue([...(a.later.get(block) ?? [])], [...(b.later.get(block) ?? [])]) &&
        sameValue([...(a.older.get(block) ?? [])], [...(b.older.get(block) ?? [])]) &&
        a.asked.has(block) === b.asked.has(block),
    ),
  waitingOn: (_turn, a, b) =>
    a === b ||
    (!!a &&
      !!b &&
      a.length === b.length &&
      a.every((entry, index) => entry.name === b[index]!.name && entry.isCommand === b[index]!.isCommand)),
}

/**
 * Whether a memoized turn would draw the same for `b` as it did for `a`, so a reply streaming into the newest turn
 * leaves every other turn alone.
 */
export function sameTurnProps(a: TurnProps, b: TurnProps): boolean {
  if (
    a.turn !== b.turn ||
    a.isLast !== b.isLast ||
    a.statusFollows !== b.statusFollows ||
    a.dateSeparator !== b.dateSeparator ||
    a.dateNow !== b.dateNow ||
    !sameItems(a.reviews, b.reviews) ||
    !sameItems(a.completedGoals, b.completedGoals) ||
    a.steers !== b.steers
  )
    return false
  if (a.ctx === b.ctx) return true
  const keys = new Set([...Object.keys(a.ctx), ...Object.keys(b.ctx)] as (keyof TranscriptContext)[])
  for (const key of keys) {
    const before = a.ctx[key]
    const after = b.ctx[key]
    if (Object.is(before, after)) continue
    const own = OWN_ENTRIES[key] as ((turn: Turn, a: unknown, b: unknown) => boolean) | undefined
    if (!own?.(b.turn, before, after)) return false
  }
  return true
}
