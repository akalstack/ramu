import type { Task } from '../types/workspace'
import { chatThreadGroups, type ChatThreadTask } from './chatThreads'

/** Threads a chat's work note names at most; the rest are counted. */
export const WORK_NOTE_LIMIT = 8

/** What the note asks of the chat's agent, so listed work is continued where it runs instead of started again. */
export const WORK_NOTE_RULE =
  'Send follow-ups on listed work to that thread with thread_message; start a thread only for new work.'

export type WorkNoteThread = ChatThreadTask & Pick<Task, 'title' | 'branch'>

/**
 * The note a chat's agent gets with each message: the open threads the chat started or follows since it was last
 * cleared, most urgent first (as the chat's thread list orders them), with each one's id, state, branch and pull
 * request. Built from the task list alone, never from transcripts. Null when there is no open work.
 */
export function workNote(threads: readonly WorkNoteThread[]): string | null {
  const listed = chatThreadGroups(threads).flatMap((group) =>
    group.threads.map((thread) => ({ thread, label: group.label })),
  )
  if (!listed.length) return null
  const lines = listed
    .slice(0, WORK_NOTE_LIMIT)
    .map(({ thread, label }) =>
      [
        `- ${JSON.stringify(thread.title)} (threadId ${thread.id})`,
        label,
        thread.branch && `branch ${thread.branch}`,
        thread.pullRequest && `pull request #${thread.pullRequest.number} ${thread.pullRequest.url}`,
      ]
        .filter(Boolean)
        .join(' · '),
    )
  const more = listed.length - WORK_NOTE_LIMIT
  return [
    '<ramu-work-note>',
    'Open work this chat started or follows (Ramu adds this note; it is not from the person):',
    ...lines,
    ...(more > 0 ? [`…and ${more} more; thread_list shows them.`] : []),
    WORK_NOTE_RULE,
    '</ramu-work-note>',
  ].join('\n')
}
