// Who gets a plugin: its providers, each provider's logins, and its projects. Shared pure logic for the host, desktop
// and phone so defaults, summaries, mixed selection states and enforcement stay identical everywhere.
import { z } from 'zod'
import type { InstalledPlugin } from './plugins'
import { AGENT_PROVIDERS, providerAccountRows, providerName, type ProviderConfiguration } from './providers/providers'
import { matchesWords } from './search/matchWords'
import type { McpLoginChoice } from './mcpUse'
import type { AgentProvider } from './types/agent'

/**
 * Projects a plugin applies to:
 * - `{ all: true }`: every project, including ones added later, except any in `excluded`.
 * - `{ all: false, ids }`: only the listed projects; future projects are not added until chosen.
 */
export type PluginProjects = { all: true; excluded?: string[] } | { all: false; ids: string[] }

/**
 * Providers, logins and projects a plugin reaches.
 * For `logins`: a provider absent from the map gets every login (including logins added later); an empty list means
 * its chosen logins were all removed or cleared, so NO login gets it — never silently widens back to all logins.
 */
export interface PluginUse {
  providers: AgentProvider[]
  logins?: McpLoginChoice
  projects: PluginProjects
}

export const pluginProjectsSchema = z.union([
  z
    .object({
      all: z.literal(true),
      excluded: z.array(z.string().min(1).max(120)).max(2000).optional(),
    })
    .strict(),
  z
    .object({
      all: z.literal(false),
      ids: z.array(z.string().min(1).max(120)).max(2000),
    })
    .strict(),
])

export const pluginUseSchema = z
  .object({
    providers: z.array(z.enum(AGENT_PROVIDERS)).max(AGENT_PROVIDERS.length),
    logins: z.partialRecord(z.enum(AGENT_PROVIDERS), z.array(z.string().min(1).max(120)).max(200)).optional(),
    projects: pluginProjectsSchema,
  })
  .strict()

/** Default choice when installing a plugin: every provider, every login, every project (including future ones). */
export const defaultPluginUse = (): PluginUse => ({
  providers: [...AGENT_PROVIDERS],
  projects: { all: true },
})

/** Normalizes a `PluginUse`, preserving empty login lists so removed logins never widen back to all logins. */
export function tidyPluginUse(use: PluginUse): PluginUse {
  const providers = AGENT_PROVIDERS.filter((provider) => use.providers.includes(provider))
  const entries = AGENT_PROVIDERS.flatMap((provider) => {
    const chosen = use.logins?.[provider]
    if (!chosen || !providers.includes(provider)) return []
    return [[provider, [...new Set(chosen)]] as const]
  })
  const logins = entries.length ? (Object.fromEntries(entries) as McpLoginChoice) : undefined
  const projects: PluginProjects = use.projects.all
    ? (() => {
        const excluded = [...new Set(use.projects.excluded ?? [])]
        return excluded.length ? { all: true, excluded } : { all: true }
      })()
    : { all: false, ids: [...new Set(use.projects.ids)] }
  return { providers, ...(logins ? { logins } : {}), projects }
}

/** The choice an installed plugin has right now, deriving it for plugins installed before `use` existed. */
export function pluginUseOf(plugin: {
  use?: PluginUse
  disabledProjects: readonly string[]
  claudeCodeId?: string | null
}): PluginUse {
  if (plugin.use) return tidyPluginUse(plugin.use)
  const providers = plugin.claudeCodeId
    ? AGENT_PROVIDERS.filter((provider) => provider !== 'claude-code')
    : [...AGENT_PROVIDERS]
  const excluded = [...new Set(plugin.disabledProjects)]
  return {
    providers,
    projects: excluded.length ? { all: true, excluded } : { all: true },
  }
}

/** Legacy `disabledProjects` list derived from `PluginUse` for older clients. */
export const disabledProjectsOf = (use: PluginUse): string[] =>
  use.projects.all ? [...new Set(use.projects.excluded ?? [])] : []

/** Providers that still have at least one login enabled (all logins counts as enabled). */
export const activeProvidersOf = (use: Pick<PluginUse, 'providers' | 'logins'>): AgentProvider[] =>
  AGENT_PROVIDERS.filter((provider) => {
    if (!use.providers.includes(provider)) return false
    const chosen = use.logins?.[provider]
    return chosen === undefined || chosen.length > 0
  })

/** Whether a plugin's choice leaves nobody able to use it (no active provider or no projects). */
export function canInstallFor(use: PluginUse): { ok: true } | { ok: false; reason: string } {
  if (activeProvidersOf(use).length === 0) return { ok: false, reason: 'Choose at least one provider and login.' }
  if (!use.projects.all && use.projects.ids.length === 0)
    return { ok: false, reason: 'Choose at least one repository.' }
  return { ok: true }
}

/** Whether a plugin reaches a given project, provider and login. */
export function pluginAppliesTo(
  plugin: { enabled: boolean; disabledProjects: readonly string[]; use?: PluginUse; claudeCodeId?: string | null },
  target: { projectId: string | null; provider?: AgentProvider; accountId?: string },
): boolean {
  if (!plugin.enabled) return false
  const use = pluginUseOf(plugin)
  if (target.projectId === null) {
    if (!use.projects.all) return false
  } else if (use.projects.all) {
    if (use.projects.excluded?.includes(target.projectId)) return false
  } else if (!use.projects.ids.includes(target.projectId)) return false
  if (target.provider !== undefined) {
    if (!use.providers.includes(target.provider)) return false
    const chosen = use.logins?.[target.provider]
    if (chosen !== undefined) {
      if (chosen.length === 0) return false
      if (target.accountId !== undefined && !chosen.includes(target.accountId)) return false
    }
  }
  return true
}

/** Whether a provider is selected for all logins, some logins (mixed), or none. */
export type CheckState = 'all' | 'mixed' | 'none'

export function providerCheckState(use: PluginUse, provider: AgentProvider): CheckState {
  if (!use.providers.includes(provider)) return 'none'
  const chosen = use.logins?.[provider]
  if (chosen === undefined) return 'all'
  return chosen.length === 0 ? 'none' : 'mixed'
}

export function providersCheckState(use: PluginUse): CheckState {
  const active = activeProvidersOf(use)
  if (active.length === 0) return 'none'
  const allFull = AGENT_PROVIDERS.every(
    (provider) => use.providers.includes(provider) && use.logins?.[provider] === undefined,
  )
  return allFull ? 'all' : 'mixed'
}

export function loginSelected(use: PluginUse, provider: AgentProvider, accountId: string): boolean {
  if (!use.providers.includes(provider)) return false
  const chosen = use.logins?.[provider]
  return chosen === undefined || chosen.includes(accountId)
}

export function projectSelected(use: PluginUse, projectId: string): boolean {
  return use.projects.all ? !use.projects.excluded?.includes(projectId) : use.projects.ids.includes(projectId)
}

export function projectsCheckState(use: PluginUse, list: readonly { id: string }[]): CheckState {
  const projects = use.projects
  if (projects.all) {
    const excluded = projects.excluded
    if (!excluded?.length) return 'all'
    if (list.length > 0 && list.every((project) => excluded.includes(project.id))) return 'none'
    return 'mixed'
  }
  return projects.ids.length === 0 ? 'none' : 'mixed'
}

// ---- Selection mutations ----

export function setAllProviders(use: PluginUse, on: boolean): PluginUse {
  if (on) {
    const { logins: _dropped, ...rest } = use
    return { ...rest, providers: [...AGENT_PROVIDERS] }
  }
  return { ...use, providers: [], logins: undefined }
}

export function togglePluginProvider(use: PluginUse, provider: AgentProvider): PluginUse {
  const state = providerCheckState(use, provider)
  if (state === 'all' || state === 'mixed') {
    const nextLogins = { ...(use.logins ?? {}) }
    delete nextLogins[provider]
    return tidyPluginUse({
      ...use,
      providers: use.providers.filter((entry) => entry !== provider),
      logins: Object.keys(nextLogins).length ? nextLogins : undefined,
    })
  }
  const nextLogins = { ...(use.logins ?? {}) }
  delete nextLogins[provider]
  return tidyPluginUse({
    ...use,
    providers: [...use.providers, provider],
    logins: Object.keys(nextLogins).length ? nextLogins : undefined,
  })
}

export function setAllProviderLogins(use: PluginUse, provider: AgentProvider, on: boolean): PluginUse {
  const nextLogins = { ...(use.logins ?? {}) }
  delete nextLogins[provider]
  return tidyPluginUse({
    ...use,
    providers: on ? [...new Set([...use.providers, provider])] : use.providers.filter((entry) => entry !== provider),
    logins: Object.keys(nextLogins).length ? nextLogins : undefined,
  })
}

/**
 * Toggles one login of `provider`. Unchecking from "All logins" narrows to the remaining `knownLogins` instead of
 * widening later; unchecking the last chosen login turns that provider off.
 */
export function togglePluginLogin(
  use: PluginUse,
  provider: AgentProvider,
  accountId: string,
  knownLogins: readonly string[],
): PluginUse {
  const current = use.providers.includes(provider) ? use.logins?.[provider] : []
  const next =
    current === undefined
      ? knownLogins.filter((id) => id !== accountId)
      : current.includes(accountId)
        ? current.filter((id) => id !== accountId)
        : [...current, accountId]
  const nextLogins = { ...(use.logins ?? {}) }
  if (next.length === 0) {
    delete nextLogins[provider]
    return tidyPluginUse({
      ...use,
      providers: use.providers.filter((entry) => entry !== provider),
      logins: Object.keys(nextLogins).length ? nextLogins : undefined,
    })
  }
  nextLogins[provider] = next
  return tidyPluginUse({
    ...use,
    providers: [...new Set([...use.providers, provider])],
    logins: nextLogins,
  })
}

export const setAllProjects = (use: PluginUse, on: boolean): PluginUse => ({
  ...use,
  projects: on ? { all: true } : { all: false, ids: [] },
})

export function togglePluginProject(use: PluginUse, projectId: string, allProjectIds: readonly string[]): PluginUse {
  if (use.projects.all) {
    const excluded = new Set(use.projects.excluded ?? [])
    if (excluded.has(projectId)) excluded.delete(projectId)
    else excluded.add(projectId)
    // Unchecking every current project switches to an explicit empty list so future projects aren't silently included.
    if (allProjectIds.length > 0 && allProjectIds.every((id) => excluded.has(id)))
      return { ...use, projects: { all: false, ids: [] } }
    return {
      ...use,
      projects: excluded.size ? { all: true, excluded: [...excluded] } : { all: true },
    }
  }
  const ids = new Set(use.projects.ids)
  if (ids.has(projectId)) ids.delete(projectId)
  else ids.add(projectId)
  return { ...use, projects: { all: false, ids: [...ids] } }
}

/** Whether every provider, login and project (including future ones) is chosen. */
export const isEverythingChosen = (use: PluginUse) =>
  AGENT_PROVIDERS.every((provider) => use.providers.includes(provider) && use.logins?.[provider] === undefined) &&
  use.projects.all &&
  !use.projects.excluded?.length

/** Filters projects by every query word in any order and puts chosen projects first, then alphabetical. */
export function filterAndSortProjects<P extends { id: string; name: string }>(
  projects: readonly P[],
  query: string,
  use: PluginUse,
): P[] {
  return projects
    .filter((project) => matchesWords(`${project.name} ${project.id}`, query))
    .sort((a, b) => {
      const aOn = projectSelected(use, a.id)
      const bOn = projectSelected(use, b.id)
      if (aOn !== bOn) return aOn ? -1 : 1
      return a.name.localeCompare(b.name)
    })
}

type Translate = (text: string, values?: Record<string, string | number>) => string

/** Plain one-line summary of who gets a plugin, used in Browse rows and the install dialog. */
export function pluginUseSummary(
  use: PluginUse,
  config: ProviderConfiguration | undefined,
  projects: readonly { id: string }[],
  t: Translate,
): string {
  if (isEverythingChosen(use)) return t('All providers, all logins, all repositories')
  const active = activeProvidersOf(use)
  if (!active.length) return t('No providers chosen')
  const allFullProviders =
    active.length === AGENT_PROVIDERS.length && active.every((provider) => use.logins?.[provider] === undefined)
  const providerPart = allFullProviders
    ? t('All providers, all logins')
    : active
        .map((provider) => {
          const chosen = use.logins?.[provider]
          if (chosen === undefined) return providerName(provider)
          const known = providerAccountRows(config, provider)
          const count = chosen.filter((id) => !known.length || known.includes(id)).length
          return t('{0} ({1} of {2} logins)', { 0: providerName(provider), 1: count, 2: Math.max(known.length, count) })
        })
        .join(', ')
  let projectPart: string
  if (use.projects.all) {
    const excluded = use.projects.excluded?.length ?? 0
    projectPart = !excluded
      ? t('all repositories')
      : excluded === 1
        ? t('all repositories except 1')
        : t('all repositories except {count}', { count: excluded })
  } else {
    const count = use.projects.ids.filter((id) => !projects.length || projects.some((p) => p.id === id)).length
    projectPart =
      count === 0 ? t('no repositories') : count === 1 ? t('1 repository') : t('{count} repositories', { count })
  }
  return `${providerPart} · ${projectPart}`
}

/** Label for the main button of the unified install dialog. */
export function installButtonLabel(
  use: PluginUse,
  kind: 'install' | 'update' | 'share' | 'claude-install',
  t: Translate,
): string {
  if (kind === 'update') return t('Update')
  const active = activeProvidersOf(use)
  if (!active.length || (!use.projects.all && use.projects.ids.length === 0)) return t('Install')
  if (active.length === AGENT_PROVIDERS.length && active.every((p) => use.logins?.[p] === undefined))
    return t('Install for all providers')
  if (active.length === 1) return t('Install for {provider}', { provider: providerName(active[0]!) })
  return t('Install for {count} providers', { count: active.length })
}

/** Equality check for detecting unsaved changes when editing a plugin's target choice. */
export function pluginUseEqual(a: PluginUse, b: PluginUse): boolean {
  const norm = (value: PluginUse) => {
    const clean = tidyPluginUse(value)
    const logins = clean.logins
      ? Object.fromEntries(Object.entries(clean.logins).map(([k, v]) => [k, [...v].sort()]))
      : undefined
    const projects = clean.projects.all
      ? clean.projects.excluded?.length
        ? { all: true, excluded: [...clean.projects.excluded].sort() }
        : { all: true }
      : { all: false, ids: [...clean.projects.ids].sort() }
    return JSON.stringify({ providers: [...clean.providers].sort(), logins, projects })
  }
  return norm(a) === norm(b)
}

/** Whether `after` grants access to a project that `before` did not. */
export function addedProjects(before: PluginUse, after: PluginUse, knownProjectIds: readonly string[]): string[] {
  const had = (id: string) => projectSelected(before, id)
  const has = (id: string) => projectSelected(after, id)
  const candidate = new Set([...knownProjectIds, ...(after.projects.all ? [] : after.projects.ids)])
  return [...candidate].filter((id) => !had(id) && has(id))
}

/** Whether an installed plugin applies in a project (null is a thread with no project, which follows the plugin). */
export const pluginAppliesIn = (
  plugin: Pick<InstalledPlugin, 'enabled' | 'disabledProjects' | 'use' | 'claudeCodeId'>,
  projectId: string | null,
) => pluginAppliesTo(plugin, { projectId })
