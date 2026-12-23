import { transcriptRowShown, type ToolCallDisplay, type TranscriptRowRole } from '@ramu/shared/chat/toolCallDisplay'
import { foldedNotes } from '@ramu/shared/chat/hiddenTurnFold'
import { earlierStepsLabel, stepCount } from '@ramu/shared/chat/turnNotes'
import { english, STEPS } from './turns'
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

/** The rows of a turn with each summary opened out, in order. */
const leaves = (item: TranscriptItem): TranscriptItem[] =>
  item.kind === 'summary' ? item.items.flatMap(leaves) : [item]

/**
 * The rows `display` draws, from the folded turns. With tool calls hidden the agent's work goes: tool calls, sub-agents
 * but those that failed. A turn keeps the line at its top, once ("Working for 12s", then "Worked for 22s"), and the
 * notes the agent wrote between its calls fold under it, opened by a tap, so only the final answer shows after it (see
 * `foldedNotes`). The steps of a turn at work show as they come, its older notes in a line of their own; a turn with no
 * calls folds nothing. A "Continued for" line after a steer is its work too, so it goes. What of the conversation a
 * summary folded otherwise (a reply a steer overtook, an answered question) follows where its line was.
 */
export function conversationRows(
  items: readonly TranscriptItem[],
  display: ToolCallDisplay,
  say: Parameters<typeof earlierStepsLabel>[1] = english,
): TranscriptItem[] {
  if (display === 'shown') return [...items]
  // Each message that is not steered into a running turn starts the next turn.
  const turns: TranscriptItem[][] = []
  for (const item of items) {
    if (!turns.length || (item.kind === 'user' && !item.steered)) turns.push([])
    turns.at(-1)!.push(item)
  }
  return turns.flatMap((turn) => {
    const live = turn.find((item) => item.kind === 'summary' && item.live)
    const from = live?.kind === 'summary' ? live.live?.from : undefined
    const liveAt = from === undefined ? -1 : turn.findIndex((item) => item.id === from)
    const notes = foldedNotes(
      (liveAt < 0 ? turn : turn.slice(0, liveAt)).flatMap(leaves),
      { reply: STEPS.reply, text: STEPS.text, calls: (item) => STEPS.calls(item) > 0 },
      true,
    )
    let summarized = false
    const keep = (item: TranscriptItem): TranscriptItem[] => {
      if (item.kind === 'summary' && item.earlier) {
        const shown = item.items.flatMap(keep)
        return shown.length ? [{ ...item, items: shown, label: earlierStepsLabel(stepCount(shown, STEPS), say) }] : []
      }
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
    if (liveAt < 0) return turn.flatMap(keep)
    const before = turn.slice(0, liveAt).flatMap(keep)
    const steps = turn.slice(liveAt).flatMap(keep)
    // The first step may have been a call, which is gone: the steps now begin with the first one still drawn.
    const first = steps[0] ? { from: steps[0].id } : {}
    return [...before.map((row) => (row.kind === 'summary' && row.live ? { ...row, live: first } : row)), ...steps]
  })
}
