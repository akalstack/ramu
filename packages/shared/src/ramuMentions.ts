import type { RamuBridge } from '@ramu/shared/api'
import type { TranslationValues } from '@ramu/shared/i18n'
import type { Project, Task } from '@ramu/shared/types'
import { isRamuChat } from '@ramu/shared/workThreads'

// `@` in Ramu's message box, on the desktop and the phone: running threads on every host. A message naming one goes
// straight into its session, with no Ramu turn. Everything else, starting work in a project included, goes to Ramu.

/** A host whose running threads `@` lists. */
export interface MentionHost {
  id: string
  name: string
  online: boolean
}

/** A running thread `@` in Ramu's message box offers: its job, project and host. */
export interface MentionThread {
  host: string
  hostName: string
  taskId: string
  title: string
  projectName: string
  online: boolean
}

const RUNNING = new Set<Task['status']>(['running', 'needs-input'])

/** Every host's running threads, newest first, for `@` in Ramu's message box. Ramu's own chat is never one. */
export function runningThreads(
  sources: { host: string; tasks: Task[]; projects: Pick<Project, 'id' | 'name'>[] }[],
  hosts: readonly MentionHost[],
): MentionThread[] {
  return sources
    .flatMap((source) => {
      const host = hosts.find((entry) => entry.id === source.host)
      return source.tasks
        .filter((task) => RUNNING.has(task.status) && !task.doneAt && !isRamuChat(task))
        .map((task) => ({
          thread: {
            host: source.host,
            hostName: host?.name ?? source.host,
            taskId: task.id,
            title: task.title,
            projectName: source.projects.find((project) => project.id === task.projectId)?.name ?? '',
            online: host?.online ?? false,
          },
          at: task.lastActiveAt,
        }))
    })
    .sort((a, b) => b.at - a.at)
    .map((entry) => entry.thread)
}

/** What `@` puts in the message box for a thread. */
export const threadInsertion = (thread: Pick<MentionThread, 'title'>) => `@"${thread.title.replace(/"/g, "'")}" `

/**
 * The thread a message is for, when it names one picked from `@`, and the message without the mention. The first
 * mention still in the text wins.
 */
export function threadMessage(
  value: string,
  mentions: readonly MentionThread[],
): { thread: MentionThread; text: string } | null {
  for (const thread of mentions) {
    const text = withoutMention(value, threadInsertion(thread))
    if (text !== null) return text ? { thread, text } : null
  }
  return null
}

function withoutMention(value: string, insertion: string): string | null {
  const mention = insertion.trim()
  if (!value.includes(mention)) return null
  return value.replace(mention, '').replace(/\s+/g, ' ').trim()
}

/** The app's translator, for the errors below. */
type Say = (text: string, values?: TranslationValues) => string

/**
 * Files attached in Ramu's message box are kept on this host, and a thread picked from `@` may be on another,
 * so a message carrying files is refused before anything is sent rather than arriving without them.
 */
export function refuseFilesWithMention(files: number, say: Say): void {
  if (files > 0)
    throw new Error(
      say('Files can’t go with a message sent through @. Remove them, or open the thread to send them there.'),
    )
}

/**
 * Sends a message straight into a thread's session on its own host, with no Ramu turn, as typing in the thread does. A
 * thread on an offline host says so instead of queueing the message.
 */
export async function sendToRunningThread(
  thread: MentionThread,
  text: string,
  invokeOn: RamuBridge['invokeOn'],
  say: Say,
): Promise<void> {
  if (!thread.online) throw new Error(say('{0} is offline, so the message was not sent.', { 0: thread.hostName }))
  const session = (await invokeOn(thread.host, 'agent.list', thread.taskId)).filter((entry) => !entry.parentId).at(-1)
  if (!session) throw new Error(say('That thread has no agent yet. Open it to start one.'))
  await invokeOn(thread.host, 'agent.submit', session.id, text, 'queue')
}
