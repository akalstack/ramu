import { describe, expect, it } from 'vitest'
import { claudeCodeProviderNote } from '../src/claudeCodePlugins'
import {
  activeProvidersOf,
  addedProjects,
  canInstallFor,
  defaultPluginUse,
  disabledProjectsOf,
  filterAndSortProjects,
  installButtonLabel,
  pluginAppliesTo,
  pluginUseOf,
  pluginUseSummary,
  projectSelected,
  projectsCheckState,
  providerCheckState,
  providersCheckState,
  setAllProjects,
  setAllProviderLogins,
  setAllProviders,
  togglePluginLogin,
  togglePluginProject,
  togglePluginProvider,
} from '../src/pluginUse'

const say = (text: string, values?: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? ''))

const config = {
  'claude-code': {
    binary: 'claude',
    defaultAccountEnabled: true,
    accounts: [{ id: 'work', label: 'Work' }],
  },
}

const projects = [
  { id: 'p1', name: 'Alpha Web' },
  { id: 'p2', name: 'Beta API' },
  { id: 'p3', name: 'Gamma Docs' },
]

describe('defaultPluginUse and summaries', () => {
  it('selects all providers, logins and projects including future ones by default', () => {
    const use = defaultPluginUse()
    expect(providersCheckState(use)).toBe('all')
    expect(projectsCheckState(use, projects)).toBe('all')
    expect(canInstallFor(use)).toEqual({ ok: true })
    expect(pluginUseSummary(use, config, projects, say)).toBe('All providers, all logins, all repositories')
    expect(installButtonLabel(use, 'install', say)).toBe('Install for all providers')
    expect(
      pluginAppliesTo(
        { enabled: true, disabledProjects: [], use },
        { projectId: 'future-project', provider: 'codex', accountId: 'future-login' },
      ),
    ).toBe(true)
  })

  it('disables install with a reason when nobody or no project is chosen', () => {
    const noProviders = setAllProviders(defaultPluginUse(), false)
    expect(canInstallFor(noProviders)).toEqual({ ok: false, reason: 'Choose at least one provider and login.' })
    expect(installButtonLabel(noProviders, 'install', say)).toBe('Install')

    const noProjects = setAllProjects(defaultPluginUse(), false)
    expect(canInstallFor(noProjects)).toEqual({ ok: false, reason: 'Choose at least one repository.' })
    expect(installButtonLabel(noProjects, 'install', say)).toBe('Install')
  })

  it('reports mixed state and never widens an empty login list', () => {
    let use = togglePluginLogin(defaultPluginUse(), 'claude-code', 'work', ['default', 'work'])
    expect(providerCheckState(use, 'claude-code')).toBe('mixed')
    expect(providersCheckState(use)).toBe('mixed')
    expect(
      pluginAppliesTo(
        { enabled: true, disabledProjects: [], use },
        { projectId: 'p1', provider: 'claude-code', accountId: 'default' },
      ),
    ).toBe(true)
    expect(
      pluginAppliesTo(
        { enabled: true, disabledProjects: [], use },
        { projectId: 'p1', provider: 'claude-code', accountId: 'work' },
      ),
    ).toBe(false)
    expect(
      pluginAppliesTo(
        { enabled: true, disabledProjects: [], use },
        { projectId: 'p1', provider: 'claude-code', accountId: 'future' },
      ),
    ).toBe(false)

    // Empty login list means no login gets it, never all logins.
    const emptyLoginUse = {
      providers: ['claude-code' as const],
      logins: { 'claude-code': [] },
      projects: { all: true as const },
    }
    expect(activeProvidersOf(emptyLoginUse)).toEqual([])
    expect(
      pluginAppliesTo(
        { enabled: true, disabledProjects: [], use: emptyLoginUse },
        { projectId: 'p1', provider: 'claude-code', accountId: 'default' },
      ),
    ).toBe(false)
    expect(canInstallFor(emptyLoginUse).ok).toBe(false)

    // Unchecking the last login removes the provider cleanly.
    use = togglePluginLogin(use, 'claude-code', 'default', ['default', 'work'])
    expect(providerCheckState(use, 'claude-code')).toBe('none')
    expect(use.providers).not.toContain('claude-code')

    // Re-enabling all logins for that provider removes the explicit list so future logins are included again.
    use = setAllProviderLogins(use, 'claude-code', true)
    expect(providerCheckState(use, 'claude-code')).toBe('all')
    expect(
      pluginAppliesTo(
        { enabled: true, disabledProjects: [], use },
        { projectId: 'p1', provider: 'claude-code', accountId: 'future' },
      ),
    ).toBe(true)
  })

  it('keeps legacy disabledProjects working identically', () => {
    const legacy = { enabled: true, disabledProjects: ['p2'] }
    const derived = pluginUseOf(legacy)
    expect(disabledProjectsOf(derived)).toEqual(['p2'])
    expect(pluginAppliesTo(legacy, { projectId: 'p1', provider: 'codex' })).toBe(true)
    expect(pluginAppliesTo(legacy, { projectId: 'p2', provider: 'codex' })).toBe(false)
    expect(pluginAppliesTo(legacy, { projectId: null, provider: 'codex' })).toBe(true)
    expect(pluginUseSummary(derived, config, projects, say)).toBe(
      'All providers, all logins · all repositories except 1',
    )
  })

  it('filters projects by words in any order and puts chosen ones first', () => {
    let use = setAllProjects(defaultPluginUse(), false)
    use = togglePluginProject(use, 'p3', ['p1', 'p2', 'p3'])
    expect(projectSelected(use, 'p3')).toBe(true)
    expect(projectSelected(use, 'p1')).toBe(false)
    const sorted = filterAndSortProjects(projects, '', use)
    expect(sorted.map((p) => p.id)).toEqual(['p3', 'p1', 'p2'])
    expect(filterAndSortProjects(projects, 'api beta', use).map((p) => p.id)).toEqual(['p2'])

    // Unchecking every current project from "all" turns into explicit empty list so future ones aren't silently added.
    let all = defaultPluginUse()
    all = togglePluginProject(all, 'p1', ['p1', 'p2', 'p3'])
    all = togglePluginProject(all, 'p2', ['p1', 'p2', 'p3'])
    all = togglePluginProject(all, 'p3', ['p1', 'p2', 'p3'])
    expect(all.projects).toEqual({ all: false, ids: [] })
  })

  it('tracks newly added projects when editing choices', () => {
    const before = { providers: ['claude-code' as const], projects: { all: false as const, ids: ['p1'] } }
    const after = { providers: ['claude-code' as const], projects: { all: false as const, ids: ['p1', 'p2'] } }
    expect(addedProjects(before, after, ['p1', 'p2', 'p3'])).toEqual(['p2'])
    expect(
      addedProjects({ ...before, projects: { all: true, excluded: ['p2'] } }, defaultPluginUse(), ['p1', 'p2', 'p3']),
    ).toEqual(['p2'])
  })

  it('describes what each provider gets from a Claude Code plugin', () => {
    expect(claudeCodeProviderNote({ skills: 5, mcp: 1 }, ['Hooks'], 'claude-code', say)).toBe(
      'Skills 5 · MCP 1 · Hooks work only in Claude',
    )
    expect(claudeCodeProviderNote({ skills: 5, mcp: 1 }, ['Hooks'], 'codex', say)).toBe('Skills 5, MCP 1')
    expect(claudeCodeProviderNote({ skills: 0, mcp: 0 }, ['Hooks'], 'codex', say)).toBe('Hooks work only in Claude')
  })

  it('uses togglePluginProvider to switch providers off and back on', () => {
    let use = togglePluginProvider(defaultPluginUse(), 'cursor')
    expect(use.providers).not.toContain('cursor')
    expect(installButtonLabel(use, 'install', say)).toBe('Install for 4 providers')
    use = togglePluginProvider(use, 'cursor')
    expect(use.providers).toContain('cursor')
  })
})
