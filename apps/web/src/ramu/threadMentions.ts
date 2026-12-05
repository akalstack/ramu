import type { RamuBridge } from '@ramu/shared/api'
import type { Computer, Project, Task } from '@ramu/shared/types'
import { isRamuChat } from '@ramu/shared/workThreads'
import { t } from '../i18n'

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
  computers: Pick<Computer, 'id' | 'name' | 'status'>[],
): MentionThread[] {
  return sources
    .flatMap((source) => {
      const computer = computers.find((entry) => entry.id === source.host)
      return source.tasks
        .filter((task) => RUNNING.has(task.status) && !task.doneAt && !isRamuChat(task))
        .map((task) => ({
          thread: {
            host: source.host,
            hostName: computer?.name ?? source.host,
            taskId: task.id,
            title: task.title,
            projectName: source.projects.find((project) => project.id === task.projectId)?.name ?? '',
            online: computer?.status === 'connected',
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
    const insertion = threadInsertion(thread).trim()
    if (!value.includes(insertion)) continue
    const text = value.replace(insertion, '').replace(/\s+/g, ' ').trim()
    return text ? { thread, text } : null
  }
  return null
}

/**
 * Sends a message straight into a thread's session on its own host, with no Ramu turn, as typing in the thread does. A
 * thread on an offline host says so instead of queueing the message.
 */
export async function sendToRunningThread(
  thread: MentionThread,
  text: string,
  invokeOn: (host: string) => RamuBridge['invoke'],
): Promise<void> {
  if (!thread.online) throw new Error(t('{0} is offline, so the message was not sent.', { 0: thread.hostName }))
  const invoke = invokeOn(thread.host)
  const session = (await invoke('agent.list', thread.taskId)).filter((entry) => !entry.parentId).at(-1)
  if (!session) throw new Error(t('That thread has no agent yet. Open it to start one.'))
  await invoke('agent.submit', session.id, text, 'queue')
}
