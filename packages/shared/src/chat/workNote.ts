import type { Task } from '../types/workspace'
import { chatThreadGroups, landed, type ChatThreadTask } from './chatThreads'
import { threadLifecycle } from './threadLifecycle'

/** Threads a chat's work note names at most; the rest are counted. */
export const WORK_NOTE_LIMIT = 8

/** What the note asks of the chat's agent, so listed work is continued where it runs instead of started again. */
export const WORK_NOTE_RULE =
  'Send follow-ups on listed work to that thread with thread_message; start a thread only for new work.'

export type WorkNoteThread = ChatThreadTask & Pick<Task, 'title' | 'branch'>

/** A thread waiting to start, or for room for its next turn, is named as queued: it has not finished anything. */
function stateOf(thread: WorkNoteThread, groupLabel: string): string {
  const lifecycle = threadLifecycle(thread, thread.goalState, thread.lifecycle)
  if (lifecycle.waiting?.on === 'room') return 'Queued, waiting for a host slot'
  if (lifecycle.state === 'queued') return 'Queued, not started yet'
  return groupLabel
}

/**
 * The note a chat's agent gets with each message: the open threads the chat started or follows since it was last
 * cleared, most urgent first (as the chat's thread list orders them), with each one's id, state, branch and pull
 * request. Built from the task list alone, never from transcripts. Null when there is no open work.
 */
export function workNote(threads: readonly WorkNoteThread[]): string | null {
  // Work that landed asks no follow-up, so the note leaves it out even before the thread is marked done.
  const listed = chatThreadGroups(threads.filter((thread) => !landed(thread))).flatMap((group) =>
    group.threads.map((thread) => ({ thread, label: group.label })),
  )
  if (!listed.length) return null
  const lines = listed
    .slice(0, WORK_NOTE_LIMIT)
    .map(({ thread, label }) =>
      [
        `- ${JSON.stringify(thread.title)} (threadId ${thread.id})`,
        stateOf(thread, label),
        thread.branch && `branch ${thread.branch}`,
        thread.pullRequest && `pull request #${thread.pullRequest.number} ${thread.pullRequest.url}`,
      ]
        .filter(Boolean)
        .join(' · '),
    )
  const more = listed.length - WORK_NOTE_LIMIT
  return [
    '<ramu-work-note>',
    'Open work this conversation started or follows (Ramu adds this note; it is not from the person):',
    ...lines,
    ...(more > 0 ? [`…and ${more} more; thread_list shows them.`] : []),
    WORK_NOTE_RULE,
    '</ramu-work-note>',
  ].join('\n')
}
