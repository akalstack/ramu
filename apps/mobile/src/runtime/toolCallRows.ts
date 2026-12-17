import { transcriptRowShown, type ToolCallDisplay, type TranscriptRowRole } from '@ramu/shared/chat/toolCallDisplay'
import { foldedNotes } from '@ramu/shared/chat/hiddenTurnFold'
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

/** The agent's calls, which a turn's notes between them fold with. */
const madeCalls = (item: TranscriptItem) =>
  item.kind === 'tool' ||
  item.kind === 'tools' ||
  item.kind === 'agents' ||
  (item.kind === 'earlier-work' && item.steps > 0)

/** The rows of a turn with each summary opened out, in order. */
const leaves = (item: TranscriptItem): TranscriptItem[] =>
  item.kind === 'summary' ? item.items.flatMap(leaves) : [item]

/**
 * The rows `display` draws, from the folded turns. With tool calls hidden the agent's work goes: tool calls, sub-agents
 * but those that failed. A finished turn keeps the line naming what it came to, once ("Worked for 22s"), and the notes
 * the agent wrote between its calls fold under it, opened by a tap, so only the final answer shows after it (see
 * `foldedNotes`). A turn still counting, or one with no calls, folds nothing: a "Continued for" line after a steer is
 * its work too. What of the conversation a summary folded otherwise (a reply a steer overtook, an answered question)
 * follows where its line was.
 */
export function conversationRows(items: readonly TranscriptItem[], display: ToolCallDisplay): TranscriptItem[] {
  if (display === 'shown') return [...items]
  // Each message that is not steered into a running turn starts the next turn.
  const turns: TranscriptItem[][] = []
  for (const item of items) {
    if (!turns.length || (item.kind === 'user' && !item.steered)) turns.push([])
    turns.at(-1)!.push(item)
  }
  return turns.flatMap((turn) => {
    const running = turn.some((item) => item.kind === 'summary' && !!item.running)
    const notes = foldedNotes(
      turn.flatMap(leaves),
      {
        reply: (item) => item.kind === 'text',
        text: (item) => (item.kind === 'text' ? item.text : ''),
        calls: madeCalls,
      },
      !running,
    )
    let summarized = false
    const keep = (item: TranscriptItem): TranscriptItem[] => {
      if (item.kind === 'summary') {
        const line = !summarized && transcriptRowShown(itemRole(item), display)
        summarized = true
        const rest = item.items.flatMap(keep)
        return [...(line ? [{ ...item, items: [...notes] }] : []), ...rest.filter((row) => !notes.has(row))]
      }
      if (item.kind === 'agents') {
        const failed = item.agents.filter((agent) => agent.status === 'failed')
        if (!transcriptRowShown(failed.length ? 'failure' : 'helper', display)) return []
        return [failed.length === item.agents.length ? item : { ...item, agents: failed }]
      }
      return transcriptRowShown(itemRole(item), display) ? [item] : []
    }
    return turn.flatMap(keep)
  })
}
