import type { ToolCallDisplay } from '@ramu/shared/chat/toolCallDisplay'
import type { TranslationValues } from '@ramu/shared/i18n'
import type { ChangeReview, LearningJob } from '@ramu/shared/types'
import { withChangeCards } from './changeCards'
import { withEventRuns } from './eventRows'
import { withMemoryRows } from './memoryRows'
import { conversationRows } from './toolCallRows'
import { foldTurns, rowsShowRun, type HeldTurn } from './turns'
import type { Chat, TranscriptItem } from './types'

type ThreadPart = 'status' | 'executionState' | 'awaited' | 'sessionId' | 'goal' | 'pauses'

/**
 * The conversation's rows. Whether they show a running turn is settled once, here, for every part of them: the thread
 * reads busy before a sent message's row arrives, and a part that took that for the turn above resuming dropped its
 * Changes card, or unfolded a stopped turn, for that moment, which moved the whole chat up and back.
 */
export function threadRows(
  /** The thread's parts the rows are made of: each is named, so none is left out, and undefined while the screen has no thread. */
  chat: Pick<Chat, 'items'> & { [Part in ThreadPart]: Chat[Part] | undefined },
  /** A message from this phone that the host has not echoed yet. */
  nextSent: boolean,
  reviews: readonly ChangeReview[],
  learningJobs: readonly LearningJob[],
  toolCalls: ToolCallDisplay,
  say: (text: string, values?: TranslationValues) => string,
  /** The turns at work since the reader scrolled up, drawn as they were until they are back at the end. */
  held?: readonly HeldTurn[],
  /** Whether the person has a turn's line open while tool calls are hidden (see `conversationRows`). */
  opened?: (line: string) => boolean,
  /** Every item of the thread, when `chat.items` holds only its latest turns: what a report's row says is told once. */
  all: readonly TranscriptItem[] = chat.items,
): TranscriptItem[] {
  const running = rowsShowRun(chat.items, chat.status === 'running', nextSent)
  const turns = foldTurns(
    chat.items,
    running,
    chat.status === 'needs-input',
    say,
    chat.awaited,
    nextSent,
    chat.executionState ?? (chat.status === 'failed' ? 'failed' : undefined),
    held,
    chat.goal?.status === 'active',
    toolCalls === 'hidden',
    chat.pauses,
  )
  return withEventRuns(
    conversationRows(
      // Changes go in last, so they follow the memory row, as on the desktop.
      withChangeCards(
        withMemoryRows(turns, learningJobs, chat.sessionId, running, chat.items),
        reviews,
        chat.sessionId,
        running,
        chat.items,
      ),
      toolCalls,
      chat.items,
      opened,
    ),
    all,
  )
}
