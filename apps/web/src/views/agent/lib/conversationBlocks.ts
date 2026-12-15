import type { ChatBlock as Block } from '@ramu/shared/chat/chatFolding'
import { transcriptRowShown, type ToolCallDisplay, type TranscriptRowRole } from '@ramu/shared/chat/toolCallDisplay'
import type { AgentEvent } from '@ramu/shared/types'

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
    case 'background-command-end':
      return 'tool'
    case 'agent':
      return event.status === 'failed' ? 'failure' : 'helper'
    default:
      return 'other'
  }
}

/** The blocks of a turn as `display` draws them, in the order they came: a group of tool calls is the agent's work. */
export function conversationBlocks(blocks: readonly Block[], display: ToolCallDisplay): Block[] {
  return blocks.filter((block) => transcriptRowShown(block.kind === 'event' ? eventRole(block.event) : 'tool', display))
}
