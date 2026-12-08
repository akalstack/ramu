import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import {
  NO_PROJECT,
  TOPIC_ICON_MAX,
  TOPIC_INSTRUCTIONS_MAX,
  type AgentEvent,
  type RamuTopic,
  type TopicProject,
} from '@ramu/shared/types'
import { isPlaceholderTopicName } from '@ramu/shared/topicEmoji'
import type { AgentService } from '../agent'
import { agentSettings } from '../ipc/schemas'
import type { Workspace } from '../workspace/workspace'
import type { RamuTopics } from './ramuTopics'
import { valuesOf, type TopicChanges } from './topicChanges'
import { suggestProjects } from './topicWelcome'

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
    taskId: string
    topics: Pick<RamuTopics, 'create' | 'byChat' | 'open' | 'named' | 'list' | 'update' | 'applyModel'>
    changes: Pick<TopicChanges, 'record'>
    /** Asks the person, in every access mode, and says whether they agreed. */
    confirm: (title: string, detail: string, signal?: AbortSignal) => Promise<boolean>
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
        'When the person asks for a topic on a subject ("topic on the billing revamp", or "focus on the billing revamp"), make a topic: a chat of its own in Ramu’s list with all of the main chat’s abilities, kept to that subject. title names the subject, short (such as "Billing revamp"). projects names the projects it is about, if any. threadIds moves the related threads you started into it, so their cards show there; check thread_status first and pass only threads about the subject. Pass instructions only in the person’s own words, never ones you made up. The person sees the new topic at once, and its chat opens with a first message of its own that sets it up with them, so do not do that yourself; say in one line what moved.',
      inputSchema: {
        title: z.string().min(1).max(80),
        projects: z.array(z.string().min(1).max(200)).max(20).optional(),
        threadIds: z.array(z.string().min(1).max(100)).max(100).optional(),
        instructions: z.string().max(TOPIC_INSTRUCTIONS_MAX).optional(),
      },
    },
    ({ title, projects, threadIds, instructions }) =>
      result(async () => {
        const topic = await host.topics.create(
          {
            title,
            projectIds: (projects ?? []).map((name) => project(name).id),
            ...(threadIds?.length ? { threadIds } : {}),
            ...(instructions?.trim() ? { instructions } : {}),
          },
          host.sessionId,
        )
        return { topicId: topic.id, title: topic.title, moved: topic.threadIds.length }
      }),
  )
  /** The topic a call is about: this chat's own, or in the main chat the one named. */
  const target = (named?: string): RamuTopic => {
    const own = host.topics.byChat(host.taskId)
    if (own) {
      const wanted = named?.trim().toLowerCase()
      if (wanted && wanted !== own.id && wanted !== own.title.toLowerCase())
        throw new Error('A topic’s chat sets up only its own topic. Ask in Ramu’s main chat to change another.')
      if (own.closedAt) throw new Error('That topic is closed.')
      return own
    }
    if (!named?.trim()) throw new Error('Name the topic (its title or id); topic_status without one lists them.')
    const found = host.topics.open(named.trim()) ?? host.topics.named(named)
    if (!found) throw new Error(`No open topic named “${named}”.`)
    return found
  }
  const setup = (topic: RamuTopic) => {
    const known = host.workspace.listProjects()
    const missing = [
      ...(topic.instructions?.trim() ? [] : ['instructions']),
      ...(topic.projects.length ? [] : ['default project']),
    ]
    return {
      topicId: topic.id,
      title: topic.title,
      placeholderName: isPlaceholderTopicName(topic.title),
      emoji: topic.icon ?? null,
      instructions: topic.instructions ?? '',
      defaultProject: topic.projects[0]?.name ?? null,
      projects: topic.projects.map((project) => (project.host ? `${project.name} (on ${project.host})` : project.name)),
      model: topic.model ?? 'the main chat’s model',
      threads: topic.threadIds.length,
      channels: topic.channels.length,
      missing,
      suggestedProjects: topic.projects.length ? [] : suggestProjects(topic.title, known),
    }
  }
  server.registerTool(
    'topic_status',
    {
      description:
        'Read a topic’s current setup: its name and emoji, its instructions in full, its default project (the first of its projects) and others, its model, how many threads and chat-app channels it has, what is still missing, and projects whose names match it. In a topic’s own chat it reads that topic; in the main chat pass topic (title or id), or leave it out to list every open topic. Read it before onboarding or changing anything, so you never ask for what is already set.',
      inputSchema: { topic: z.string().min(1).max(200).optional() },
    },
    ({ topic }) =>
      result(() =>
        topic || host.topics.byChat(host.taskId)
          ? setup(target(topic))
          : host.topics
              .list()
              .map((entry) => ({ ...setup(entry), instructions: undefined, hasInstructions: !!entry.instructions })),
      ),
  )
  server.registerTool(
    'topic_update',
    {
      description:
        'Set up a topic from the conversation: title, emoji, instructions, defaultProject (a project name from project_list; it becomes the first of the topic’s projects) and model. Only pass what the person told you or chose: never invent instructions, and read the wording back in the chat before you set it. Title, emoji, instructions on an empty topic and the default project apply at once and show a compact card with Undo. Replacing instructions already there, or setting a model (provider and model from agent_models; null puts it back on the main chat’s), first asks the person to confirm. Access is not set here: only the person changes it. In a topic’s own chat it changes that topic only; in the main chat pass topic (title or id). Ask one question at a time, and after it applies say in one line what changed.',
      inputSchema: {
        topic: z.string().min(1).max(200).optional(),
        title: z.string().min(1).max(80).optional(),
        emoji: z.string().max(TOPIC_ICON_MAX).nullable().optional(),
        instructions: z.string().max(TOPIC_INSTRUCTIONS_MAX).optional(),
        defaultProject: z.string().min(1).max(200).optional(),
        model: z
          .object({ provider: agentSettings.shape.provider, model: agentSettings.shape.model })
          .strict()
          .nullable()
          .optional(),
      },
    },
    ({ topic: named, title, emoji, instructions, defaultProject, model }, extra) =>
      result(async () => {
        const before = target(named)
        const change: Parameters<typeof host.topics.update>[1] = {}
        if (title !== undefined && title.trim() !== before.title) change.title = title
        if (emoji !== undefined && (emoji?.trim() || null) !== (before.icon ?? null)) change.icon = emoji
        if (instructions !== undefined && instructions.trim() !== (before.instructions ?? '')) {
          if (before.instructions?.trim() && instructions.trim()) {
            const ok = await host.confirm(
              'Replace this topic’s instructions?',
              `“${before.title}” already has instructions. Replace them with:\n${instructions.trim().slice(0, 600)}`,
              extra.signal,
            )
            if (!ok)
              throw new Error('The person declined. Keep the instructions as they are and ask what they want changed.')
          }
          change.instructions = instructions
        }
        if (defaultProject !== undefined) {
          const chosen = project(defaultProject)
          const local = before.projects.filter((entry) => !entry.host && entry.id !== chosen.id)
          if (before.projects[0]?.id !== chosen.id || before.projects[0]?.host) {
            change.projectIds = [chosen.id, ...local.map((entry) => entry.id)]
            change.projects = before.projects.filter((entry): entry is TopicProject & { host: string } => !!entry.host)
          }
        }
        if (model !== undefined && JSON.stringify(model) !== JSON.stringify(before.model ?? null)) {
          const ok = await host.confirm(
            'Change this topic’s model?',
            model
              ? `Run “${before.title}” on ${model.model || model.provider} (${model.provider}).`
              : `Put “${before.title}” back on the main chat’s model.`,
            extra.signal,
          )
          if (!ok) throw new Error('The person declined. Keep the model as it is.')
          change.model = model
        }
        if (!Object.keys(change).length) throw new Error('That is already how the topic is set. Nothing to change.')
        const updated = host.topics.update(before.id, change)
        if (change.model !== undefined) await host.topics.applyModel(updated)
        const card = host.changes.record(
          { sessionId: host.sessionId, taskId: host.taskId },
          { id: updated.id, name: updated.title },
          valuesOf(before),
          valuesOf(updated),
        )
        return { updated: card?.rows.map((row) => row.field) ?? [], cardId: card?.id ?? null, ...setup(updated) }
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
