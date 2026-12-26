import { useMemo, useState } from 'react'
import {
  filterAndSortProjects,
  loginSelected,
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
  type CheckState,
  type PluginUse,
} from '@ramu/shared/pluginUse'
import { AGENT_PROVIDERS, providerName, type ProviderConfiguration } from '@ramu/shared/providers/providers'
import type { AgentProvider, Project } from '@ramu/shared/types'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { ProjectIcon } from '@/components/project-icon'
import { SearchField } from '@/components/search-field'
import { ProviderIcon } from '../models/ProviderIcon'
import type { LoginNames } from '../connectors/loginNames'
import { t, useLanguage } from '../i18n'

const PROJECTS_PAGE = 80

/** Visual styling for a tristate checkbox so mixed state reads clearly without editing upstream primitives. */
const mixedClass = (state: CheckState) =>
  state === 'mixed'
    ? 'border-primary! bg-(--accent-wash)! [&>[data-slot=checkbox-indicator]]:hidden before:pointer-events-none before:block before:h-0.5 before:w-2 before:rounded-xs before:bg-primary before:content-[""]'
    : ''

/**
 * Who gets a plugin: providers (each with its icon and logins under it), then searchable projects with chosen ones
 * first. Reused for installing Ramu plugins, installing Claude Code plugins, and editing either later.
 */
export function PluginUsePicker({
  value,
  onChange,
  projects,
  loginsOf,
  config,
  providerNote,
  claudeNote,
  disabled,
}: {
  value: PluginUse
  onChange: (next: PluginUse) => void
  projects: readonly Project[]
  /** Logins per provider (only providers with multiple logins need rows). */
  loginsOf: LoginNames
  config: ProviderConfiguration | undefined
  /** Optional short note beside each provider saying what it gets (used for Claude Code plugins). */
  providerNote?: (provider: AgentProvider) => string
  /** Quiet note shown under projects for Claude Code plugins. */
  claudeNote?: string
  disabled?: boolean
}) {
  useLanguage()
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PROJECTS_PAGE)
  const summary = pluginUseSummary(value, config, projects, t)
  const allProviders = providersCheckState(value)
  const allProjects = projectsCheckState(value, projects)
  const projectIds = useMemo(() => projects.map((project) => project.id), [projects])
  const filteredProjects = useMemo(() => filterAndSortProjects(projects, query, value), [projects, query, value])
  const chosenProjectCount = useMemo(
    () =>
      value.projects.all
        ? Math.max(0, projects.length - (value.projects.excluded?.length ?? 0))
        : value.projects.ids.filter((id) => projectIds.includes(id)).length,
    [value.projects, projects.length, projectIds],
  )
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-label={t('Who gets it')}>
      <div className="flex flex-col gap-0.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="m-0 text-caption font-medium text-(--text-3)">{t('Who gets it')}</h4>
          <span className="text-caption font-medium text-foreground">{summary}</span>
        </div>
        <p className="m-0 text-caption text-muted-foreground">
          {t('All includes logins and repositories added later.')}
        </p>
      </div>

      {/* Providers and their logins */}
      <div className="flex flex-col gap-1 rounded-(--radius-s) bg-fill px-3 py-2">
        <div className="flex min-h-7 items-center justify-between gap-2 border-b border-(--line) pb-1.5">
          <label className="flex min-w-0 cursor-default items-center gap-2 text-control font-medium text-foreground">
            <Checkbox
              checked={allProviders === 'all'}
              indeterminate={allProviders === 'mixed'}
              aria-checked={allProviders === 'mixed' ? 'mixed' : allProviders === 'all'}
              className={mixedClass(allProviders)}
              disabled={disabled}
              onCheckedChange={() => onChange(setAllProviders(value, allProviders !== 'all'))}
            />
            <span>{t('Providers')}</span>
          </label>
          <span className="flex flex-none items-center gap-1">
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled || allProviders === 'all'}
              onClick={() => onChange(setAllProviders(value, true))}
            >
              {t('Select all')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled || allProviders === 'none'}
              onClick={() => onChange(setAllProviders(value, false))}
            >
              {t('Clear')}
            </Button>
          </span>
        </div>
        <div className="flex flex-col divide-y divide-(--line)/50">
          {AGENT_PROVIDERS.map((provider) => {
            const state = providerCheckState(value, provider)
            const logins = loginsOf[provider]
            const note = providerNote?.(provider)
            return (
              <div key={provider} className="flex flex-col gap-0.5 py-1">
                <div className="flex min-h-6 items-center justify-between gap-2">
                  <label className="flex min-w-0 flex-1 cursor-default items-center gap-2 text-control text-foreground">
                    <Checkbox
                      checked={state === 'all'}
                      indeterminate={state === 'mixed'}
                      aria-checked={state === 'mixed' ? 'mixed' : state === 'all'}
                      className={mixedClass(state)}
                      disabled={disabled}
                      onCheckedChange={() => onChange(togglePluginProvider(value, provider))}
                    />
                    <ProviderIcon provider={provider} size={14} className={state === 'none' ? 'opacity-50' : ''} />
                    <span className={cn('truncate', state === 'none' && 'text-muted-foreground')}>
                      {providerName(provider)}
                    </span>
                  </label>
                  {note && (
                    <span className="max-w-[55%] truncate text-caption text-muted-foreground" title={note}>
                      {note}
                    </span>
                  )}
                </div>
                {logins && logins.length > 1 && (
                  <div className="flex flex-col gap-1 pl-6">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-caption text-muted-foreground">
                        {state === 'all'
                          ? t('All logins (including future ones)')
                          : state === 'none'
                            ? t('No logins chosen')
                            : t('{0} of {1} logins', {
                                0: logins.filter((login) => loginSelected(value, provider, login.id)).length,
                                1: logins.length,
                              })}
                      </span>
                      <span className="flex flex-none items-center gap-1">
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={disabled || state === 'all'}
                          onClick={() => onChange(setAllProviderLogins(value, provider, true))}
                        >
                          {t('Select all')}
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={disabled || state === 'none'}
                          onClick={() => onChange(setAllProviderLogins(value, provider, false))}
                        >
                          {t('Clear')}
                        </Button>
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      {logins.map((login) => {
                        const checked = loginSelected(value, provider, login.id)
                        return (
                          <label
                            key={login.id}
                            className="flex min-w-0 cursor-default items-center gap-1.5 text-caption text-foreground"
                          >
                            <Checkbox
                              checked={checked}
                              disabled={disabled}
                              onCheckedChange={() =>
                                onChange(
                                  togglePluginLogin(
                                    value,
                                    provider,
                                    login.id,
                                    logins.map((entry) => entry.id),
                                  ),
                                )
                              }
                            />
                            <span className="max-w-44 truncate">{login.name}</span>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Projects */}
      {projects.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-(--radius-s) bg-fill px-3 py-2">
          <div className="flex min-h-7 items-center justify-between gap-2">
            <label className="flex min-w-0 cursor-default items-center gap-2 text-control font-medium text-foreground">
              <Checkbox
                checked={allProjects === 'all'}
                indeterminate={allProjects === 'mixed'}
                aria-checked={allProjects === 'mixed' ? 'mixed' : allProjects === 'all'}
                className={mixedClass(allProjects)}
                disabled={disabled}
                onCheckedChange={() => onChange(setAllProjects(value, allProjects !== 'all'))}
              />
              <span>{t('Repositories')}</span>
              <span className="text-caption font-normal text-muted-foreground tabular-nums">
                {allProjects === 'all'
                  ? t('All ({count})', { count: projects.length })
                  : t('{0} of {1}', { 0: chosenProjectCount, 1: projects.length })}
              </span>
            </label>
            <span className="flex flex-none items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                disabled={disabled || allProjects === 'all'}
                onClick={() => onChange(setAllProjects(value, true))}
              >
                {t('Select all')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={disabled || allProjects === 'none'}
                onClick={() => onChange(setAllProjects(value, false))}
              >
                {t('Clear')}
              </Button>
            </span>
          </div>
          <SearchField
            size="sm"
            value={query}
            onChange={(text) => {
              setQuery(text)
              setLimit(PROJECTS_PAGE)
            }}
            label={t('Filter repositories')}
            placeholder={t('Search repositories')}
          />
          {filteredProjects.length === 0 ? (
            <p className="m-0 py-2 text-caption text-muted-foreground">{t('No repositories match.')}</p>
          ) : (
            <div className="flex max-h-44 flex-col gap-0.5 overflow-y-auto pr-1">
              {filteredProjects.slice(0, limit).map((project) => {
                const checked = projectSelected(value, project.id)
                return (
                  <label
                    key={project.id}
                    className="flex min-h-7 cursor-default items-center gap-2 rounded-(--radius-xs) px-1 text-control text-foreground hover:bg-hover"
                  >
                    <Checkbox
                      checked={checked}
                      disabled={disabled}
                      onCheckedChange={() => onChange(togglePluginProject(value, project.id, projectIds))}
                    />
                    <ProjectIcon project={project} size={16} />
                    <span className={cn('min-w-0 flex-1 truncate', !checked && 'text-muted-foreground')}>
                      {project.name}
                    </span>
                  </label>
                )
              })}
              {filteredProjects.length > limit && (
                <Button
                  size="xs"
                  variant="ghost"
                  className="self-start"
                  onClick={() => setLimit((n) => n + PROJECTS_PAGE)}
                >
                  {t('Show {count} more', { count: filteredProjects.length - limit })}
                </Button>
              )}
            </div>
          )}
          {claudeNote && <p className="m-0 text-caption text-muted-foreground">{claudeNote}</p>}
        </div>
      )}
    </section>
  )
}
