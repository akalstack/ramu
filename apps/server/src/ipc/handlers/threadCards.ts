import type { DeliveryAction } from '@ramu/shared/ship'
import { z } from 'zod'
import type { AgentSettings } from '@ramu/shared/types'
import type { WorkSplitAction } from '@ramu/shared/workCards'
import { hostDisplayName } from '../../remote/hostName'
import { WorkCards } from '../../background/workCards'
import { agentSettings, id } from '../schemas'
import type { RegisterHandlers } from '../types'
import { threadHolds } from '../threadOps'

const PART = z.string().min(1).max(40)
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
        // **Resume now** on a thread whose commands stand still under pressure is the same word from the person.
        const resumed = ctx.pauser?.resumeNow(threadId) ?? false
        return { started: (ctx.admission?.startNow(threadId) ?? false) || commands || resumed }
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
    // The Delivering card's and the line view's controls; the service checks each against the delivery's state now.
    'threads.deliveryAction': {
      args: z.tuple([
        id,
        z.discriminatedUnion('action', [
          z.object({ action: z.literal('stop') }).strict(),
          z.object({ action: z.literal('retry'), skip: z.literal('checks').optional() }).strict(),
          z.object({ action: z.literal('skip'), skip: z.enum(['ci', 'checks']) }).strict(),
          z.object({ action: z.literal('move'), position: z.number().int().min(1).max(1000) }).strict(),
          z.object({ action: z.literal('revert') }).strict(),
          z.object({ action: z.literal('fix') }).strict(),
          z
            .object({
              action: z.literal('deploy'),
              stage: z.number().int().min(0).max(5),
              do: z.enum(['approve', 'retry', 'rollback', 'skip', 'fix']),
            })
            .strict(),
          z
            .object({
              action: z.literal('checks'),
              choice: z.enum(['skip', 'setup', 'cancel', 'use']),
              always: z.boolean().optional(),
              edited: z
                .array(
                  z
                    .object({
                      repoId: id,
                      checks: z
                        .array(
                          z
                            .string()
                            .trim()
                            .min(1)
                            .max(1000)
                            .regex(/^[^\n\r]+$/),
                        )
                        .max(10),
                    })
                    .strict(),
                )
                .max(20)
                .optional(),
            })
            .strict(),
        ]),
      ]),
      run: async (threadId: string, action: DeliveryAction) => {
        if (!ctx.ship) throw new Error('This host cannot deliver threads.')
        ctx.workspace.getTask(threadId)
        return { place: await ctx.ship.deliveryAction(threadId, action) }
      },
    },
    'threads.deliveryQueues': {
      args: z.tuple([]),
      run: () => ctx.ship?.deliveryQueues() ?? [],
    },
    // Deploy stages under way after landing, and those that finished within the hour, for the line's view.
    'threads.deployStages': {
      args: z.tuple([]),
      run: () => ctx.deploys?.views() ?? [],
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
        return ramuThreads().editParked(threadId, edit, true)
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
    // The person cancels a follow-up a thread waits on.
    'threads.cancelFollowUp': {
      args: z.tuple([z.string().uuid()]),
      run: (followUpId: string) => ({ cancelled: ramuThreads().followUps.cancel(followUpId) }),
    },
    'threads.changeCard': {
      args: z.tuple([id, z.object({ projectId: id.optional(), settings: agentSettings.optional() }).strict()]),
      run: (threadId: string, change: { projectId?: string; settings?: AgentSettings }) =>
        workCards().change(threadId, change),
    },
  }
}
