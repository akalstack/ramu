import { z } from 'zod'
import type { RoutineInput } from '@ramu/shared/types'
import { routineSchema, ruleSchema, previewOccurrences } from '../../background/routines'
import { WebhookSetup } from '../../background/webhookSetup'
import { projectCheckRepositories } from '../../background/checkTriggers'
import { commitBranchInfo } from '../../workspace/git'
import { id } from '../schemas'
import { cursorArg, limitArg } from '../../paging'
import type { RegisterHandlers } from '../types'

/** Routines. */
export const registerRoutineHandlers: RegisterHandlers = ({
  routines,
  workspace,
  routineFailover,
  connectorTriggers,
}) => {
  const failover = () => {
    if (!routineFailover) throw new Error('Moving routines between hosts is not available here.')
    return routineFailover
  }
  const setup = new WebhookSetup(routines, workspace)
  return {
    'routines.list': { args: z.tuple([]), run: () => routines.list() },
    'routines.ofThreads': {
      args: z.tuple([z.array(id).max(5000)]),
      run: (taskIds: string[]) => routines.ofThreads(taskIds),
    },
    'routines.save': {
      args: z.tuple([routineSchema, id.optional()]),
      run: async (input: RoutineInput, routineId?: string) => {
        const saved = routines.save(input, routineId)
        // An edit can change which events matter; a repository webhook Ramu made follows it.
        if (routineId) await setup.refresh(saved.id).catch(() => {})
        return routines.get(saved.id)
      },
    },
    'routines.pause': {
      args: z.tuple([id, z.boolean()]),
      run: (routineId: string, paused: boolean) => routines.pause(routineId, paused),
    },
    'routines.estimate': {
      args: z.tuple([routineSchema, id.optional()]),
      run: (input: RoutineInput, routineId?: string) => routines.estimate(input, routineId),
    },
    // Which connector triggers this host can start routines from, so the editor offers Set up for the rest.
    'routines.triggers': {
      args: z.tuple([]),
      run: async () => (connectorTriggers ? await connectorTriggers.states() : null),
    },
    'routines.moveNext': {
      args: z.tuple([
        id,
        z
          .number()
          .int()
          .refine((at) => at <= Date.now() + 366 * 24 * 60 * 60_000),
      ]),
      run: (routineId: string, at: number) => routines.moveNext(routineId, at),
    },
    'routines.markDone': {
      args: z.tuple([id]),
      run: (routineId: string) => routines.markDone(routineId),
    },
    'routines.snooze': {
      // Up to a year ahead: snoozing further is pausing.
      args: z.tuple([
        id,
        z
          .number()
          .int()
          .refine((until) => until <= Date.now() + 366 * 24 * 60 * 60_000),
      ]),
      run: (routineId: string, until: number) => routines.snooze(routineId, until),
    },
    'routines.delete': {
      args: z.tuple([id]),
      run: async (routineId: string) => {
        await setup.beforeDelete(routineId)
        routines.delete(routineId)
      },
    },
    'routines.runNow': { args: z.tuple([id]), run: (routineId: string) => routines.runNow(routineId) },
    'routines.runs': { args: z.tuple([id.optional()]), run: (routineId?: string) => routines.runs(routineId) },
    'routines.runsPage': {
      args: z.tuple([id, cursorArg, limitArg]),
      run: (routineId: string, cursor: string | null, limit: number) => routines.runsPage(routineId, cursor, limit),
    },
    'routines.preview': {
      args: z.tuple([ruleSchema, z.string()]),
      run: (rule: Parameters<typeof previewOccurrences>[0], zone: string) => {
        if (!routineSchema.shape.timezone.safeParse(zone).success) throw new Error('Unknown timezone')
        return previewOccurrences(rule, zone, Date.now())
      },
    },
    'routines.deliveries': { args: z.tuple([id]), run: (routineId: string) => routines.deliveries(routineId) },
    'routines.replay': {
      args: z.tuple([id, id]),
      run: (routineId: string, deliveryId: string) => routines.replay(routineId, deliveryId),
    },
    'routines.sendTest': { args: z.tuple([id]), run: (routineId: string) => routines.sendTest(routineId) },
    'routines.webhook': { args: z.tuple([id]), run: (routineId: string) => routines.webhook(routineId) },
    'routines.rotateWebhook': {
      args: z.tuple([id]),
      run: async (routineId: string) => {
        routines.rotateWebhook(routineId)
        await setup.refresh(routineId)
        return routines.get(routineId)
      },
    },
    'routines.githubRepos': { args: z.tuple([id]), run: (routineId: string) => setup.githubRepos(routineId) },
    'routines.projectGithubRepos': {
      args: z.tuple([id]),
      run: (projectId: string) => setup.projectRepos(projectId),
    },
    // What a "Check failed" trigger can watch, with each default branch for the editor to prefill.
    'routines.checkRepos': {
      args: z.tuple([id]),
      run: async (projectId: string) =>
        Promise.all(
          (await projectCheckRepositories(workspace, projectId)).map(async (repo) => ({
            repo: repo.repo,
            host: repo.host,
            defaultBranch: (await commitBranchInfo(repo.root).catch(() => null))?.defaultBranch ?? null,
          })),
        ),
    },
    'routines.connectGithub': {
      args: z.tuple([id, id]),
      run: (routineId: string, repoId: string) => setup.connectGithub(routineId, repoId),
    },
    'routines.setWebhookSecret': {
      args: z.tuple([id, z.string().trim().min(8).max(500).nullable()]),
      run: (routineId: string, secret: string | null) => routines.setWebhookSecret(routineId, secret),
    },
    'routines.failover': { args: z.tuple([]), run: () => failover().status() },
    'routines.move': {
      args: z.tuple([id, id]),
      run: async (routineId: string, linkId: string) => await failover().move(routineId, linkId),
    },
    'routines.moveBack': {
      args: z.tuple([id]),
      run: async (routineId: string) => await failover().moveBack(routineId),
    },
    'routines.answerChatOffer': {
      args: z.tuple([id, z.boolean()]),
      run: (routineId: string, accept: boolean) => routines.answerChatOffer(routineId, accept),
    },
    'routines.dismissMoved': { args: z.tuple([id]), run: (routineId: string) => routines.dismissMoved(routineId) },
    // Apps released with daily recaps still ask for them on every overview; an empty answer keeps theirs working.
    'recaps.get': {
      args: z.tuple([]),
      run: () => ({ items: [], generatedAt: null, generating: false as const, error: null }),
    },
  }
}
