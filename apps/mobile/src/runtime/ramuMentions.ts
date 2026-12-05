import { mentionProjects, runningThreads, type MentionProject, type MentionThread } from '@ramu/shared/ramuMentions'
import type { Chat, Computer, MobileProject } from './types'

/** The phone keeps a host's ids as `host:id`; the host knows them without the prefix. */
const hostId = (host: string, id: string) => (id.startsWith(`${host}:`) ? id.slice(host.length + 1) : id)

/**
 * Every paired host's running threads and projects, as the phone last read them, for `@` in Ramu's message box. A host
 * that is not online keeps its entries, marked offline, so naming one says so instead of the entry vanishing.
 */
export function ramuMentionTargets(
  computers: readonly Pick<Computer, 'id' | 'name' | 'status'>[],
  projects: readonly Pick<MobileProject, 'id' | 'name' | 'computerId'>[],
  chats: readonly Chat[],
): { threads: MentionThread[]; projects: MentionProject[] } {
  const paired = computers.filter((computer) => computer.status !== 'revoked')
  const hosts = paired.map((computer) => ({
    id: computer.id,
    name: computer.name,
    online: computer.status === 'online',
  }))
  const sources = paired.map((computer) => ({
    host: computer.id,
    // A thread still waiting in the outbox has no session on its host to send to.
    tasks: chats
      .filter((chat) => chat.computerId === computer.id && !chat.pending)
      .map((chat) => ({ ...chat, id: chat.taskId, projectId: hostId(computer.id, chat.projectId) })),
    projects: projects
      .filter((project) => project.computerId === computer.id)
      .map((project) => ({ id: hostId(computer.id, project.id), name: project.name })),
  }))
  return { threads: runningThreads(sources, hosts), projects: mentionProjects(sources, hosts) }
}
