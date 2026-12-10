// The person's edits to drafted review replies or a drafted review, as `forge.editDrafts` keeps them on the host where
// the agent reads them. No React Native in here, so it is unit tested.
import type { ReviewReplyOutcome, ReviewVerdict } from '@ramu/shared/types'

type ReplyEdit = { outcome: ReviewReplyOutcome; reply: string }

/** One reply's edit to keep, or null when it says what the host already holds. */
export function replyDraftChange(
  drafts: readonly ({ threadId: string } & ReplyEdit)[],
  threadId: string,
  edit: ReplyEdit,
): { kind: 'replies'; edits: ({ threadId: string } & ReplyEdit)[] } | null {
  const draft = drafts.find((entry) => entry.threadId === threadId)
  if (!draft || (draft.outcome === edit.outcome && draft.reply === edit.reply)) return null
  return { kind: 'replies', edits: [{ threadId, outcome: edit.outcome, reply: edit.reply }] }
}

/** The whole drafted review as the person left it: its verdict, summary and the line comments still in it. */
export function reviewDraftChange(
  verdict: ReviewVerdict,
  body: string,
  comments: readonly { id: string; body: string }[],
): { kind: 'review'; verdict: ReviewVerdict; body: string; comments: { id: string; body: string }[] } {
  return { kind: 'review', verdict, body, comments: comments.map(({ id, body: text }) => ({ id, body: text })) }
}
