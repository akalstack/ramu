import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { clipText } from '@ramu/shared/text'
import { DEFAULT_AGENT_SETTINGS, type AgentSettings } from '@ramu/shared/types'
import type { WorkSplitAction } from '@ramu/shared/workCards'
import { hostDisplayName } from '../../remote/hostName'
import { WorkCards } from '../../background/workCards'
import { agentSettings, id } from '../schemas'
import type { RegisterHandlers } from '../types'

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
  z.object({ kind: z.literal('stop'), partId: PART.optional() }).strict(),
  z.object({ kind: z.literal('rebase'), parts: z.tuple([PART, PART]) }).strict(),
  z.object({ kind: z.literal('keep-both'), parts: z.tuple([PART, PART]) }).strict(),
])

/** Ramu's chat on this host, the cards of the threads it starts, and the chore steps its threads can undo. */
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
      })
    : null
  const workCards = () => {
    if (!cards) throw new Error('Update this host to show work cards.')
    return cards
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
      args: z.tuple([id, z.string().trim().min(1).max(100_000)]),
      run: async (projectId: string, prompt: string) => {
        if (!threads) throw new Error('Update this host to start threads from Ramu’s chat.')
        const info = await chat().ensure()
        const session = ctx.agents.list(info.taskId).at(-1)
        const requestId = randomUUID()
        const started = await threads.startForRamu(
          { taskId: info.taskId, sessionId: session?.id ?? null },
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
    'ramuChat.startFresh': {
      args: z.tuple([]),
      run: () => chat().startFresh(),
    },
    'chores.steps': {
      args: z.tuple([id]),
      run: (taskId: string) => {
        ctx.workspace.getTask(taskId)
        return ctx.workspace.trash.steps(taskId)
      },
    },
    'chores.undo': {
      args: z.tuple([z.string().uuid()]),
      run: (stepId: string) => ctx.workspace.trash.undo(stepId),
    },
  }
}
