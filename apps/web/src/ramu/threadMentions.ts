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

/** A project `@` in Ramu's message box offers: naming it starts a thread there with no Ramu turn. */
export interface MentionProject {
  host: string
  hostName: string
  projectId: string
  name: string
  online: boolean
}

/** Every reachable host's projects by name, for `@` in Ramu's message box. */
export function mentionProjects(
  sources: { host: string; projects: Pick<Project, 'id' | 'name'>[] }[],
  computers: Pick<Computer, 'id' | 'name' | 'status'>[],
): MentionProject[] {
  return sources
    .flatMap((source) => {
      const computer = computers.find((entry) => entry.id === source.host)
      return source.projects.map((project) => ({
        host: source.host,
        hostName: computer?.name ?? source.host,
        projectId: project.id,
        name: project.name,
        online: computer?.status === 'connected',
      }))
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.hostName.localeCompare(b.hostName))
}

/** What `@` puts in the message box for a thread or a project. */
export const threadInsertion = (thread: Pick<MentionThread, 'title'>) => `@"${thread.title.replace(/"/g, "'")}" `
export const projectInsertion = (project: Pick<MentionProject, 'name'>) => threadInsertion({ title: project.name })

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

/** The project a message names through `@`, and the message without the mention; the newest pick wins. */
export function projectMessage(
  value: string,
  mentions: readonly MentionProject[],
): { project: MentionProject; text: string } | null {
  for (const project of mentions) {
    const text = withoutMention(value, projectInsertion(project))
    if (text !== null) return text ? { project, text } : null
  }
  return null
}

function withoutMention(value: string, insertion: string): string | null {
  const mention = insertion.trim()
  if (!value.includes(mention)) return null
  return value.replace(mention, '').replace(/\s+/g, ' ').trim()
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

/**
 * Starts a thread in a project on its own host from Ramu's message box, with no Ramu turn; it shows as a card there.
 * From a topic's tab, a project on the topic's own host starts the thread in that topic; a topic lives on one host, so a
 * project elsewhere starts from that host's main chat.
 */
export async function startInProject(
  project: MentionProject,
  text: string,
  invokeOn: (host: string) => RamuBridge['invoke'],
  topic?: { host: string; topicId: string },
): Promise<void> {
  if (!project.online) throw new Error(t('{0} is offline, so the thread was not started.', { 0: project.hostName }))
  const invoke = invokeOn(project.host)
  if (topic?.host === project.host) await invoke('ramuChat.startThread', project.projectId, text, topic.topicId)
  else await invoke('ramuChat.startThread', project.projectId, text)
}
