import { readdir } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import { ADMINISTER_REFUSAL } from '@ramu/shared/devicePermissions'
import { PLUGIN_NAME } from '@ramu/shared/plugins'
import { BUILT_IN_ROUTINE_TEMPLATES, type RoutineTemplate } from '@ramu/shared/routineTemplates'
import type { PluginService } from '../../plugins/service'
import type { RegisterHandlers } from '../types'

const id = z.uuid()

/**
 * Plugins: listing and reviews are readable by paired devices; installing, updating and removing stay with who may
 * administer integrations, as connectors do.
 */
export const registerPluginHandlers: RegisterHandlers = (ctx) => {
  const service = (): PluginService => {
    if (!ctx.plugins) throw new Error('Update this host for plugins')
    return ctx.plugins
  }
  const admin = () => {
    if (ctx.host.canAdministerIntegrations?.() !== true) throw new Error(ADMINISTER_REFUSAL)
    return service()
  }
  // Plugins and the connectors they add share one channel: Customize reads both lists again on it.
  const changed = () => ctx.host.send('connectors:changed', null)
  const after = <T>(value: T) => {
    changed()
    return value
  }
  /** The file names at the root of a project's repositories, for the plugins they point to. */
  const rootFiles = async (projectId: string) => {
    const roots = ctx.workspace.listRepositories(projectId).map((repo) => repo.root)
    const names = await Promise.all(roots.map((root) => readdir(root).catch(() => [] as string[])))
    return [...new Set(names.flat())]
  }
  return {
    // `plugins.list` and `plugins.setEnabled` stay as released phones call them (an empty list, a connector's switch).
    'plugins.installed': { args: z.tuple([]), run: () => service().list() },
    'plugins.listings': {
      args: z.tuple([z.boolean().optional()]),
      run: (fresh?: boolean) => service().listings(fresh === true),
    },
    'plugins.review': { args: z.tuple([z.string().regex(PLUGIN_NAME)]), run: (name: string) => admin().review(name) },
    'plugins.reviewUpdate': { args: z.tuple([id]), run: (pluginId: string) => admin().reviewUpdate(pluginId) },
    'plugins.cancel': { args: z.tuple([id]), run: (reviewId: string) => admin().cancel(reviewId) },
    'plugins.confirm': {
      args: z.tuple([id, z.object({ community: z.boolean().optional() }).strict().optional()]),
      run: async (reviewId: string, options?: { community?: boolean }) =>
        after(await admin().confirm(reviewId, options ?? {})),
    },
    'plugins.uninstall': {
      args: z.tuple([id]),
      run: async (pluginId: string) => after(await admin().uninstall(pluginId)),
    },
    'plugins.turnOn': {
      args: z.tuple([id, z.boolean()]),
      run: (pluginId: string, enabled: boolean) => after(admin().setEnabled(pluginId, enabled)),
    },
    'plugins.setProjectEnabled': {
      args: z.tuple([id, z.string().min(1).max(100), z.boolean()]),
      run: (pluginId: string, projectId: string, enabled: boolean) => {
        const plugins = admin()
        if (!ctx.workspace.listProjects().some((project) => project.id === projectId))
          throw new Error('That project is not on this host.')
        return after(plugins.setProjectEnabled(pluginId, projectId, enabled))
      },
    },
    'plugins.setAutoUpdate': {
      args: z.tuple([id, z.boolean()]),
      run: (pluginId: string, on: boolean) => after(admin().setAutoUpdate(pluginId, on)),
    },
    'plugins.checkUpdates': { args: z.tuple([]), run: async () => after(await admin().checkUpdates()) },
    // `ramu plugin dev <folder>`: links a folder on this host while building a plugin.
    'plugins.dev': {
      args: z.tuple([z.string().min(1).max(1000).refine(isAbsolute, 'An absolute folder on the host')]),
      run: async (folder: string) => after(await admin().dev(folder)),
    },
    // Plugins a project's files point to, for Browse's suggestions; each is offered once per project.
    'plugins.suggestions': {
      args: z.tuple([z.string().min(1).max(100)]),
      run: async (projectId: string) => {
        if (!ctx.workspace.listProjects().some((project) => project.id === projectId))
          throw new Error('That project is not on this host.')
        return (await service().suggestFor(projectId, await rootFiles(projectId))).map((entry) => ({
          ...entry.listing,
          file: entry.file,
        }))
      },
    },
    'plugins.dismissSuggestion': {
      args: z.tuple([z.string().min(1).max(100), z.string().regex(PLUGIN_NAME)]),
      run: (projectId: string, name: string) => service().markOffered(projectId, name),
    },
    // Routine templates from Ramu and from enabled plugins, added from Routines in one click.
    'routines.templates': {
      args: z.tuple([]),
      run: (): RoutineTemplate[] => [
        ...BUILT_IN_ROUTINE_TEMPLATES,
        ...(ctx.plugins?.routineTemplates() ?? []).map(({ plugin, trust, template }) => ({
          id: `${plugin}/${template.id}`,
          name: template.name,
          description: template.description,
          prompt: template.prompt,
          rule: template.schedule,
          readOnly: template.readOnly,
          connectors: template.connectors,
          from: { kind: 'plugin' as const, name: plugin, trust },
        })),
      ],
    },
  }
}
