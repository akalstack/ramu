import { assertAdminister } from '../administer'
import { readdir } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import { PLUGIN_NAME } from '@ramu/shared/plugins'
import {
  claudeCodeArgs,
  claudeCodeName,
  type ClaudeCodeAction,
  type ClaudeCodePlugins,
} from '@ramu/shared/claudeCodePlugins'
import { claudeConfigHome } from '../../providers/adapters/claude-code'
import { providerAccountId, providerBinary, providerEnvironment } from '../../providers/providerBinaries'
import {
  claudeCodeFacts,
  claudeCodeFolder,
  claudeCodeOrigins,
  claudeCodeRemoval,
  readClaudeCodePlugins,
  runClaudeCode,
} from '../../plugins/claudeCode'
import { BUILT_IN_ROUTINE_TEMPLATES, type RoutineTemplate } from '@ramu/shared/routineTemplates'
import type { PluginService } from '../../plugins/service'
import type { RegisterHandlers } from '../types'

const id = z.uuid()

/**
 * Plugins: listing and reviews are readable by paired devices; installing, updating and removing stay with who may
 * administer integrations, as connectors do.
 */
export const registerPluginHandlers: RegisterHandlers = (ctx) => {
  /** The environment of the login Claude Code runs on here, so its plugins are that login's own. */
  const claudeLogin = () => {
    const config = ctx.loadPreferences().providerBinaries ?? {}
    const accountId = providerAccountId('claude-code')
    return { config, accountId, env: providerEnvironment('claude-code', config, accountId) }
  }
  const claudeAction = z.object({ kind: z.literal('install'), id: z.string().min(1).max(200) }).strict()
  const claudeId = z.string().min(3).max(200)
  /** The folder Claude Code keeps a plugin in for this login, or why Ramu cannot use it. */
  const claudeInstall = async (pluginId: string) => {
    const { env } = claudeLogin()
    const config = env.CLAUDE_CONFIG_DIR || claudeConfigHome(env)
    const folder = await claudeCodeFolder(config, pluginId)
    if (!folder) throw new Error('Claude Code has no such plugin installed on this host.')
    return { folder, ...(await claudeCodeFacts(config, pluginId)) }
  }
  /** Ramu's list, with the origin of each plugin Claude Code has read again, so one added earlier is labelled too. */
  const installed = async () => {
    const plugins = service().list()
    if (!plugins.some((plugin) => plugin.claudeCodeId)) return plugins
    const { env } = claudeLogin()
    const originOf = await claudeCodeOrigins(env.CLAUDE_CONFIG_DIR || claudeConfigHome(env))
    return plugins.map((plugin) => {
      const origin = plugin.claudeCodeId ? originOf(plugin.claudeCodeId) : undefined
      return origin ? { ...plugin, origin } : plugin
    })
  }
  const service = (): PluginService => {
    if (!ctx.plugins) throw new Error('Update this host for plugins')
    return ctx.plugins
  }
  const admin = () => {
    assertAdminister(ctx.host)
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
    'plugins.installed': { args: z.tuple([]), run: installed },
    'plugins.listings': {
      args: z.tuple([z.boolean().optional()]),
      run: (fresh?: boolean) => service().listings(fresh === true),
    },
    // Claude Code's own plugins on this host, shown only where it is installed and signed in.
    'claudePlugins.list': {
      args: z.tuple([]),
      run: async (): Promise<ClaudeCodePlugins> => {
        const empty = { available: false, accountId: 'default', installed: [], marketplaces: [] }
        try {
          const { config, accountId, env } = claudeLogin()
          const status = await ctx.providers.statusOf('claude-code', config)
          if (!status.installed || status.signIn?.[accountId]?.signedIn !== true) return empty
          return {
            available: true,
            ...(await readClaudeCodePlugins(
              env.CLAUDE_CONFIG_DIR || claudeConfigHome(env),
              accountId,
              (pluginId) => ctx.plugins?.mirrorOf(pluginId) ?? null,
            )),
          }
        } catch {
          return empty
        }
      },
    },
    // Runs `claude plugin …` on this host. The person clicked it, with the command in front of them.
    'claudePlugins.run': {
      args: z.tuple([claudeAction]),
      run: async (action: ClaudeCodeAction) => {
        assertAdminister(ctx.host)
        if (!claudeCodeArgs(action)) throw new Error('That is not a plugin Claude Code can add.')
        const { config, env } = claudeLogin()
        const result = await runClaudeCode(providerBinary('claude-code', config), env, action)
        ctx.host.send('connectors:changed', null)
        return result
      },
    },
    // Removes a plugin from Claude Code for this login, and Ramu's copy of it from the other providers. Claude Code goes
    // first, so a command that fails changes nothing; asked again, it skips what is already gone.
    'claudePlugins.remove': {
      args: z.tuple([claudeId]),
      run: async (pluginId: string) => {
        const plugins = admin()
        const { config, env, accountId } = claudeLogin()
        const removal = await claudeCodeRemoval(env.CLAUDE_CONFIG_DIR || claudeConfigHome(env), pluginId)
        const copy = plugins.mirrorOf(pluginId)
        if (removal && !removal.command && !copy)
          throw new Error(
            removal.managed
              ? 'Your organisation added this plugin, so it cannot be removed here.'
              : 'This plugin is installed for a project. Remove it there.',
          )
        try {
          if (removal?.command) {
            await runClaudeCode(providerBinary('claude-code', config), env, { kind: 'uninstall', id: pluginId })
            ctx.agents.claudePluginsChanged(accountId)
          }
          if (copy) await plugins.uninstall(copy.id)
        } finally {
          changed()
        }
      },
    },
    // The permission screen for using a Claude Code plugin on Ramu's other providers; plugins.confirm adds it.
    'claudePlugins.review': {
      args: z.tuple([claudeId]),
      run: async (pluginId: string) => {
        const plugins = admin()
        return plugins.reviewClaudeCode({
          id: pluginId,
          name: claudeCodeName(pluginId),
          ...(await claudeInstall(pluginId)),
        })
      },
    },
    // One switch for every provider: Claude Code's own setting and Ramu's copy for the others.
    'claudePlugins.setEnabled': {
      args: z.tuple([claudeId, z.boolean()]),
      run: async (pluginId: string, enabled: boolean) => {
        const plugins = admin()
        const action: ClaudeCodeAction = { kind: enabled ? 'enable' : 'disable', id: pluginId }
        if (!claudeCodeArgs(action)) throw new Error('That is not a plugin Claude Code can switch.')
        const { config, env } = claudeLogin()
        await runClaudeCode(providerBinary('claude-code', config), env, action)
        const copy = plugins.mirrorOf(pluginId)
        if (copy) plugins.setEnabled(copy.id, enabled)
        changed()
      },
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
    'plugins.checkUpdates': {
      args: z.tuple([]),
      run: async () => {
        await admin().checkUpdates()
        return after(await installed())
      },
    },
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
