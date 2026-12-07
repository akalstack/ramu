// The approval sheet's reading of a thread. No React Native in here, so it is unit tested.
import type { Chat, TranscriptItem } from './types'

type Permission = Extract<TranscriptItem, { kind: 'permission' }>

/** The thread's first approval still waiting on the person, or null. */
export const pendingApproval = (chat: Pick<Chat, 'items'>): Permission | null =>
  (chat.items.find((item) => item.kind === 'permission' && item.decision === undefined) as Permission | undefined) ??
  null

/**
 * What an approval asks to run or change, exactly, for the sheet's mono block: the command, the file, or the request's
 * own details; null when it names nothing more than its question.
 */
export function approvalCommand(item: Pick<Permission, 'view' | 'command'>): string | null {
  const { summary, details } = item.view
  if (summary?.kind === 'code') return summary.text
  if (summary?.kind === 'file') return summary.path
  if (details?.kind === 'code') return details.text
  return item.command.trim() || item.view.subject
}
