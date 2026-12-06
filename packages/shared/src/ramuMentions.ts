import type { RamuBridge } from '@ramu/shared/api'
import type { TranslationValues } from '@ramu/shared/i18n'
import type { Project, Task } from '@ramu/shared/types'
import { isRamuChat } from '@ramu/shared/workThreads'

// `@` in Ramu's message box, on the desktop and the phone: running threads and projects on every host. A message naming
// a thread goes straight into its session, and one naming a project starts a thread there, each with no Ramu turn.

/** A host whose threads and projects `@` lists. */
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
  hosts: readonly MentionHost[],
): MentionProject[] {
  return sources
    .flatMap((source) => {
      const host = hosts.find((entry) => entry.id === source.host)
      return source.projects.map((project) => ({
        host: source.host,
        hostName: host?.name ?? source.host,
        projectId: project.id,
        name: project.name,
        online: host?.online ?? false,
      }))
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.hostName.localeCompare(b.hostName))
}

/** What `@` puts in the message box for a thread or a project. */
export const threadInsertion = (thread: Pick<MentionThread, 'title'>) => `@"${thread.title.replace(/"/g, "'")}" `
export const projectInsertion = (project: Pick<MentionProject, 'name'>) => threadInsertion({ title: project.name })

/**
 * Start in a project: the box as if `@` had been typed at its start, so it opens its project list, with the caret after
 * the `@`. Words already typed stay, after a space; a box that already starts with `@` only gets the caret there.
 */
export function startProjectMention(text: string): { text: string; caret: number } {
  if (text.startsWith('@')) return { text, caret: 1 }
  return { text: text.trim() ? `@ ${text}` : '@', caret: 1 }
}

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

/** The app's translator, for the errors below. */
type Say = (text: string, values?: TranslationValues) => string

/**
 * Files attached in Ramu's message box are kept on this host, and a thread or project picked from `@` may be on another,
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

/**
 * Starts a thread in a project on its own host from Ramu's message box, with no Ramu turn; it shows as a card there.
 * From a topic's tab, a project on the topic's own host starts the thread in that topic; a topic lives on one host, so a
 * project elsewhere starts from that host's main chat.
 */
export async function startInProject(
  project: MentionProject,
  text: string,
  invokeOn: RamuBridge['invokeOn'],
  say: Say,
  topic?: { host: string; topicId: string },
): Promise<void> {
  if (!project.online) throw new Error(say('{0} is offline, so the thread was not started.', { 0: project.hostName }))
  if (topic?.host === project.host)
    await invokeOn(project.host, 'ramuChat.startThread', project.projectId, text, topic.topicId)
  else await invokeOn(project.host, 'ramuChat.startThread', project.projectId, text)
}
