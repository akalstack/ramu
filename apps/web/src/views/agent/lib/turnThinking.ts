import { foldChatParts, type ChatBlock, type ToolResult } from '@ramu/shared/chat/chatFolding'
import type { MatchedApproval } from '@ramu/shared/chat/resolvedApprovals'

/**
 * Each part of a turn as it is drawn. Reasoning stays where it arrived, inside the work it belongs to; a finished turn
 * folds it with its tools, and keeps its answer, with what arrived after it for the person, below the fold.
 */
export function turnThinking(
  parts: readonly (readonly ChatBlock[])[],
  finished: boolean,
  outcomes: Map<string, string>,
  results: Map<string, ToolResult>,
  toolApprovals?: ReadonlyMap<string, MatchedApproval>,
) {
  if (finished) return foldChatParts(parts, outcomes, results, toolApprovals)

  // Keep the live transcript in place. Tool groups own their disclosures; the
  // turn-wide summary is only introduced after the run finishes.
  return parts.map((items) => ({
    folded: [] as ChatBlock[],
    kept: [...items],
    answer: [] as ChatBlock[],
    after: [] as ChatBlock[],
  }))
}
