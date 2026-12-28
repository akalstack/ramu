import { automaticCompactionOrigin } from '@ramu/shared/chat/compaction'
import { ramuPairedCalls } from '@ramu/shared/chat/ramuTools'
import { retriedFailures } from '@ramu/shared/chat/toolRetries'
import { requestOutcomes } from '@ramu/shared/chat/questions'
import { matchResolvedApprovals, type MatchedApproval } from '@ramu/shared/chat/resolvedApprovals'
import type { AgentEvent } from '@ramu/shared/types'
import { type ChatBlock as Block } from '@ramu/shared/chat/chatFolding'
import { goalChanges } from '@ramu/shared/chat/goalHistory'
import { foregroundCommands } from '@ramu/shared/chat/helperPresentation'
import { foldSettingsChanges } from '@ramu/shared/chat/settingsChanges'
import { foldRepeats } from '@ramu/shared/chat/repeats'
import { latestSurfaces } from '@ramu/shared/chat/inlineUi'
import { failureEchoes, fruitlessRetries } from '@ramu/shared/chat/turnResult'
import { foldThreadQuestions } from '@ramu/shared/chat/threadQuestions'
import { dividerEvent, withoutOpeningChanges } from '@ramu/shared/chat/threadDivider'
import type { AgentTask } from '@ramu/shared/types'

const SILENT = new Set<AgentEvent['kind']>(['provider-wait', 'init', 'usage', 'title', 'context', 'turn-pause'])

/** Visible tool-use ids in `events` (excluding calls represented by their own rendered card, such as started threads or sub-agents). */
function visibleToolsOf(events: AgentEvent[]): {
  failed: Set<string>
  agentCalls: Set<string>
  cardCalls: Set<string>
  pairedGoals: Set<AgentEvent>
  retried: Set<string>
  visible: Set<string>
} {
  const failed = new Set(
    events.flatMap((event) => (event.kind === 'tool-result' && event.isError ? [event.toolUseId] : [])),
  )
  // The call that started a sub-agent is the card it produced.
  const agentCalls = new Set(
    events.flatMap((event) =>
      event.kind === 'agent' && event.taskType !== 'local_bash' && event.toolUseId ? [event.toolUseId] : [],
    ),
  )
  const { cardCalls, pairedGoals } = ramuPairedCalls(events)
  const retried = retriedFailures(events)
  const visible = new Set<string>()
  for (const event of events) {
    if (event.agentId && event.kind !== 'agent') continue
    if (event.kind !== 'tool-use') continue
    if (retried.has(event.toolUseId)) continue
    if ((cardCalls.has(event.toolUseId) || agentCalls.has(event.toolUseId)) && !failed.has(event.toolUseId)) continue
    visible.add(event.toolUseId)
  }
  return { failed, agentCalls, cardCalls, pairedGoals, retried, visible }
}

/** Resolved approvals matched to visible tool calls in `events`, keyed by `toolUseId`. */
export function matchedApprovalsOf(events: AgentEvent[]): Map<string, MatchedApproval> {
  return matchResolvedApprovals(events, visibleToolsOf(events).visible).byToolUseId
}

/** Consecutive tool calls collapse into one line, like "Ran 2 commands". */
export function toBlocks(events: AgentEvent[]): Block[] {
  const blocks: Block[] = []
  const agentUpdates = new Map(
    events.flatMap((event) =>
      event.kind === 'agent' && event.taskType !== 'local_bash' ? [[event.agentId, event] as const] : [],
    ),
  )
  const foreground = foregroundCommands(events)
  const seenAgents = new Set<string>()
  const goalNotes = goalChanges(events)
  const cards = latestSurfaces(events)
  const outcomes = requestOutcomes(events)
  const echoes = failureEchoes(events)
  const retries = fruitlessRetries(events)
  const threadQuestions = foldThreadQuestions(events)
  const { failed, agentCalls, cardCalls, pairedGoals, retried, visible } = visibleToolsOf(events)
  const { folded: foldedApprovals } = matchResolvedApprovals(events, visible)
  for (const event of events) {
    // A sub-agent's own output lives in its panel; its card stands for it here.
    if (event.agentId && event.kind !== 'agent') continue
    if (event.kind === 'compaction' && event.state === 'started') continue
    // Ramu's own `/compact`: the divider it leads to says the compaction was automatic.
    if (event.kind === 'user' && automaticCompactionOrigin(event.from)) continue
    if (event.kind === 'command-wait') continue
    // The error card that follows says it.
    if (echoes.has(event)) continue
    // Try again that failed the same way counts on the failure above.
    if (retries.has(event)) continue
    if (event.kind === 'background-command-end' && foreground.has(event.commandId)) continue
    // A card shows once, at its newest version, so an agent's update moves it to where the conversation is.
    if (event.kind === 'inline-ui' && (event.surface.deleted || cards.get(event.surface.surfaceId) !== event.surface))
      continue
    // Keep one activity row at each agent's starting position,
    // updated with its latest state instead of repeating every progress event.
    if (event.kind === 'agent' && event.taskType !== 'local_bash') {
      if (!seenAgents.has(event.agentId)) {
        seenAgents.add(event.agentId)
        blocks.push({ kind: 'event', event: agentUpdates.get(event.agentId)! })
      }
      continue
    }
    // Background commands use their Bash row.
    if (event.kind === 'agent' && event.taskType === 'local_bash') continue
    // A failed call the agent repeated successfully is the repeat's row.
    if (event.kind === 'tool-use' && retried.has(event.toolUseId)) continue
    // Calls that produced a visible card in the transcript (started threads, inline UI, routines, questions, sub-agents)
    // use that card as their row; failed calls and calls without a card stay as compact tool rows.
    if (
      event.kind === 'tool-use' &&
      (cardCalls.has(event.toolUseId) || agentCalls.has(event.toolUseId)) &&
      !failed.has(event.toolUseId)
    )
      continue
    // A started thread's question is one card where it was first shown, in its newest state.
    if (event.kind === 'thread-question') {
      const card = threadQuestions.get(event)
      if (card) blocks.push({ kind: 'event', event: card })
      continue
    }
    // A goal leaves a line at turning points not already shown by an agent goal tool call; the rest lives in the tray.
    if (event.kind === 'goal' && goalNotes.has(event) && !pairedGoals.has(event)) {
      blocks.push({ kind: 'event', event })
      continue
    }
    // Bookkeeping with no row of its own. Each would still be an empty block, and the gap between blocks would add up:
    // every "Try anyway" records a provider-wait.
    if (SILENT.has(event.kind)) continue
    if (
      event.kind === 'goal' ||
      event.kind === 'queue' ||
      event.kind === 'settings-waiting' ||
      event.kind === 'tool-result' ||
      event.kind === 'state' ||
      event.kind === 'request-resolved' ||
      event.kind === 'question-state'
    )
      continue
    // A request allowed on its own (a saved rule, full access) left nothing to decide; the executed tool stands for it.
    // A resolved approval that belongs to a tool call folds onto that tool row so consecutive tool work stays one group.
    if (
      event.kind === 'permission-request' &&
      (outcomes.get(event.requestId) === 'allowed-auto' || foldedApprovals.has(event))
    )
      continue
    const last = blocks.at(-1)
    if (event.kind === 'tool-use') {
      if (last?.kind === 'tools') last.tools.push(event)
      else blocks.push({ kind: 'tools', tools: [event] })
    } else blocks.push({ kind: 'event', event })
  }
  // Back-to-back settings changes read as one, and one that ends where it began (a switch back) leaves no line.
  const settled = foldSettingsChanges(
    blocks,
    (block) =>
      block.kind === 'event' && block.event.kind === 'settings' && !block.event.movedTo
        ? { settings: block.event.settings, previous: block.event.previous }
        : null,
    (first, last) =>
      first.kind === 'event' &&
      first.event.kind === 'settings' &&
      last.kind === 'event' &&
      last.event.kind === 'settings'
        ? { ...last, event: { ...last.event, previous: first.event.previous } }
        : last,
  )
  return foldRepeats(
    // The settings a conversation starts on are not something that happened to it.
    withoutOpeningChanges(settled, (block) => {
      const event = block.kind === 'event' ? dividerEvent(block.event) : null
      return event && [event]
    }),
    repeatKey,
    (block, repeats) => ({ ...block, repeats }) as Block,
    undefined,
    (block) => block.kind === 'event' && block.event.kind === 'result' && !!block.event.ownRetry,
  )
}

/** What makes two notices the same, so a run of them reads once; null for anything that always gets its own row. */
function repeatKey(block: Block): string | null {
  if (block.kind !== 'event') return null
  const e = block.event
  if (e.kind === 'error') return `error:${e.message}`
  if (e.kind === 'result' && e.isError) return 'result:failed'
  if (e.kind === 'recovery') return `recovery:${JSON.stringify(e.setupOmissions ?? null)}`
  if (e.kind === 'compaction' && e.state === 'failed') return `compaction:${e.error ?? ''}`
  if (e.kind === 'background-terminal-stop') return `stop:${e.command}`
  return null
}

/** Each list's positions, found once: every block drawn asks for its own, and a long thread has thousands. */
const positions = new WeakMap<Block[], { of: Map<object, number>; lastSaid: number; lastSettings: number }>()

function positionsIn(blocks: Block[]) {
  const known = positions.get(blocks)
  if (known) return known
  const of = new Map<object, number>()
  let lastSaid = -1
  let lastSettings = -1
  blocks.forEach((block, index) => {
    for (const entry of block.kind === 'tools' ? block.tools : [block]) if (!of.has(entry)) of.set(entry, index)
    if (block.kind === 'tools' || block.event.kind === 'user' || block.event.kind === 'text') lastSaid = index
    else if (block.event.kind === 'settings' && !block.event.movedTo) lastSettings = index
  })
  const found = { of, lastSaid, lastSettings }
  positions.set(blocks, found)
  return found
}

/** The position of a block in the full list; a tool group is found by its first call. */
export const blockIndex = (block: Block, blocks: Block[]) =>
  positionsIn(blocks).of.get(block.kind === 'tools' ? block.tools[0]! : block) ?? -1

/** Whether a message, reply or tool call comes after this position. */
export const movedOn = (index: number, blocks: Block[]) => positionsIn(blocks).lastSaid > index

/** Whether the settings change at this position is the newest one, which the chat still runs on. */
export const newestSettings = (index: number, blocks: Block[]) => positionsIn(blocks).lastSettings === index

/** When a block happened, if the provider said. */
export const blockAt = (block: Block): number | undefined =>
  block.kind === 'event' ? block.event.at : block.tools[0]?.at

/** Shows paths inside the agent's directory relative to it; the header carries the full path. */
export function relativize(e: AgentEvent, cwd: string): AgentEvent {
  if (!cwd) return e
  const strip = (s: string) => s.split(`${cwd}/`).join('')
  if (e.kind === 'permission-request') return { ...e, detail: strip(e.detail) }
  return e
}

/** The sub-agent task of a block known to be an agent card. */
export const agentOf = (block: Block): AgentTask => (block as { event: AgentTask }).event
const isAgentCard = (block: Block) => block.kind === 'event' && block.event.kind === 'agent'

/** Runs of two or more sub-agent cards, as arrays; everything else passes through. */
export function groupAgentRuns(blocks: Block[]): (Block | Block[])[] {
  const out: (Block | Block[])[] = []
  let run: Block[] = []
  const flush = () => {
    if (run.length > 1) out.push(run)
    else out.push(...run)
    run = []
  }
  for (const block of blocks) {
    if (isAgentCard(block)) run.push(block)
    else {
      flush()
      out.push(block)
    }
  }
  flush()
  return out
}
