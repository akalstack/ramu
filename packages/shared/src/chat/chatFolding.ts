import type { AgentEvent } from '../types'
import { isTurnFooter } from './compaction'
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

/** What can follow the answer without being part of the work before it: a command may end long after the reply. */
const followsAnswer = (event: AgentEvent) =>
  isTurnFooter(event) || event.kind === 'background-command-end' || event.kind === 'background-terminal-stop'

export function foldChatTurn(items: ChatBlock[], outcomes: Map<string, string>, results: Map<string, ToolResult>) {
  // The reply is what the agent wrote before its result. Whatever came after the result (a goal it picked up again when
  // an answer arrived, a command ending) follows the reply and never pulls it into the work above.
  const result = items.findLastIndex(
    (block) => block.kind === 'event' && block.event.kind === 'result' && !block.event.isError,
  )
  let end = result < 0 ? items.length : result
  while (end > 0 && items[end - 1]!.kind === 'event' && followsAnswer((items[end - 1] as { event: AgentEvent }).event))
    end--
  let start = end
  while (
    start > 0 &&
    items[start - 1]!.kind === 'event' &&
    ['text', 'content'].includes((items[start - 1] as { event: AgentEvent }).event.kind)
  )
    start--
  const folded: ChatBlock[] = [],
    kept: ChatBlock[] = []
  const body = items.slice(0, start)
  const helper = (block: ChatBlock) =>
    block.kind === 'event' && block.event.kind === 'agent' && block.event.taskType !== 'advisor' ? block.event : null
  // Sub-agents side by side are shown as one group, so the group stays together until every one of them is done.
  const openGroup = new Set<ChatBlock>()
  for (let i = 0; i < body.length; i++) {
    if (!helper(body[i]!)) continue
    let end = i
    while (end + 1 < body.length && helper(body[end + 1]!)) end++
    const run = body.slice(i, end + 1)
    if (run.length > 1 && run.some((block) => helper(block)!.status !== 'completed'))
      run.forEach((block) => openGroup.add(block))
    i = end
  }
  for (const block of body) {
    if (block.kind === 'tools') {
      const routine = block.tools.filter((tool) => !toolNeedsAttention(results.get(tool.toolUseId)))
      const attention = block.tools.filter((tool) => toolNeedsAttention(results.get(tool.toolUseId)))
      if (routine.length) folded.push(routine.length === block.tools.length ? block : { kind: 'tools', tools: routine })
      if (attention.length)
        kept.push(attention.length === block.tools.length ? block : { kind: 'tools', tools: attention })
      continue
    }
    const event = block.event
    const outcome =
      'requestId' in event && typeof event.requestId === 'string' ? (outcomes.get(event.requestId) ?? '') : ''
    const foldable =
      event.kind === 'text' ||
      event.kind === 'content' ||
      event.kind === 'thinking' ||
      event.kind === 'earlier-work' ||
      commandFinished(event) ||
      (event.kind === 'plan' && event.entries.every((entry) => entry.status === 'completed')) ||
      (event.kind === 'agent' &&
        event.taskType !== 'advisor' &&
        event.status === 'completed' &&
        !openGroup.has(block)) ||
      ((event.kind === 'permission-request' || event.kind === 'elicitation' || event.kind === 'secret-request') &&
        ['approved', 'accepted', 'answered', 'allow', 'allowed', 'saved'].some((val) => outcome.startsWith(val)))
    ;(foldable ? folded : kept).push(block)
  }
  return { folded, kept, answer: items.slice(start) }
}
