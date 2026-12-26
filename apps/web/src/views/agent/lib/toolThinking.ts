import type { ChatBlock, ToolUse } from '@ramu/shared/chat/chatFolding'
import { mergeThoughts } from '@ramu/shared/chat/workRow'
import type { AgentEvent } from '@ramu/shared/types'

type CommandEnd = Extract<AgentEvent, { kind: 'background-command-end' }>
type Note = Extract<AgentEvent, { kind: 'text' }>
export type ToolEntry = ToolUse | Extract<AgentEvent, { kind: 'thinking' }> | CommandEnd | Note

/**
 * A step that joins the calls around it: reasoning, a background command that ended well, or a note the work went on
 * from (`notes`, see `noteRows`). A failure stands alone.
 */
const joins = (
  event: AgentEvent,
  notes: ReadonlySet<AgentEvent>,
): event is Extract<AgentEvent, { kind: 'thinking' }> | CommandEnd | Note =>
  event.kind === 'thinking' ||
  (event.kind === 'background-command-end' && !event.failed) ||
  (event.kind === 'text' && notes.has(event))

/** `first` is the run's first block, thinking or tools, so the run keeps one place as calls and thoughts arrive. */
export type WorkRun = { kind: 'work'; block: ChatBlock; entries: ToolEntry[]; first: ChatBlock }

/**
 * Thoughts back to back with no call beside them, read as one row: `block` is the first, which keeps the row's place
 * and name, `text` the words of all of them and `blocks` the thoughts it stands for.
 */
export type ThoughtRun = { kind: 'thoughts'; block: ChatBlock; text: string; blocks: ChatBlock[] }

const thoughtOf = (block: ChatBlock) =>
  block.kind === 'event' && block.event.kind === 'thinking' ? block.event.text : null

const NO_NOTES: ReadonlySet<AgentEvent> = new Set()

/**
 * Reasoning, notes and finished background commands between calls belong to the same tool disclosure, in arrival order.
 * Where no call joins them, thoughts back to back become one `ThoughtRun`.
 */
export function groupToolThinking(
  items: (ChatBlock | ChatBlock[])[],
  notes: ReadonlySet<AgentEvent> = NO_NOTES,
): (ChatBlock | ChatBlock[] | WorkRun | ThoughtRun)[] {
  const result: (ChatBlock | ChatBlock[] | WorkRun | ThoughtRun)[] = []
  let run: ChatBlock[] = []
  const flush = () => {
    const tools = run.flatMap((block) => (block.kind === 'tools' ? block.tools : []))
    if (tools.length) {
      const entries = run.flatMap<ToolEntry>((block) =>
        block.kind === 'tools' ? block.tools : joins(block.event, notes) ? [block.event] : [],
      )
      result.push({ kind: 'work', block: { kind: 'tools', tools }, entries, first: run[0]! })
    } else
      result.push(
        ...mergeThoughts<ChatBlock | ThoughtRun>(
          run,
          (block) => (block.kind === 'thoughts' ? null : thoughtOf(block)),
          (first, text, blocks) => ({
            kind: 'thoughts',
            block: first as ChatBlock,
            text,
            blocks: blocks as ChatBlock[],
          }),
        ),
      )
    run = []
  }
  for (const item of items) {
    if (!Array.isArray(item) && (item.kind === 'tools' || joins(item.event, notes))) run.push(item)
    else {
      flush()
      result.push(item)
    }
  }
  flush()
  return result
}

/**
 * Whether the tool group `block` is the live one of a running turn: it holds `statusGroup`, the turn's newest calls,
 * and the agent has not replied after it yet. Once the agent speaks, the group is done and settles where it stands
 * instead of waiting for the turn to end; the next group to start is live in its place.
 */
export function isLiveToolGroup(block: ChatBlock, statusGroup: ChatBlock | undefined, items: ChatBlock[]): boolean {
  if (block.kind !== 'tools' || statusGroup?.kind !== 'tools') return false
  if (block !== statusGroup && !statusGroup.tools.some((tool) => block.tools.includes(tool))) return false
  const after = items.slice(items.indexOf(statusGroup) + 1)
  return !after.some((later) => later.kind === 'event' && later.event.kind === 'text')
}
