import { z } from 'zod'
import { ADMINISTER_REFUSAL } from '@ramu/shared/devicePermissions'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

/**
 * A project's production database, which the migrations a production deploy runs first are run against. Agents reach
 * platforms through their MCP servers or CLIs, so nothing here names one or calls one.
 */
export const registerDeployHandlers: RegisterHandlers = (ctx) => {
  const need = <T>(service: T | undefined): T => {
    if (!service) throw new Error('Update this host for deploys.')
    return service
  }
  const administrate = () => {
    if (ctx.host.canAdministerIntegrations?.() !== true) throw new Error(ADMINISTER_REFUSAL)
  }
  const project = (projectId: string) => {
    const found = ctx.workspace.listProjects().find((entry) => entry.id === projectId)
    if (!found) throw new Error('That project is not on this host.')
    return found.id
  }
  return {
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
  }
}
