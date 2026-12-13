import { z } from 'zod'
import { ADMINISTER_REFUSAL } from '@ramu/shared/devicePermissions'
import { appVariables } from '../../workspace/deploy/appVariables'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

const liveAddress = z
  .string()
  .trim()
  .max(2000)
  .url()
  .refine((value) => /^https?:\/\//i.test(value), 'Give an http or https address.')

/**
 * A project's Live card and the settings on its menu: the latest deploy as the Git host reports it, the live address
 * watch and its incident, the production database migrations run against, and an app published from this computer.
 * Agents reach platforms through their MCP servers or CLIs, so nothing here names one or calls one.
 */
export const registerDeployHandlers: RegisterHandlers = (ctx) => {
  const need = <T>(service: T | undefined): T => {
    if (!service) throw new Error('Update this host for deploys.')
    return service
  }
  // An app published from this computer gets only the saved variables its code reads, never every saved one.
  void ctx.localApps?.start(async (root) => {
    const names = new Set(await appVariables(root))
    let saved: Record<string, string> = {}
    try {
      const status = ctx.environment.status(true)
      if (status.state !== 'unavailable')
        saved = Object.fromEntries((status.values?.global ?? []).map((variable) => [variable.key, variable.value]))
    } catch {
      // A locked credential store starts the app without them.
    }
    return Object.fromEntries(Object.entries(saved).filter(([name]) => names.has(name)))
  })
  const administrate = () => {
    if (ctx.host.canAdministerIntegrations?.() !== true) throw new Error(ADMINISTER_REFUSAL)
  }
  const project = (projectId: string) => {
    const found = ctx.workspace.listProjects().find((entry) => entry.id === projectId)
    if (!found) throw new Error('That project is not on this host.')
    return found.id
  }
  /** A change to what a Live card shows, so the next reading of every card is made after it. */
  const changes = <T>(change: T): T => {
    const forget = () => ctx.liveCards?.forget()
    if (!(change instanceof Promise)) {
      forget()
      return change
    }
    return change.finally(forget) as T
  }
  const repositoryOf = (projectId: string, repoId: string) => {
    const repository = ctx.workspace.getRepository(repoId)
    if (repository.projectId !== project(projectId)) throw new Error('Choose a repository of this project.')
    return repository
  }
  return {
    'deploy.card': {
      args: z.tuple([id]),
      run: (projectId: string) => need(ctx.liveCards).card(project(projectId), true),
    },
    'deploy.cards': {
      args: z.tuple([]),
      run: () => need(ctx.liveCards).cards(),
    },
    'deploy.fixIncident': {
      args: z.tuple([id]),
      run: (projectId: string) => need(ctx.liveCards).fix(project(projectId)),
    },
    'deploy.checkDaily': {
      args: z.tuple([id]),
      run: (projectId: string) => need(ctx.liveCards).checkDaily(project(projectId)),
    },
    'deploy.migrations': {
      args: z.tuple([id]),
      run: (projectId: string) => need(ctx.migrations).plan(project(projectId)),
    },
    /** Saves (or with null forgets) the production database address; write-only, never read back. */
    'deploy.setProductionDatabase': {
      args: z.tuple([id, z.string().trim().url().max(2000).nullable()]),
      run: (projectId: string, address: string | null) => {
        administrate()
        const migrations = need(ctx.migrations)
        return address ? migrations.save(project(projectId), address) : migrations.remove(project(projectId))
      },
    },
    'deploy.uptime': {
      args: z.tuple([id]),
      run: (projectId: string) => need(ctx.uptime).status(project(projectId)),
    },
    'deploy.setUptime': {
      args: z.tuple([id, z.boolean()]),
      run: (projectId: string, enabled: boolean) => changes(need(ctx.uptime).setEnabled(project(projectId), enabled)),
    },
    'deploy.setLiveAddress': {
      args: z.tuple([id, liveAddress.nullable()]),
      run: (projectId: string, address: string | null) =>
        changes(need(ctx.uptime).setAddress(project(projectId), address)),
    },
    'deploy.localStatus': {
      args: z.tuple([id]),
      run: (projectId: string) => need(ctx.localApps).status(project(projectId)),
    },
    'deploy.localPublish': {
      args: z.tuple([id, id, z.enum(['container', 'process']).optional()]),
      run: (projectId: string, repoId: string, mode?: 'container' | 'process') =>
        changes(need(ctx.localApps).publish(project(projectId), repositoryOf(projectId, repoId).root, mode)),
    },
    'deploy.localAddress': {
      args: z.tuple([id, z.string().trim().min(3).max(253), z.string().trim().min(20).max(400)]),
      run: (projectId: string, hostname: string, token: string) => {
        administrate()
        return changes(need(ctx.localApps).setLasting(project(projectId), { hostname, token }))
      },
    },
    'deploy.removeLocalAddress': {
      args: z.tuple([id]),
      run: (projectId: string) => {
        administrate()
        return changes(need(ctx.localApps).removeLasting(project(projectId)))
      },
    },
    'deploy.localStop': {
      args: z.tuple([id]),
      run: (projectId: string) => changes(need(ctx.localApps).stop(project(projectId))),
    },
  }
}
