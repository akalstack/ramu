import { foldChatParts, type ChatBlock, type ToolResult } from '@ramu/shared/chat/chatFolding'
import type { MatchedApproval } from '@ramu/shared/chat/resolvedApprovals'

/**
 * Each part of a turn as it is drawn. Reasoning stays where it arrived, inside the work it belongs to; a finished turn
 * folds it with its tools, and keeps its answer, with what arrived after it for the person, below the fold. While the
 * agent carries a finished turn on by itself (`continued`: the part and the item where that wake began), the work
 * before it stays folded as it was and its reply stays in view; only the wake's own steps show as they come.
 */
export function turnThinking(
  parts: readonly (readonly ChatBlock[])[],
  finished: boolean,
  outcomes: Map<string, string>,
  results: Map<string, ToolResult>,
  toolApprovals?: ReadonlyMap<string, MatchedApproval>,
  continued?: { part: number; from: number },
) {
  if (finished) return foldChatParts(parts, outcomes, results, toolApprovals)

  // Keep the live transcript in place. Tool groups own their disclosures; the
  // turn-wide summary is only introduced after the run finishes.
  const live = (items: readonly ChatBlock[]) => ({
    folded: [] as ChatBlock[],
    kept: [...items],
    answer: [] as ChatBlock[],
    after: [] as ChatBlock[],
  })
  if (!continued) return parts.map(live)
  const done = foldChatParts(
    [...parts.slice(0, continued.part), parts[continued.part]!.slice(0, continued.from)],
    outcomes,
    results,
    toolApprovals,
  )
  return parts.map((items, index) =>
    index < continued.part
      ? done[index]!
      : index === continued.part
        ? { ...done[index]!, after: [...done[index]!.after, ...items.slice(continued.from)] }
        : live(items),
  )
}
