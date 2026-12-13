import { transcriptRowShown, type ToolCallDisplay, type TranscriptRowRole } from '@ramu/shared/chat/toolCallDisplay'
import type { TranscriptItem, TranscriptTool } from './types'

/** The device setting (kept in drafts) that hides the agent's tool calls in every thread on this phone. */
export const TOOL_CALLS_KEY = 'tool-calls'

const toolRole = (tool: TranscriptTool): TranscriptRowRole => (tool.status === 'failed' ? 'failure' : 'tool')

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
      return 'tool'
    case 'tool':
      return toolRole(item)
    case 'note':
      return !item.command ? 'other' : item.command.state === 'failed' ? 'failure' : 'tool'
    default:
      return 'other'
  }
}

/**
 * The rows `display` draws, from the folded turns. With tool calls hidden the agent's work goes: a group of calls keeps
 * only those that failed, sub-agents only those that failed, and a turn keeps the line naming what it came to, with
 * nothing to open, once: a "Continued for" line after a steer, or a turn still counting, is its work too. What of the
 * conversation a summary folded (a reply a steer overtook, an answered question) follows where its line was.
 */
export function conversationRows(items: readonly TranscriptItem[], display: ToolCallDisplay): TranscriptItem[] {
  if (display === 'shown') return [...items]
  let summarized = false
  const keep = (item: TranscriptItem): TranscriptItem[] => {
    if (item.kind === 'summary') {
      const line = !summarized && transcriptRowShown(itemRole(item), display)
      summarized = true
      return [...(line ? [{ ...item, items: [] }] : []), ...item.items.flatMap(keep)]
    }
    if (item.kind === 'tools') {
      const kept = item.tools.filter((tool) => transcriptRowShown(toolRole(tool), display))
      if (kept.length < 2) return kept
      return [kept.length === item.tools.length ? item : { ...item, tools: kept, entries: kept }]
    }
    if (item.kind === 'agents') {
      const failed = item.agents.filter((agent) => agent.status === 'failed')
      if (!transcriptRowShown(failed.length ? 'failure' : 'helper', display)) return []
      return [failed.length === item.agents.length ? item : { ...item, agents: failed }]
    }
    return transcriptRowShown(itemRole(item), display) ? [item] : []
  }
  // Each message that is not steered into a running turn starts the next turn.
  return items.flatMap((item) => {
    if (item.kind === 'user' && !item.steered) summarized = false
    return keep(item)
  })
}
