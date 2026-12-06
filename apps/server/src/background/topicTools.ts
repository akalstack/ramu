import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { NO_PROJECT, type AgentEvent } from '@ramu/shared/types'
import type { AgentService } from '../agent'
import type { Workspace } from '../workspace/workspace'
import type { RamuTopics } from './ramuTopics'

const result = async (work: () => Promise<unknown> | unknown) => {
  try {
    return { content: [{ type: 'text' as const, text: JSON.stringify(await work()) }] }
  } catch (e) {
    return { isError: true, content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }] }
  }
}

/** The person's own words in their latest message: what a channel sender wrote, without the framing the agent reads. */
function lastRequest(events: AgentEvent[]): string | null {
  const message = events.findLast((event) => event.kind === 'user' && !event.agentId && !event.joined)
  if (message?.kind !== 'user') return null
  if (message.from?.kind === 'channel-message') return message.from.detail
  return message.from ? null : message.text
}

/**
 * Tools of Ramu's chat and its topics: making a topic when the person asks for one on a subject and, where threads may
 * not start threads, offering **Start this as a thread** under a message that is work for a thread.
 */
export function registerTopicTools(
  server: McpServer,
  host: {
    sessionId: string
    topics: Pick<RamuTopics, 'create'>
    agents: Pick<AgentService, 'get' | 'events' | 'threadOffered'>
    workspace: Pick<Workspace, 'listProjects'>
    /** Threads may not start threads here, so the person starts them: offering one is the chat's only way to hand work on. */
    offer: boolean
  },
): void {
  const project = (named: string) => {
    const wanted = named.trim().toLowerCase()
    const found = host.workspace
      .listProjects()
      .find((entry) => entry.id === named || entry.name.toLowerCase() === wanted)
    if (!found) throw new Error(`No project named “${named}” on this host; project_list lists them.`)
    return found
  }
  server.registerTool(
    'topic_create',
    {
      description:
        'When the person asks for a topic on a subject ("topic on the billing revamp", or "focus on the billing revamp"), make a topic: a chat of its own in Ramu’s list with all of the main chat’s abilities, kept to that subject. title names the subject, short (such as "Billing revamp"). projects names the projects it is about, if any. threadIds moves the related threads you started into it, so their cards show there; check thread_status first and pass only threads about the subject. The person sees the new topic at once; say in one line what moved.',
      inputSchema: {
        title: z.string().min(1).max(80),
        projects: z.array(z.string().min(1).max(200)).max(20).optional(),
        threadIds: z.array(z.string().min(1).max(100)).max(100).optional(),
      },
    },
    ({ title, projects, threadIds }) =>
      result(async () => {
        const topic = await host.topics.create(
          {
            title,
            projectIds: (projects ?? []).map((name) => project(name).id),
            ...(threadIds?.length ? { threadIds } : {}),
          },
          host.sessionId,
        )
        return { topicId: topic.id, title: topic.title, moved: topic.threadIds.length }
      }),
  )
  if (!host.offer) return
  server.registerTool(
    'thread_offer',
    {
      description:
        'You cannot start threads on this host, so when the person’s latest message is work for a project, or a chore that takes a while, call this instead of doing it: the person sees Start this as a thread under their message, and one click starts it with their message as a thread with no project, or in project when you name one. Then end your turn with one short line. Do not use it for questions you can answer at once or quick chores you can do here.',
      inputSchema: { project: z.string().min(1).max(200).optional() },
    },
    ({ project: named }) =>
      result(() => {
        const prompt = lastRequest(host.agents.events(host.sessionId))
        if (!prompt?.trim()) throw new Error('There is no message from the person to offer as a thread.')
        const chosen = named ? project(named) : null
        host.agents.threadOffered(host.sessionId, {
          prompt,
          ...(chosen && chosen.id !== NO_PROJECT ? { projectId: chosen.id, projectName: chosen.name } : {}),
        })
        return { offered: true, next: 'End your turn with one short line; the person decides.' }
      }),
  )
}
