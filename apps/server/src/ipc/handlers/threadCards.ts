import { z } from 'zod'
import type { AgentSettings, FileContext } from '@ramu/shared/types'
import type { WorkSplitAction } from '@ramu/shared/workCards'
import { hostDisplayName } from '../../remote/hostName'
import { WorkCards } from '../../background/workCards'
import { agentSettings, attachmentIds, fileContext, id } from '../schemas'
import type { RegisterHandlers } from '../types'
import { threadHolds } from '../threadOps'
import { withUsableLogin } from '../../providers/providerBinaries'

const PART = z.string().min(1).max(40)
const splitAction = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('start') }).strict(),
  z.object({ kind: z.literal('start-part'), partId: PART }).strict(),
  z.object({ kind: z.literal('do-here'), partId: PART }).strict(),
  z.object({ kind: z.literal('dismiss'), partId: PART }).strict(),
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
 * The cards of the threads agents start, the threads waiting to start, and the chore steps threads with no project can
 * undo.
 */
export const registerThreadCardHandlers: RegisterHandlers = (ctx) => {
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
        usage: () => ctx.usage.all(),
      })
    : null
  const workCards = () => {
    if (!cards) throw new Error('Update this host to show work cards.')
    return cards
  }
  const ramuThreads = () => {
    if (!threads) throw new Error('Update this host to start threads.')
    return threads
  }
  const splits = () => {
    if (!ctx.workSplits) throw new Error('Update this host to split requests across repositories.')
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
        // One a Stop took out of the line goes back in it first.
        const held = ctx.threads?.startHeld(threadId) ?? false
        const requeued = (ctx.threads?.requeue(threadId) ?? false) || held
        const commands = ctx.commandQueue?.startNow(threadId) ?? false
        // **Resume now** on a thread whose commands stand still under pressure is the same word from the person.
        const resumed = ctx.pauser?.resumeNow(threadId) ?? false
        return { started: (ctx.admission?.startNow(threadId) ?? false) || commands || resumed || requeued }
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
    'threads.stopChildren': {
      args: z.tuple([id]),
      run: (threadId: string) => {
        ctx.workspace.getTask(threadId)
        return ramuThreads().stopChildren(threadId)
      },
    },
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
          .object({
            // Empty only for a message that is its files alone; the thread service refuses one with neither.
            prompt: z.string().trim().max(100_000).optional(),
            settings: agentSettings.optional(),
            attachments: attachmentIds,
          })
          .strict(),
      ]),
      run: async (threadId: string, edit: { prompt?: string; settings?: AgentSettings; attachments?: string[] }) => {
        if (edit.settings) {
          // A login the thread already carried that is off since gives way to one that is on; a login the person picks
          // is checked as it is.
          const carried = ramuThreads().parked(threadId)?.settings
          const settings =
            carried && carried.provider === edit.settings.provider && carried.accountId === edit.settings.accountId
              ? withUsableLogin(edit.settings, threadId)
              : edit.settings
          await ctx.agents.validateSettings(settings)
          return ramuThreads().editParked(threadId, { ...edit, settings }, true)
        }
        return ramuThreads().editParked(threadId, edit, true)
      },
    },
    'threads.queueParked': {
      args: z.tuple([id, z.string().trim().max(100_000), attachmentIds, fileContext]),
      run: async (threadId: string, text: string, files?: string[], context?: FileContext[]) =>
        ramuThreads().queueParked(threadId, await ctx.withContext(ctx.workspace, threadId, text, context), files),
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
    // The person takes over a thread another thread started: it no longer reports there.
    'threads.stopReporting': {
      args: z.tuple([id]),
      run: (threadId: string) => ramuThreads().stopReporting(threadId),
    },
    // Follow in chat: a chat or another thread takes this thread's reports too.
    'threads.follow': {
      args: z.tuple([id, id]),
      run: (threadId: string, followerTaskId: string) => ramuThreads().followThread(threadId, followerTaskId),
    },
    'threads.changeCard': {
      args: z.tuple([id, z.object({ projectId: id.optional(), settings: agentSettings.optional() }).strict()]),
      run: (threadId: string, change: { projectId?: string; settings?: AgentSettings }) =>
        workCards().change(threadId, change),
    },
  }
}
