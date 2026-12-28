import type { AgentEvent } from '../types'
import { approvalOutcome, type MatchedApproval } from '@ramu/shared/chat/resolvedApprovals'
import { turnShown } from './turnResult'
import { compactionsAtWork } from '@ramu/shared/chat/threadDivider'
import { routineWake } from './turnContinuations'
export type ToolUse = Extract<AgentEvent, { kind: 'tool-use' }>
export type ToolResult = Extract<AgentEvent, { kind: 'tool-result' }>
/** `repeats` counts an event shown once for a run of the same notice back to back (see `foldRepeats`). */
export type ChatBlock = { kind: 'event'; event: AgentEvent; repeats?: number } | { kind: 'tools'; tools: ToolUse[] }

/** Failures and unfinished calls must remain discoverable outside completed work. */
export function toolNeedsAttention(result: ToolResult | undefined) {
  return !result || result.isError || result.status === 'failed' || result.running === true
}

/** A background command that ended well is a routine step; one that failed stays in view. */
const commandFinished = (event: AgentEvent) => event.kind === 'background-command-end' && !event.failed

/** The agent's words to the person: the last run of them is the turn's answer. */
const reply = (block: ChatBlock) => block.kind === 'event' && ['text', 'content'].includes(block.event.kind)

/** The compactions the agent went on after, which are steps of its work; one that closes the turn is not. */
export const workCompactions = (items: readonly ChatBlock[]): Set<ChatBlock> =>
  compactionsAtWork(items, {
    compaction: (block) =>
      block.kind === 'event' && block.event.kind === 'compaction' && block.event.state === 'completed',
    work: (block) =>
      block.kind === 'tools' || ['text', 'content', 'thinking', 'earlier-work', 'agent'].includes(block.event.kind),
  })

/** Splits a turn's work into the routine steps that fold and what stays in view beside them. */
type SplitWork = (work: readonly ChatBlock[]) => { folded: ChatBlock[]; kept: ChatBlock[] }

/**
 * Each finished part of a turn (see `turnShown`): its routine work folds into the summary row, failures, open prompts and
 * cards stay beside it, and the answer stays visible with what arrived after it for the person.
 */
export function foldChatParts(
  parts: readonly (readonly ChatBlock[])[],
  outcomes: Map<string, string>,
  results: Map<string, ToolResult>,
  toolApprovals?: ReadonlyMap<string, MatchedApproval>,
) {
  const { foldable, split } = workFolding(parts, outcomes, results, toolApprovals)
  return turnShown(parts, { reply, folds: foldable }).map(({ work, answer, after }) => ({
    ...split(work),
    answer,
    after,
  }))
}

/** The older steps of a running turn, split as a finished turn's work is. */
export const foldSteps = (
  steps: readonly ChatBlock[],
  outcomes: Map<string, string>,
  results: Map<string, ToolResult>,
  toolApprovals?: ReadonlyMap<string, MatchedApproval>,
) => workFolding([steps], outcomes, results, toolApprovals).split(steps)

function workFolding(
  parts: readonly (readonly ChatBlock[])[],
  outcomes: Map<string, string>,
  results: Map<string, ToolResult>,
  toolApprovals?: ReadonlyMap<string, MatchedApproval>,
): { foldable: (block: ChatBlock) => boolean; split: SplitWork } {
  const helper = (block: ChatBlock) => (block.kind === 'event' && block.event.kind === 'agent' ? block.event : null)
  // Sub-agents side by side are shown as one group, so the group stays together until every one of them is done.
  const openGroup = new Set<ChatBlock>()
  for (const items of parts)
    for (let i = 0; i < items.length; i++) {
      if (!helper(items[i]!)) continue
      let end = i
      while (end + 1 < items.length && helper(items[end + 1]!)) end++
      const run = items.slice(i, end + 1)
      if (run.length > 1 && run.some((block) => helper(block)!.status !== 'completed'))
        run.forEach((block) => openGroup.add(block))
      i = end
    }
  const compactions = workCompactions(parts.flat())
  const routine = (tool: ToolUse) => {
    if (toolNeedsAttention(results.get(tool.toolUseId))) return false
    const approval = toolApprovals?.get(tool.toolUseId)
    return !approval || approvalOutcome(approval.outcome).state === 'allowed'
  }
  const foldable = (block: ChatBlock) => {
    if (block.kind === 'tools') return block.tools.every(routine)
    const event = block.event
    const outcome =
      'requestId' in event && typeof event.requestId === 'string' ? (outcomes.get(event.requestId) ?? '') : ''
    return (
      event.kind === 'text' ||
      event.kind === 'content' ||
      event.kind === 'thinking' ||
      event.kind === 'earlier-work' ||
      commandFinished(event) ||
      compactions.has(block) ||
      (event.kind === 'user' && !event.steered && routineWake(event.from)) ||
      (event.kind === 'plan' && event.entries.every((entry) => entry.status === 'completed')) ||
      (event.kind === 'agent' && event.status === 'completed' && !openGroup.has(block)) ||
      ((event.kind === 'permission-request' || event.kind === 'elicitation' || event.kind === 'secret-request') &&
        ['approved', 'accepted', 'answered', 'allow', 'allowed', 'saved'].some((val) => outcome.startsWith(val)))
    )
  }
  const split: SplitWork = (work) => {
    const folded: ChatBlock[] = [],
      kept: ChatBlock[] = []
    for (const block of work) {
      if (block.kind === 'tools') {
        const done = block.tools.filter(routine)
        const attention = block.tools.filter((tool) => !routine(tool))
        if (done.length) folded.push(done.length === block.tools.length ? block : { kind: 'tools', tools: done })
        if (attention.length)
          kept.push(attention.length === block.tools.length ? block : { kind: 'tools', tools: attention })
      } else (foldable(block) ? folded : kept).push(block)
    }
    return { folded, kept }
  }
  return { foldable, split }
}

/** One finished turn with no steer in it, folded as `foldChatParts` does. */
export const foldChatTurn = (items: ChatBlock[], outcomes: Map<string, string>, results: Map<string, ToolResult>) =>
  foldChatParts([items], outcomes, results)[0]!
