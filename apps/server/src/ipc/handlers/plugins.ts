import { assertAdminister } from '../administer'
import { readdir } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import { PLUGIN_NAME } from '@ramu/shared/plugins'
import {
  claudeCodeArgs,
  claudeCodeName,
  type ClaudeCodeAction,
  type ClaudeCodeBatchResult,
  type ClaudeCodePlugins,
} from '@ramu/shared/claudeCodePlugins'
import { pluginUseSchema, type PluginUse } from '@ramu/shared/pluginUse'
import { providerAccountRows } from '@ramu/shared/providers/providers'
import { claudeConfigHome } from '../../providers/adapters/claude-code'
import { providerAccountId, providerBinary, providerEnvironment } from '../../providers/providerBinaries'
import {
  claudeCodeFacts,
  claudeCodeFolder,
  claudeCodeOfferFolder,
  claudeCodeOrigins,
  claudeCodeRemoval,
  readClaudeCodePluginsMulti,
  runClaudeCode,
  runClaudeCodeBatch,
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
  /** The environment of one Claude login on this host, with its own `CLAUDE_CONFIG_DIR`. */
  const claudeLoginFor = (accountId: string) => {
    const config = ctx.loadPreferences().providerBinaries ?? {}
    const env = providerEnvironment('claude-code', config, accountId)
    return { config, accountId, env, configDir: env.CLAUDE_CONFIG_DIR || claudeConfigHome(env) }
  }
  /** The environment of the login Claude Code runs on here, so its plugins are that login's own. */
  const claudeLogin = () => claudeLoginFor(providerAccountId('claude-code'))
  /** Every signed-in Claude login on this host. */
  const signedInClaudeLogins = async () => {
    const config = ctx.loadPreferences().providerBinaries ?? {}
    const status = await ctx.providers.statusOf('claude-code', config)
    if (!status.installed) return []
    const rows = providerAccountRows(config, 'claude-code')
    const signed = rows.filter((accountId) => status.signIn?.[accountId]?.signedIn === true)
    return signed.map((accountId) => claudeLoginFor(accountId))
  }
  /** Which Claude logins a `PluginUse` selects out of the signed-in ones. */
  const chosenClaudeLogins = (
    available: ReturnType<typeof claudeLoginFor>[],
    use: PluginUse,
    onlyAccounts?: readonly string[],
  ) => {
    if (onlyAccounts?.length) return available.filter((login) => onlyAccounts.includes(login.accountId))
    if (!use.providers.includes('claude-code')) return []
    const chosen = use.logins?.['claude-code']
    return chosen === undefined ? available : available.filter((login) => chosen.includes(login.accountId))
  }
  const claudeAction = z.object({ kind: z.enum(['install', 'uninstall']), id: z.string().min(1).max(200) }).strict()
  const claudeId = z.string().min(3).max(200)
  /** The folder Claude Code keeps a plugin in across signed-in logins, or why Ramu cannot use it. */
  const claudeFolder = async (pluginId: string, preferredAccounts?: readonly string[]) => {
    const logins = await signedInClaudeLogins()
    const ordered = preferredAccounts?.length
      ? [
          ...logins.filter((login) => preferredAccounts.includes(login.accountId)),
          ...logins.filter((login) => !preferredAccounts.includes(login.accountId)),
        ]
      : logins.length
        ? logins
        : [claudeLogin()]
    for (const login of ordered) {
      const folder = await claudeCodeFolder(login.configDir, pluginId)
      if (folder) return folder
    }
    throw new Error('Claude Code has no such plugin installed on this host.')
  }
  /** The folder and origin/version facts Claude Code keeps for a plugin across signed-in logins. */
  const claudeInstall = async (pluginId: string) => {
    const logins = await signedInClaudeLogins()
    const list = logins.length ? logins : [claudeLogin()]
    for (const login of list) {
      const folder = await claudeCodeFolder(login.configDir, pluginId)
      if (folder) return { folder, ...(await claudeCodeFacts(login.configDir, pluginId)) }
    }
    throw new Error('Claude Code has no such plugin installed on this host.')
  }
  /** Ramu's list, with the origin of each plugin Claude Code has read again, so one added earlier is labelled too. */
  const installed = async () => {
    const plugins = service().list()
    if (!plugins.some((plugin) => plugin.claudeCodeId)) return plugins
    const logins = await signedInClaudeLogins()
    const list = logins.length ? logins : [claudeLogin()]
    const maps = await Promise.all(list.map((login) => claudeCodeOrigins(login.configDir)))
    return plugins.map((plugin) => {
      if (!plugin.claudeCodeId) return plugin
      for (const originOf of maps) {
        const origin = originOf(plugin.claudeCodeId)
        if (origin) return { ...plugin, origin }
      }
      return plugin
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
    // Claude Code's own plugins across all signed-in Claude logins on this host.
    'claudePlugins.list': {
      args: z.tuple([]),
      run: async (): Promise<ClaudeCodePlugins> => {
        const empty = {
          available: false,
          accountId: 'default',
          accounts: [],
          multiLogin: true as const,
          installed: [],
          marketplaces: [],
        }
        try {
          const logins = await signedInClaudeLogins()
          if (!logins.length) return empty
          return {
            available: true,
            ...(await readClaudeCodePluginsMulti(
              logins.map((login) => ({ accountId: login.accountId, configDir: login.configDir })),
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
              : 'This plugin is installed for a repository. Remove it there.',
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
    // The permission screen for a Claude Code marketplace offer before installing it.
    'claudePlugins.reviewOffer': {
      args: z.tuple([claudeId]),
      run: async (pluginId: string) => {
        const plugins = admin()
        const logins = await signedInClaudeLogins()
        const list = logins.length ? logins : [claudeLogin()]
        const multi = await readClaudeCodePluginsMulti(
          list.map((login) => ({ accountId: login.accountId, configDir: login.configDir })),
          (id) => plugins.mirrorOf(id),
        )
        const installedAccounts = multi.installed.find((item) => item.id === pluginId)?.accounts ?? []
        let offer = { folder: null as string | null, description: '', marketplace: pluginId.split('@')[1] ?? '' }
        for (const login of list) {
          const found = await claudeCodeOfferFolder(login.configDir, pluginId)
          if (found.folder) {
            offer = found
            break
          }
          if (found.description && !offer.description) offer = found
        }
        return plugins.reviewClaudeCodeOffer({
          id: pluginId,
          name: claudeCodeName(pluginId),
          folder: offer.folder,
          description: offer.description,
          marketplace: offer.marketplace,
          installedAccounts,
        })
      },
    },
    // Installs a Claude Code plugin for chosen Claude logins and mirrors it for chosen other providers.
    'claudePlugins.install': {
      args: z.tuple([
        z
          .object({
            id: claudeId,
            use: pluginUseSchema,
            community: z.boolean().optional(),
            accounts: z.array(z.string().min(1).max(120)).max(200).optional(),
          })
          .strict(),
      ]),
      run: async (input: {
        id: string
        use: PluginUse
        community?: boolean
        accounts?: string[]
      }): Promise<ClaudeCodeBatchResult> => {
        const plugins = admin()
        if (!input.community)
          throw new Error('This is a community plugin nobody reviewed. Confirm that you want it before installing.')
        const action: ClaudeCodeAction = { kind: 'install', id: input.id }
        if (!claudeCodeArgs(action)) throw new Error('That is not a plugin Claude Code can add.')
        const available = await signedInClaudeLogins()
        const targets = chosenClaudeLogins(available, input.use, input.accounts)
        const results = await runClaudeCodeBatch(
          targets.map((login) => ({
            accountId: login.accountId,
            binary: providerBinary('claude-code', login.config),
            env: login.env,
          })),
          action,
        )
        let mirror = null
        let mirrorError: string | null = null
        const otherProviders = input.use.providers.filter((provider) => provider !== 'claude-code')
        if (otherProviders.length > 0) {
          try {
            const folder = await claudeFolder(
              input.id,
              results.filter((entry) => entry.ok).map((entry) => entry.accountId),
            )
            mirror = await plugins.upsertClaudeCodeMirror({
              claudeId: input.id,
              name: claudeCodeName(input.id),
              folder,
              use: input.use,
            })
          } catch (error) {
            mirrorError = error instanceof Error ? error.message : String(error)
          }
        }
        return after({ results, mirror, mirrorError })
      },
    },
    // Updates which Claude logins, other providers and projects get a Claude Code plugin.
    'claudePlugins.setUse': {
      args: z.tuple([
        z
          .object({
            id: claudeId,
            use: pluginUseSchema,
            community: z.boolean().optional(),
            claudeAccounts: z.array(z.string().min(1).max(120)).max(200).optional(),
          })
          .strict(),
      ]),
      run: async (input: {
        id: string
        use: PluginUse
        community?: boolean
        claudeAccounts?: string[]
      }): Promise<ClaudeCodeBatchResult> => {
        const plugins = admin()
        const available = await signedInClaudeLogins()
        const current = await readClaudeCodePluginsMulti(
          available.map((login) => ({ accountId: login.accountId, configDir: login.configDir })),
          (id) => plugins.mirrorOf(id),
        )
        const installedOn = new Set(current.installed.find((item) => item.id === input.id)?.accounts ?? [])
        const wanted = new Set(chosenClaudeLogins(available, input.use).map((login) => login.accountId))
        const toInstall = input.claudeAccounts?.length
          ? available.filter((login) => input.claudeAccounts!.includes(login.accountId) && wanted.has(login.accountId))
          : available.filter((login) => wanted.has(login.accountId) && !installedOn.has(login.accountId))
        const toRemove = input.claudeAccounts?.length
          ? available.filter((login) => input.claudeAccounts!.includes(login.accountId) && !wanted.has(login.accountId))
          : available.filter((login) => !wanted.has(login.accountId) && installedOn.has(login.accountId))
        if (toInstall.length > 0 && !input.community)
          throw new Error('This is a community plugin nobody reviewed. Confirm that you want it before installing.')
        const installResults = toInstall.length
          ? await runClaudeCodeBatch(
              toInstall.map((login) => ({
                accountId: login.accountId,
                binary: providerBinary('claude-code', login.config),
                env: login.env,
              })),
              { kind: 'install', id: input.id },
            )
          : []
        const removeResults = toRemove.length
          ? await runClaudeCodeBatch(
              toRemove.map((login) => ({
                accountId: login.accountId,
                binary: providerBinary('claude-code', login.config),
                env: login.env,
              })),
              { kind: 'uninstall', id: input.id },
            )
          : []
        const results = [...installResults, ...removeResults]
        let mirror = plugins.mirrorOf(input.id)
        let mirrorError: string | null = null
        try {
          const otherProviders = input.use.providers.filter((provider) => provider !== 'claude-code')
          if (!otherProviders.length || (!input.use.projects.all && !input.use.projects.ids.length)) {
            if (mirror) await plugins.uninstall(mirror.id)
            mirror = null
          } else {
            const folder = await claudeFolder(input.id, [
              ...installedOn,
              ...installResults.filter((r) => r.ok).map((r) => r.accountId),
            ])
            mirror = await plugins.upsertClaudeCodeMirror({
              claudeId: input.id,
              name: claudeCodeName(input.id),
              folder,
              use: input.use,
            })
          }
        } catch (error) {
          mirrorError = error instanceof Error ? error.message : String(error)
        }
        return after({ results, mirror, mirrorError })
      },
    },
    // Removes a Claude Code plugin from every Claude login it was installed on (or just those named) and its mirror.
    'claudePlugins.uninstall': {
      args: z.tuple([
        z
          .object({
            id: claudeId,
            accounts: z.array(z.string().min(1).max(120)).max(200).optional(),
          })
          .strict(),
      ]),
      run: async (input: { id: string; accounts?: string[] }): Promise<ClaudeCodeBatchResult> => {
        const plugins = admin()
        const action: ClaudeCodeAction = { kind: 'uninstall', id: input.id }
        if (!claudeCodeArgs(action)) throw new Error('That is not a plugin Claude Code can remove.')
        const available = await signedInClaudeLogins()
        const current = await readClaudeCodePluginsMulti(
          available.map((login) => ({ accountId: login.accountId, configDir: login.configDir })),
          (id) => plugins.mirrorOf(id),
        )
        const installedOn = current.installed.find((item) => item.id === input.id)?.accounts ?? []
        const targets = input.accounts?.length
          ? available.filter((login) => input.accounts!.includes(login.accountId))
          : available.filter((login) => installedOn.includes(login.accountId))
        const results = await runClaudeCodeBatch(
          targets.map((login) => ({
            accountId: login.accountId,
            binary: providerBinary('claude-code', login.config),
            env: login.env,
          })),
          action,
        )
        for (const result of results) if (result.ok) ctx.agents.claudePluginsChanged(result.accountId)
        let mirrorError: string | null = null
        const mirror = plugins.mirrorOf(input.id)
        if (mirror) {
          try {
            await plugins.uninstall(mirror.id)
          } catch (error) {
            mirrorError = error instanceof Error ? error.message : String(error)
          }
        }
        return after({ results, mirror: null, mirrorError })
      },
    },
    // One switch for every provider: Claude Code's own setting across logins where it is installed and Ramu's copy.
    'claudePlugins.setEnabled': {
      args: z.tuple([claudeId, z.boolean()]),
      run: async (pluginId: string, enabled: boolean) => {
        const plugins = admin()
        const action: ClaudeCodeAction = { kind: enabled ? 'enable' : 'disable', id: pluginId }
        if (!claudeCodeArgs(action)) throw new Error('That is not a plugin Claude Code can switch.')
        const available = await signedInClaudeLogins()
        const logins = available.length ? available : [claudeLogin()]
        const multi = await readClaudeCodePluginsMulti(
          logins.map((login) => ({ accountId: login.accountId, configDir: login.configDir })),
          (id) => plugins.mirrorOf(id),
        )
        const installedOn = multi.installed.find((item) => item.id === pluginId)?.accounts ?? []
        const targets = installedOn.length ? logins.filter((login) => installedOn.includes(login.accountId)) : logins
        await runClaudeCodeBatch(
          targets.map((login) => ({
            accountId: login.accountId,
            binary: providerBinary('claude-code', login.config),
            env: login.env,
          })),
          action,
        )
        const copy = plugins.mirrorOf(pluginId)
        if (copy) plugins.setEnabled(copy.id, enabled)
        changed()
      },
    },
    'plugins.review': { args: z.tuple([z.string().regex(PLUGIN_NAME)]), run: (name: string) => admin().review(name) },
    'plugins.reviewUpdate': { args: z.tuple([id]), run: (pluginId: string) => admin().reviewUpdate(pluginId) },
    'plugins.cancel': { args: z.tuple([id]), run: (reviewId: string) => admin().cancel(reviewId) },
    'plugins.confirm': {
      args: z.tuple([
        id,
        z
          .object({
            community: z.boolean().optional(),
            use: pluginUseSchema.optional(),
          })
          .strict()
          .optional(),
      ]),
      run: async (reviewId: string, options?: { community?: boolean; use?: PluginUse }) =>
        after(await admin().confirm(reviewId, options ?? {})),
    },
    'plugins.setUse': {
      args: z.tuple([id, pluginUseSchema]),
      run: (pluginId: string, use: PluginUse) => after(admin().setUse(pluginId, use)),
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
          throw new Error('That repository is not on this host.')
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
          throw new Error('That repository is not on this host.')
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
