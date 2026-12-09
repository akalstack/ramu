import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { clipText } from '@ramu/shared/text'
import {
  DEFAULT_AGENT_SETTINGS,
  TOPIC_ICON_MAX,
  TOPIC_INSTRUCTIONS_MAX,
  type AgentSettings,
  type TopicModel,
  type TopicLayout,
  type TopicProject,
} from '@ramu/shared/types'
import type { WorkSplitAction } from '@ramu/shared/workCards'
import { hostDisplayName } from '../../remote/hostName'
import { WorkCards } from '../../background/workCards'
import { TOPIC_PROJECTS_MAX } from '../../background/ramuTopics'
import { agentSettings, id } from '../schemas'
import type { RegisterHandlers } from '../types'
import { threadHolds } from '../threadOps'
import { filesMade } from '../../background/chatFiles'
import { ramuFolder } from '../../workspace/ramuFolder'

const PART = z.string().min(1).max(40)
const topicProject = z
  .object({ id: z.string().max(200), name: z.string().min(1).max(200), host: z.string().min(1).max(200) })
  .strict()
const topicModel = z.object({ provider: agentSettings.shape.provider, model: agentSettings.shape.model }).strict()
/** Which thread **Start this as a thread** started, so the offer shows it instead of starting another. */
const offerKey = (offerId: string) => `thread-offer:${offerId}`
const splitAction = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('start') }).strict(),
  z
    .object({
      kind: z.literal('edit'),
      partId: PART,
      projectId: id.optional(),
      job: z.string().min(1).max(200).optional(),
      prompt: z.string().min(1).max(100_000).optional(),
    })
    .strict(),
  z.object({ kind: z.literal('remove'), partId: PART }).strict(),
  z.object({ kind: z.literal('reply'), partId: PART }).strict(),
  z.object({ kind: z.literal('start-anyway'), partId: PART }).strict(),
  z.object({ kind: z.literal('wait-for'), partId: PART }).strict(),
  z.object({ kind: z.literal('stop'), partId: PART.optional() }).strict(),
  z.object({ kind: z.literal('rebase'), parts: z.tuple([PART, PART]) }).strict(),
  z.object({ kind: z.literal('keep-both'), parts: z.tuple([PART, PART]) }).strict(),
])

/**
 * Ramu's chat on this host and its topics, the cards of the threads they start, **Start this as a thread**, and the chore
 * steps their threads can undo.
 */
export const registerRamuChatHandlers: RegisterHandlers = (ctx) => {
  const chat = () => {
    if (!ctx.ramuChat) throw new Error('Update this host to use Ramu’s chat.')
    return ctx.ramuChat
  }
  const threads = ctx.threads
  const cards = threads
    ? new WorkCards({
        workspace: ctx.workspace,
        agents: ctx.agents,
        reviews: ctx.reviews,
        threads,
        identity: (projectId) => ctx.identities?.forProject(projectId) ?? null,
        routineName: (routineId) => ctx.routines.find(routineId)?.name ?? '',
        pullRequest: (task) => ctx.pullRequestIndex?.forTask(task) ?? null,
        hostName: hostDisplayName,
        hold: (taskId) => threadHolds(ctx)(taskId),
      })
    : null
  const workCards = () => {
    if (!cards) throw new Error('Update this host to show work cards.')
    return cards
  }
  const topics = () => {
    if (!ctx.ramuTopics) throw new Error('Update this host to use topics.')
    return ctx.ramuTopics
  }
  const ramuThreads = () => {
    if (!threads) throw new Error('Update this host to start threads from Ramu’s chat.')
    return threads
  }
  const splits = () => {
    if (!ctx.workSplits) throw new Error('Update this host to split requests across projects.')
    return ctx.workSplits
  }
  return {
    'threads.card': {
      args: z.tuple([id]),
      run: (threadId: string) => workCards().read(threadId),
    },
    'threads.split': {
      args: z.tuple([id]),
      run: (splitId: string) => splits().read(splitId),
    },
    'threads.splitAction': {
      args: z.tuple([id, splitAction]),
      run: (splitId: string, action: WorkSplitAction) => splits().act(splitId, action),
    },
    // Start now: a start, or heavy commands, waiting for room on this host go ahead at once, whatever its pressure.
    'threads.startNow': {
      args: z.tuple([id]),
      run: (threadId: string) => {
        ctx.workspace.getTask(threadId)
        const commands = ctx.commandQueue?.startNow(threadId) ?? false
        return { started: (ctx.admission?.startNow(threadId) ?? false) || commands }
      },
    },
    // Deliver in the thread's header: along the project's committed deliver mode, or the one the person picked.
    'threads.deliver': {
      args: z.tuple([id, z.enum(['pr', 'merge', 'push']).optional()]),
      run: async (threadId: string, mode?: 'pr' | 'merge' | 'push') => {
        if (!ctx.ship) throw new Error('This host cannot deliver threads.')
        return ctx.ship.deliver(threadId, mode)
      },
    },
    // Take over from the board: the thread's own turn stops, so the person writes the next message.
    'threads.takeOver': {
      args: z.tuple([id]),
      run: async (threadId: string) => {
        ctx.workspace.getTask(threadId)
        const main = ctx.agents
          .list(threadId)
          .filter((session) => !session.parentId)
          .at(-1)
        if (!main || !['starting', 'running'].includes(main.state)) return { stopped: false }
        ctx.pullRequestWatches?.stopForSession(main.id)
        await ctx.agents.interrupt(main.id)
        return { stopped: true }
      },
    },
    // Stop and Undo on the card of threads an agent started by itself.
    'threads.stopStarted': {
      args: z.tuple([z.array(id).min(1).max(8), z.boolean()]),
      run: (threadIds: string[], undo: boolean) => ramuThreads().stopStarted(threadIds, undo),
    },
    // A parked thread (waiting for room or for the thread it starts after): its brief, settings and messages.
    'threads.parked': {
      args: z.tuple([id]),
      run: (threadId: string) => ramuThreads().parked(threadId),
    },
    'threads.editParked': {
      args: z.tuple([
        id,
        z
          .object({ prompt: z.string().trim().min(1).max(100_000).optional(), settings: agentSettings.optional() })
          .strict(),
      ]),
      run: async (threadId: string, edit: { prompt?: string; settings?: AgentSettings }) => {
        if (edit.settings) await ctx.agents.validateSettings(edit.settings)
        return ramuThreads().editParked(threadId, edit)
      },
    },
    'threads.queueParked': {
      args: z.tuple([id, z.string().trim().min(1).max(100_000)]),
      run: (threadId: string, text: string) => ramuThreads().queueParked(threadId, text),
    },
    'threads.unqueueParked': {
      args: z.tuple([id, z.number().int().min(0).max(1000)]),
      run: (threadId: string, index: number) => ramuThreads().unqueueParked(threadId, index),
    },
    'threads.moveParked': {
      args: z.tuple([id, z.enum(['up', 'front'])]),
      run: (threadId: string, to: 'up' | 'front') => ({ moved: ramuThreads().moveParked(threadId, to) }),
    },
    'threads.unfollow': {
      args: z.tuple([id, id.optional()]),
      run: (threadId: string, followerTaskId?: string) => ramuThreads().unfollow(threadId, followerTaskId),
    },
    // The person cancels a follow-up their chat, a topic or a thread waits on.
    'threads.cancelFollowUp': {
      args: z.tuple([z.string().uuid()]),
      run: (followUpId: string) => ({ cancelled: ramuThreads().followUps.cancel(followUpId) }),
    },
    'threads.changeCard': {
      args: z.tuple([id, z.object({ projectId: id.optional(), settings: agentSettings.optional() }).strict()]),
      run: (threadId: string, change: { projectId?: string; settings?: AgentSettings }) =>
        workCards().change(threadId, change),
    },
    'ramuChat.get': {
      args: z.tuple([]),
      run: () => chat().ensure(),
    },
    'ramuChat.startThread': {
      args: z.tuple([id, z.string().trim().min(1).max(100_000), id.optional()]),
      run: async (projectId: string, prompt: string, topicId?: string) => {
        if (!threads) throw new Error('Update this host to start threads from Ramu’s chat.')
        // From a topic's tab the thread is that topic's, so its card shows there and the project joins the topic.
        const topic = topicId ? topics().open(topicId) : null
        if (topicId && !topic) throw new Error('That topic is closed.')
        const chatTaskId = topic?.taskId ?? (await chat().ensure()).taskId
        const session = ctx.agents.list(chatTaskId).at(-1)
        const requestId = randomUUID()
        const started = await threads.startForRamu(
          { taskId: chatTaskId, sessionId: session?.id ?? null },
          // A subject of its own: the person picked the project, so this never continues an earlier thread.
          {
            projectId,
            title: clipText(prompt.split('\n')[0]!.trim(), 60),
            prompt,
            subject: `direct:${requestId}`,
            requestId,
          },
          session?.settings ?? DEFAULT_AGENT_SETTINGS,
        )
        return { taskId: started.taskId, sessionId: started.sessionId }
      },
    },
    'ramuChat.rename': {
      args: z.tuple([z.string().trim().max(80)]),
      run: (name: string) => {
        if (!ctx.renameMainChat) throw new Error('Update this host to rename Ramu’s chat.')
        ctx.renameMainChat(name)
      },
    },
    'ramuChat.startFresh': {
      // A topic's own chat starts fresh the same way; without one, the main chat does.
      args: z.tuple([id.optional()]),
      run: (taskId?: string) => chat().startFresh(taskId),
    },
    // Clear and its Undo: for a topic's own chat given its thread, else the main chat.
    'ramuChat.clear': {
      args: z.tuple([id.optional()]),
      run: (taskId?: string) => chat().clear(taskId),
    },
    'ramuChat.undoClear': {
      args: z.tuple([id.optional()]),
      run: (taskId?: string) => chat().undoClear(taskId),
    },
    'ramuChat.topics': {
      args: z.tuple([]),
      run: () => ctx.ramuTopics?.list() ?? [],
    },
    'ramuChat.topicCreate': {
      args: z.tuple([
        z
          .object({
            title: z.string().min(1).max(80),
            projectIds: z.array(id).max(TOPIC_PROJECTS_MAX).optional(),
            threadIds: z.array(id).max(200).optional(),
            instructions: z.string().max(TOPIC_INSTRUCTIONS_MAX).optional(),
          })
          .strict(),
      ]),
      run: (input: { title: string; projectIds?: string[]; threadIds?: string[]; instructions?: string }) =>
        topics().create(input),
    },
    'ramuChat.topicChangeCard': {
      args: z.tuple([id]),
      run: (cardId: string) => ctx.topicChanges?.get(cardId) ?? null,
    },
    'ramuChat.topicChangeUndo': {
      args: z.tuple([id]),
      run: (cardId: string) => {
        if (!ctx.topicChanges) throw new Error('Update this host to use topics.')
        return ctx.topicChanges.undo(cardId)
      },
    },
    'ramuChat.topicUpdate': {
      args: z.tuple([
        id,
        z
          .object({
            title: z.string().min(1).max(80).optional(),
            projectIds: z.array(id).max(TOPIC_PROJECTS_MAX).optional(),
            projects: z.array(topicProject).max(TOPIC_PROJECTS_MAX).optional(),
            instructions: z.string().max(TOPIC_INSTRUCTIONS_MAX).optional(),
            icon: z.string().max(TOPIC_ICON_MAX).nullable().optional(),
            model: topicModel.nullable().optional(),
          })
          .strict(),
      ]),
      run: (
        topicId: string,
        change: {
          title?: string
          projectIds?: string[]
          projects?: TopicProject[]
          instructions?: string
          icon?: string | null
          model?: TopicModel | null
        },
      ) => {
        const topic = topics().update(topicId, change)
        return change.model === undefined
          ? topic
          : topics()
              .applyModel(topic)
              .then(() => topic)
      },
    },
    'ramuChat.topicFromMessage': {
      args: z.tuple([id, z.number().int().min(1), z.string().trim().min(1).max(80)]),
      run: (sessionId: string, seq: number, title: string) => topics().fromMessage(sessionId, seq, title),
    },
    'ramuChat.topicClose': {
      args: z.tuple([id]),
      run: (topicId: string) => topics().close(topicId),
    },
    'ramuChat.topicReopen': {
      args: z.tuple([id]),
      run: (topicId: string) => topics().reopen(topicId),
    },
    'ramuChat.topicMove': {
      args: z.tuple([z.array(id).min(1).max(200), id.nullable()]),
      run: (taskIds: string[], topicId: string | null) => topics().move(taskIds, topicId),
    },
    'ramuChat.linkThread': {
      args: z.tuple([id, id.nullable()]),
      run: (taskId: string, topicId: string | null) => topics().link(taskId, topicId),
    },
    'ramuChat.topicFolders': {
      args: z.tuple([]),
      run: () => ctx.ramuTopics?.folders() ?? [],
    },
    'ramuChat.folderCreate': {
      args: z.tuple([z.string().trim().min(1).max(80), z.array(id).max(200).optional()]),
      run: (title: string, topicIds?: string[]) => topics().createFolder(title, topicIds),
    },
    'ramuChat.folderRename': {
      args: z.tuple([id, z.string().trim().min(1).max(80)]),
      run: (folderId: string, title: string) => topics().renameFolder(folderId, title),
    },
    'ramuChat.folderDelete': {
      args: z.tuple([id]),
      run: (folderId: string) => topics().deleteFolder(folderId),
    },
    'ramuChat.topicArrange': {
      args: z.tuple([
        z
          .object({
            folderIds: z.array(id).max(200),
            topics: z.array(z.object({ id, folderId: id.nullable() }).strict()).max(500),
          })
          .strict(),
      ]),
      run: (layout: TopicLayout) => topics().arrange(layout),
    },
    'ramuChat.topicBind': {
      args: z.tuple([
        z
          .object({
            channelId: z.string().min(1).max(100),
            conversationId: z.string().min(1).max(200),
            thread: z.string().max(200),
          })
          .strict(),
        id.nullable(),
      ]),
      run: (binding: { channelId: string; conversationId: string; thread: string }, topicId: string | null) =>
        topics().rebind(binding, topicId),
    },
    'ramuChat.startOffered': {
      args: z.tuple([id, z.string().uuid()]),
      run: async (sessionId: string, offerId: string) => {
        const session = ctx.agents.get(sessionId)
        const chat = ctx.workspace.getTask(session.taskId)
        if (chat.kind !== 'ramu-chat') throw new Error('Only Ramu’s chat offers to start a thread.')
        const offer = ctx.agents
          .eventsOfKinds(sessionId, ['thread-offer'])
          .find((event) => event.kind === 'thread-offer' && event.offerId === offerId)
        if (offer?.kind !== 'thread-offer') throw new Error('That offer is not in this chat.')
        const started = await ramuThreads().startOffered(
          { taskId: chat.id, sessionId },
          {
            prompt: offer.prompt,
            requestId: `thread-offer:${offerId}`,
            ...(offer.projectId ? { projectId: offer.projectId } : {}),
          },
          session.settings,
        )
        ctx.workspace.setAppState(offerKey(offerId), started.taskId)
        return started
      },
    },
    'ramuChat.offerState': {
      args: z.tuple([z.string().uuid()]),
      run: (offerId: string) => ({ taskId: ctx.workspace.getAppState<string | null>(offerKey(offerId), null) }),
    },
    'chores.steps': {
      args: z.tuple([id]),
      run: (taskId: string) => {
        ctx.workspace.getTask(taskId)
        return ctx.workspace.trash.steps(taskId)
      },
    },
    'chores.made': {
      args: z.tuple([id]),
      run: (taskId: string) => {
        if (!ctx.workspace.sharesRamuFolder(taskId)) return []
        const events = ctx.agents.list(taskId).flatMap((session) => ctx.agents.events(session.id))
        return filesMade(events, ramuFolder())
      },
    },
    'chores.undo': {
      args: z.tuple([z.string().uuid()]),
      run: (stepId: string) => ctx.workspace.trash.undo(stepId),
    },
  }
}
