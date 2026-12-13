import type { ChatBlock as Block, ToolResult } from '@ramu/shared/chat/chatFolding'
import { transcriptRowShown, type ToolCallDisplay, type TranscriptRowRole } from '@ramu/shared/chat/toolCallDisplay'
import type { AgentEvent } from '@ramu/shared/types'
import type { ToolUse } from '../types'

const toolRole = (tool: ToolUse, result: ToolResult | undefined): TranscriptRowRole =>
  (result ? result.isError || result.status === 'failed' : tool.status === 'failed') ? 'failure' : 'tool'

function eventRole(event: AgentEvent): TranscriptRowRole {
  switch (event.kind) {
    case 'user':
    case 'text':
    case 'content':
      return 'message'
    case 'permission-request':
    case 'elicitation':
    case 'question':
    case 'secret-request':
    case 'thread-question':
      return 'request'
    case 'error':
      return 'failure'
    case 'result':
      return event.isError ? 'failure' : 'other'
    case 'turn-diff':
      return 'changes'
    case 'thinking':
      return 'thinking'
    case 'earlier-work':
    case 'background-terminal-stop':
      return 'tool'
    case 'background-command-end':
      return event.failed ? 'failure' : 'tool'
    case 'agent':
      return event.status === 'failed' ? 'failure' : 'helper'
    default:
      return 'other'
  }
}

/**
 * The blocks of a turn as `display` draws them, in the order they came. With tool calls hidden a group of calls keeps
 * only those that failed, since nothing else shows them, and a group with none goes.
 */
export function conversationBlocks(
  blocks: readonly Block[],
  results: ReadonlyMap<string, ToolResult>,
  display: ToolCallDisplay,
): Block[] {
  if (display === 'shown') return [...blocks]
  return blocks.flatMap((block): Block[] => {
    if (block.kind === 'event') return transcriptRowShown(eventRole(block.event), display) ? [block] : []
    const kept = block.tools.filter((tool) => transcriptRowShown(toolRole(tool, results.get(tool.toolUseId)), display))
    if (!kept.length) return []
    return [kept.length === block.tools.length ? block : { kind: 'tools', tools: kept }]
  })
}
