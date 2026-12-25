import { useMemo, useState } from 'react'
import { View } from 'react-native'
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
  type PluginUse,
} from '@ramu/shared/pluginUse'
import { loginBadge } from '@ramu/shared/providers/loginBadge'
import { AGENT_PROVIDERS, providerAccountRows, providerName } from '@ramu/shared/providers/providers'
import type { AgentProvider, Project } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { useAccountLabel, useAccountNamesShown } from '../runtime/accountNames'
import { useStore } from '../runtime/store'
import { useAccountLogins } from '../runtime/useAccountLogins'
import { font, space } from '../theme'
import { BottomSearch } from './BottomSearch'
import { LoginBadge } from './LoginBadge'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, SectionLabel, T } from './ui'

const PROJECTS_PAGE = 80

/**
 * Who gets a plugin, in the phone's own sheet rows: providers (each with its logins when there are several), then
 * searchable projects with chosen ones first. Mirrors the desktop's rules and wording.
 */
export function PluginUsePicker({
  hostId,
  value,
  onChange,
  projects,
  providerNote,
  claudeNote,
  disabled,
}: {
  hostId: string
  value: PluginUse
  onChange: (next: PluginUse) => void
  projects: readonly Project[]
  providerNote?: (provider: AgentProvider) => string
  claudeNote?: string
  disabled?: boolean
}) {
  const say = useSay()
  const config = useStore().appPreferences[hostId]?.providerBinaries
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PROJECTS_PAGE)
  const several = useMemo(
    () => AGENT_PROVIDERS.filter((provider) => providerAccountRows(config, provider).length > 1),
    [config],
  )
  const signedIn = useAccountLogins([hostId], several.length > 0)[hostId]
  const label = useAccountLabel(hostId, 'picker')
  const shown = useAccountNamesShown('picker')

  const summary = pluginUseSummary(value, config, projects, say)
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
    <View style={{ gap: space.s }}>
      <View style={{ paddingHorizontal: space.l, gap: 2 }}>
        <T size={font.caption} weight="600">
          {summary}
        </T>
        <T size={font.caption} tone="text2">
          {say('All includes logins and repositories added later.')}
        </T>
      </View>

      <SheetGroup
        title={say('Providers')}
        right={
          <View style={{ flexDirection: 'row', gap: space.xs }}>
            <Button
              size="sm"
              kind="ghost"
              title={say('Select all')}
              disabled={disabled || allProviders === 'all'}
              onPress={() => onChange(setAllProviders(value, true))}
            />
            <Button
              size="sm"
              kind="ghost"
              title={say('Clear')}
              disabled={disabled || allProviders === 'none'}
              onPress={() => onChange(setAllProviders(value, false))}
            />
          </View>
        }
      >
        {AGENT_PROVIDERS.map((provider) => {
          const state = providerCheckState(value, provider)
          const note = providerNote?.(provider)
          const ids = providerAccountRows(config, provider)
          const help = [
            state === 'mixed'
              ? say('{0} of {1} logins', {
                  0: ids.filter((id) => loginSelected(value, provider, id)).length,
                  1: ids.length,
                })
              : '',
            note ?? '',
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <SheetOption
              key={provider}
              title={providerName(provider)}
              help={help || undefined}
              selected={state === 'all' || state === 'mixed'}
              disabled={disabled}
              onPress={() => onChange(togglePluginProvider(value, provider))}
            />
          )
        })}
      </SheetGroup>

      {several.map((provider) => {
        const ids = providerAccountRows(config, provider)
        const state = providerCheckState(value, provider)
        return (
          <SheetGroup
            key={provider}
            title={say('{0} logins', { 0: providerName(provider) })}
            right={
              <View style={{ flexDirection: 'row', gap: space.xs }}>
                <Button
                  size="sm"
                  kind="ghost"
                  title={say('Select all')}
                  disabled={disabled || state === 'all'}
                  onPress={() => onChange(setAllProviderLogins(value, provider, true))}
                />
                <Button
                  size="sm"
                  kind="ghost"
                  title={say('Clear')}
                  disabled={disabled || state === 'none'}
                  onPress={() => onChange(setAllProviderLogins(value, provider, false))}
                />
              </View>
            }
          >
            {ids.map((id) => {
              const login = signedIn?.[provider]?.[id]
              const on = loginSelected(value, provider, id)
              return (
                <SheetOption
                  key={id}
                  leading={<LoginBadge badge={loginBadge(config, provider, id, login, shown)} size={28} />}
                  title={label(provider, id, login) ?? providerName(provider)}
                  selected={on}
                  disabled={disabled}
                  onPress={() => onChange(togglePluginLogin(value, provider, id, ids))}
                />
              )
            })}
          </SheetGroup>
        )
      })}

      {projects.length > 0 ? (
        <View style={{ gap: space.s }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <SectionLabel>
              {say('Repositories')}{' '}
              {allProjects === 'all'
                ? say('All ({count})', { count: projects.length })
                : say('{0} of {1}', { 0: chosenProjectCount, 1: projects.length })}
            </SectionLabel>
            <View style={{ flexDirection: 'row', gap: space.xs, paddingRight: space.l }}>
              <Button
                size="sm"
                kind="ghost"
                title={say('Select all')}
                disabled={disabled || allProjects === 'all'}
                onPress={() => onChange(setAllProjects(value, true))}
              />
              <Button
                size="sm"
                kind="ghost"
                title={say('Clear')}
                disabled={disabled || allProjects === 'none'}
                onPress={() => onChange(setAllProjects(value, false))}
              />
            </View>
          </View>
          <BottomSearch
            inputOnly
            value={query}
            onChangeText={(text) => {
              setQuery(text)
              setLimit(PROJECTS_PAGE)
            }}
            placeholder={say('Search repositories')}
          />
          {filteredProjects.length === 0 ? (
            <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
              {say('No repositories match.')}
            </T>
          ) : (
            <SheetGroup>
              {filteredProjects.slice(0, limit).map((project) => (
                <SheetOption
                  key={project.id}
                  title={project.name}
                  selected={projectSelected(value, project.id)}
                  disabled={disabled}
                  onPress={() => onChange(togglePluginProject(value, project.id, projectIds))}
                />
              ))}
            </SheetGroup>
          )}
          {filteredProjects.length > limit ? (
            <View style={{ alignItems: 'center' }}>
              <Button
                size="sm"
                kind="ghost"
                title={say('Show {count} more', { count: filteredProjects.length - limit })}
                onPress={() => setLimit((n) => n + PROJECTS_PAGE)}
              />
            </View>
          ) : null}
          {claudeNote ? (
            <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
              {claudeNote}
            </T>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}
