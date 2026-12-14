// Going to a message said earlier in a thread (a quote's source, a linked row), which may be older than what a client
// has drawn or even read. Both apps take these steps and say these words when it cannot be shown.
import type { AgentEvent } from '../types'

/** What has been read while looking: only what was held, then the history, then the earlier work too. */
export type JumpStage = 'held' | 'read' | 'work'

/** What to do next for a message being looked for: show it, read more of the thread, or say it is gone. */
export function jumpStep(found: boolean, stage: JumpStage, hasEarlierWork: boolean) {
  if (found) return 'show'
  if (stage === 'held') return 'read'
  return stage === 'read' && hasEarlierWork ? 'read-work' : 'gone'
}

/** The row left where older messages were cleared, under the person's "Keep chat messages" setting. */
export const TRIM_MARKER_TITLE = 'Older messages were cleared after {0} days'

/** The row saying older messages were cleared, and after how many days; undefined when none were. */
export function trimMarker(events: readonly AgentEvent[]): { event: AgentEvent; days: string } | undefined {
  for (const event of events)
    if (event.kind === 'user' && event.from?.kind === 'ramu' && event.from.title === TRIM_MARKER_TITLE)
      return { event, days: String(event.from.values?.[0] ?? '') }
  return undefined
}

type Say = (text: string, values?: Record<string, string>) => string

export const jumpLoadingText = (say: Say) => say('Loading that message…')

/** The thread's history is complete and the message is not in it. `days`: older messages were cleared after that long. */
export const jumpGoneText = (say: Say, days?: string) =>
  days
    ? say('That message was cleared with the older messages after {0} days.', { '0': days })
    : say('That message is no longer in this conversation. It may have been cleared or edited.')

/** The history could not be read, so whether the message is still there is not known. */
export const jumpUnreadableText = (say: Say, host: string) =>
  say('{host} can’t be read right now, so that message could not be loaded.', { host })
