import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { WandSparkles } from '@/icons'
import type { AgentProvider } from '@ramu/shared/types'
import { setupFromText, setupReachText, type ProjectSetupSource, type ProjectSkill } from '@ramu/shared/mcp'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import { InlineAction } from '@/components/inline-action'
import { Input } from '@/components/desktop-input'
import { Switch } from '@/components/ui/switch'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Dropdown } from '../Menu'
import { administerRefusal } from '@ramu/shared/devicePermissions'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { ProviderIcon } from '../models/ProviderIcon'
import { SettingsSectionHead, usePaged } from '../settings/cards'
import { useViewOnly } from '../composer/useViewOnly'
import { useHost } from '../workspace/HostProvider'
import { onHostEvent } from '../workspace/workspace'

const CAPTION = 'm-0 text-caption text-muted-foreground'

/** Provider logos, dimmed where the item is missing, with the same information as text for screen readers. */
function ProviderStrip({ providers }: { providers: AgentProvider[] }) {
  const missing = AGENT_PROVIDERS.filter((provider) => !providers.includes(provider))
  return (
    <span className="inline-flex flex-none items-center gap-1.5">
      <span className="sr-only">
        {providers.length
          ? t('Available in {providers}', { providers: providers.map(providerName).join(', ') })
          : t('Not available in any provider')}
      </span>
      {AGENT_PROVIDERS.map((provider) => (
        <span
          key={provider}
          aria-hidden
          title={`${providerName(provider)}${missing.includes(provider) ? ` · ${t('Not available')}` : ''}`}
          className={missing.includes(provider) ? 'opacity-25' : 'text-foreground'}
        >
          <ProviderIcon provider={provider} size={14} />
        </span>
      ))}
    </span>
  )
}

/** Where something is declared, briefly: the first two places and a count of the rest. */
const fromText = (sources: ProjectSetupSource[]) => setupFromText(sources, t)

type Shareable = Pick<ProjectSkill, 'shared' | 'shareBlocked' | 'nativeProviders' | 'shareScope' | 'exceptions'>

/** One line on who has it now: shared, only some providers, or off everywhere. */
const reach = (item: Shareable) => setupReachText(item, t, providerName)

/** A name, who has it, where it comes from, and the one switch that shares it. */
function ShareRow({
  name,
  detail,
  item,
  providers,
  sources,
  label,
  disabled,
  onShare,
  onReset,
}: {
  name: string
  detail: string
  item: Shareable
  providers: AgentProvider[]
  sources: ProjectSetupSource[]
  label: string
  disabled: boolean
  onShare(shared: boolean): void
  /** Offered when this project made its own choice: drops it so the all-projects setting applies again. */
  onReset?(): void
}) {
  const from = t('From {places}', { places: fromText(sources) })
  return (
    // One 36px row, as every list in Customize: where it comes from is on the reach text's hover.
    <div className="settings-row -mx-2 flex h-9 min-w-0 items-center gap-2.5 rounded-(--radius-row) px-2 whitespace-nowrap hover:bg-hover">
      <span
        aria-hidden
        className="flex size-6 flex-none items-center justify-center rounded-(--radius-chip) bg-fill text-muted-foreground [&_svg]:size-3.5"
      >
        <WandSparkles size={15} />
      </span>
      <strong className="flex-none truncate font-medium [max-width:40%]">{name}</strong>
      <span className="min-w-0 flex-1 truncate text-caption text-(--text-3)" title={detail}>
        {detail}
      </span>
      <span className="min-w-0 max-w-[40%] flex-initial truncate text-caption text-muted-foreground" title={from}>
        {reach(item)}
        {!!item.exceptions && (
          <>
            {' · '}
            {t(item.exceptions === 1 ? 'Different in 1 repository' : 'Different in {count} repositories', {
              count: item.exceptions,
            })}
          </>
        )}
      </span>
      {onReset && item.shareScope === 'project' && (
        <InlineAction disabled={disabled} onClick={onReset}>
          {t('Use the setting for all repositories')}
        </InlineAction>
      )}
      <ProviderStrip providers={providers} />
      <Switch
        size="sm"
        aria-label={label}
        checked={item.shared}
        disabled={disabled || !!item.shareBlocked || !item.nativeProviders.length}
        onCheckedChange={onShare}
      />
    </div>
  )
}

/** A titled run of rows. `user` items come from the person's own provider files; `project` from the project's folders. */
function Group({
  title,
  help,
  action,
  children,
}: {
  title: string
  help: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section>
      <SettingsSectionHead title={title} help={help} action={action} />
      {children}
    </section>
  )
}

function Skills({
  skills,
  disabled,
  onShare,
  onReset,
  query,
}: {
  skills: ProjectSkill[]
  disabled: boolean
  onShare(name: string, shared: boolean): void
  /** Absent in the all-projects view, where there is no project choice to drop. */
  onReset?(name: string): void
  /** Paging starts over when the search changes. */
  query: string
}) {
  const paged = usePaged(skills, 10, query)
  return (
    <>
      {paged.shown.map((skill) => (
        <ShareRow
          key={skill.name}
          name={skill.name}
          detail={
            skill.nameConflict ? `${skill.description} · ${t('Different content shares this name')}` : skill.description
          }
          item={skill}
          providers={skill.providers}
          sources={skill.sources}
          label={t('Share {name} with every provider and account', { name: skill.name })}
          disabled={disabled}
          onShare={(shared) => onShare(skill.name, shared)}
          onReset={onReset && (() => onReset(skill.name))}
        />
      ))}
      {paged.more}
    </>
  )
}

/**
 * In Customize → Skills, beneath Ramu's own: the skills in each agent's own folders and each project, with the one
 * switch that gives a skill to every provider and account, for every project or as an exception for one. Changes apply
 * at once, as the rest of Customize does. MCP servers are imported instead (see `ImportServers`).
 */
export function ProviderFound(_: { kind: 'skills' }) {
  useLanguage()
  const { id: host, invoke } = useHost()
  const viewOnly = useViewOnly()
  const projects = useQuery({ queryKey: ['mcp-projects', host], queryFn: () => invoke('projects.list') })
  const status = useQuery({ queryKey: ['mcp-settings', host], queryFn: () => invoke('mcpConnectors.status') })
  const [picked, setPicked] = useState<string>()
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const epoch = useRef(0)
  useEffect(() => {
    epoch.current++
    setPicked(undefined)
    setPending(null)
    setError('')
  }, [host])
  // All projects unless one is picked: most choices are meant for every project, and a project is where exceptions go.
  const projectId = projects.data?.find((project) => project.id === picked)?.id ?? null
  const setup = useQuery({
    queryKey: ['project-setup', host, projectId ?? 'all'],
    queryFn: () => invoke('projects.setup', projectId),
  })
  const refetch = setup.refetch
  useEffect(() => onHostEvent(host, 'mcp:changed', () => void refetch()), [host, refetch])
  const canAdminister = status.data?.canAdminister === true && !viewOnly
  const refusal = administerRefusal(status.data?.administerBlock)
  const share = async (id: string, work: () => Promise<unknown>) => {
    const current = epoch.current
    setPending(id)
    setError('')
    try {
      await work()
      if (current === epoch.current) await refetch()
    } catch (reason) {
      if (current === epoch.current) setError(errorText(reason))
    } finally {
      if (current === epoch.current) setPending(null)
    }
  }
  const data = setup.data
  const locked = !canAdminister || pending !== null
  const projectName = projects.data?.find((project) => project.id === projectId)?.name
  const query = search.trim().toLowerCase()
  const skills = (data?.skills ?? []).filter(
    (skill) => !query || skill.name.toLowerCase().includes(query) || skill.description.toLowerCase().includes(query),
  )
  const skillsIn = (scopeName: 'user' | 'project') => skills.filter((skill) => skill.scope === scopeName)
  const skillList = (scopeName: 'user' | 'project') => (
    <Skills
      skills={skillsIn(scopeName)}
      query={query}
      disabled={locked}
      onShare={(name, shared) => void share(name, () => invoke('skills.share', name, shared, projectId ?? undefined))}
      onReset={projectId ? (name) => void share(name, () => invoke('skills.share', name, null, projectId)) : undefined}
    />
  )
  const count = data?.skills.length ?? 0
  return (
    <section className="mt-4 flex flex-col" aria-label={t('In your agents’ folders')}>
      <SettingsSectionHead
        title={t('In your agents’ folders')}
        help={t(
          'Skills in each agent’s own folders and in your repositories. Sharing one copies it to every provider and account that lacks it; the original files stay unchanged.',
        )}
      />
      {projects.data && projects.data.length > 0 && (
        <SettingsRow className="mb-0">
          <SettingsLabel
            title={t('Applies to')}
            help={
              projectId
                ? t('A switch here makes an exception for {project} only.', { project: projectName ?? '' })
                : t('Every repository. Choose one to see its own skills, or to make an exception.')
            }
          />
          <Dropdown
            label={t('Applies to')}
            value={projectId ?? ''}
            options={[
              { value: '', label: t('All repositories') },
              ...projects.data.map((project) => ({ value: project.id, label: project.name })),
            ]}
            onChange={setPicked}
          />
        </SettingsRow>
      )}
      {(error || setup.error || projects.error) && (
        <Alert variant="destructive">
          <AlertDescription>{error || errorText(setup.error ?? projects.error)}</AlertDescription>
        </Alert>
      )}
      {/* Changing Ramu's own skills needs no more than a paired device, but sharing one does. */}
      {data && status.data?.canAdminister === false && !viewOnly && (
        <p role="note" className={CAPTION}>
          {t(refusal)}
        </p>
      )}
      {!data && !setup.error && (
        <p role="status" className={CAPTION}>
          {t('Loading…')}
        </p>
      )}
      {data && count === 0 && <p className={CAPTION}>{t('None of your agents has skills of its own.')}</p>}
      {count > 10 && (
        <div className="mt-3">
          <Input
            aria-label={t('Search skills')}
            placeholder={t('Search skills')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      )}
      {count > 0 && skills.length === 0 && (
        <p role="status" className={`${CAPTION} mt-3`}>
          {t('No skills match your search.')}
        </p>
      )}
      {skillsIn('user').length > 0 && (
        <Group title={t('Your settings')} help={t('From your own provider folders, so every repository has them.')}>
          {skillList('user')}
        </Group>
      )}
      {skillsIn('project').length > 0 && (
        <Group
          title={projectName ? t('{project} only', { project: projectName }) : t('This repository')}
          help={t('From this repository’s files.')}
        >
          {skillList('project')}
        </Group>
      )}
    </section>
  )
}
