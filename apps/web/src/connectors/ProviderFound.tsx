import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Globe, SquareTerminal, WandSparkles } from '@/icons'
import type { AgentProvider } from '@ramu/shared/types'
import {
  setupFromText,
  setupReachText,
  type ProjectMcpServer,
  type ProjectSetupSource,
  type ProjectSkill,
} from '@ramu/shared/mcp'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import { InlineAction } from '@/components/inline-action'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { Checkbox } from '@/components/desktop-checkbox'
import { Field, FieldLabel } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Dialog, Dropdown } from '../Menu'
import { administerRefusal } from '@ramu/shared/devicePermissions'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { ramu } from '../ipc'
import { ProviderIcon } from '../models/ProviderIcon'
import { useHostLogins } from './hostLogins'
import { SettingsCard, SettingsCardList, SettingsSectionHead, usePaged } from '../settings/cards'
import { useViewOnly } from '../composer/useViewOnly'
import { useComputers } from '../workspace/computers'
import { useHost } from '../workspace/HostProvider'
import { onHostEvent } from '../workspace/workspace'

const CAPTION = 'm-0 text-caption text-muted-foreground'

/** Claude's own help page on connectors, which says where to manage them. Other providers have no such page Ramu can point to yet. */
const CLAUDE_CONNECTORS_URL =
  'https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities'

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

type Shareable = Pick<ProjectMcpServer, 'shared' | 'shareBlocked' | 'nativeProviders' | 'shareScope' | 'exceptions'>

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
  extra,
  icon,
  mono = false,
}: {
  name: string
  detail: string
  /** The detail is an address or command, set in monospace; prose descriptions are not. */
  mono?: boolean
  /** What kind of thing it is, as a small tile before the name so a long list scans by shape. */
  icon?: ReactNode
  item: Shareable
  providers: AgentProvider[]
  sources: ProjectSetupSource[]
  label: string
  disabled: boolean
  onShare(shared: boolean): void
  /** Offered when this project made its own choice: drops it so the all-projects setting applies again. */
  onReset?(): void
  /** An item-specific action beside the switch. */
  extra?: ReactNode
}) {
  const from = t('From {places}', { places: fromText(sources) })
  return (
    // One 36px row, as every list in Customize: where it comes from is on the reach text's hover.
    <div className="settings-row -mx-2 flex h-9 min-w-0 items-center gap-2.5 rounded-(--radius-row) px-2 whitespace-nowrap hover:bg-hover">
      {icon && (
        <span
          aria-hidden
          className="flex size-6 flex-none items-center justify-center rounded-(--radius-chip) bg-fill text-muted-foreground [&_svg]:size-3.5"
        >
          {icon}
        </span>
      )}
      <strong className="flex-none truncate font-medium [max-width:40%]">{name}</strong>
      <span
        className={`min-w-0 flex-1 truncate text-caption text-(--text-3) ${mono ? 'font-mono' : ''}`}
        title={detail}
      >
        {detail}
      </span>
      <span className="min-w-0 max-w-[40%] flex-initial truncate text-caption text-muted-foreground" title={from}>
        {reach(item)}
        {!!item.exceptions && (
          <>
            {' · '}
            {t(item.exceptions === 1 ? 'Different in 1 project' : 'Different in {count} projects', {
              count: item.exceptions,
            })}
          </>
        )}
      </span>
      {onReset && item.shareScope === 'project' && (
        <InlineAction disabled={disabled} onClick={onReset}>
          {t('Use the all-projects setting')}
        </InlineAction>
      )}
      {extra}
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

/**
 * Previews what importing a declared server into MCP connector copies (its address or command, never its values) and
 * where it will apply, then asks before saving. Nothing runs and no provider file changes.
 */
function ImportDialog({
  server,
  projectName,
  hostName,
  busy,
  error,
  onCancel,
  onImport,
}: {
  server: ProjectMcpServer
  projectName: string
  hostName: string
  busy: boolean
  error: string
  onCancel(): void
  onImport(providers: AgentProvider[]): void
}) {
  const [providers, setProviders] = useState<AgentProvider[]>([...AGENT_PROVIDERS])
  const secretNames = [...server.envKeys, ...server.headerKeys]
  return (
    <Dialog
      title={t('Connect {name} through Ramu', { name: server.name })}
      confirmLabel={t('Import')}
      busy={busy}
      error={error}
      confirmDisabled={!providers.length}
      onCancel={onCancel}
      onConfirm={() => onImport(providers)}
    >
      <p>{t('Connection host: {host}', { host: hostName })}</p>
      <p>
        {server.transport.type === 'http'
          ? t('Remote server: {target}', { target: server.transport.url })
          : t('Runs on the host: {target}', {
              target: [server.transport.command, ...server.transport.args].join(' '),
            })}
      </p>
      <p>{t('Applies to {project} only. Widen it later in the server’s settings.', { project: projectName })}</p>
      {secretNames.length > 0 && (
        <p>
          {t(
            'Its values for {names} stay in the original file. Ramu does not copy them. Enter them as write-only secrets after importing.',
            { names: secretNames.join(', ') },
          )}
        </p>
      )}
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend>{t('Providers')}</legend>
        {AGENT_PROVIDERS.map((provider) => (
          <Field key={provider} orientation="horizontal">
            <Checkbox
              id={`import-${provider}`}
              checked={providers.includes(provider)}
              onCheckedChange={(checked) =>
                setProviders((current) =>
                  checked ? [...current, provider] : current.filter((entry) => entry !== provider),
                )
              }
            />
            <FieldLabel htmlFor={`import-${provider}`}>{providerName(provider)}</FieldLabel>
          </Field>
        ))}
      </fieldset>
      <p>
        {t(
          'Ramu enables this server for the chosen agents if no extra sign-in or credentials are required. Every tool call still asks before running.',
        )}
      </p>
    </Dialog>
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
          icon={<WandSparkles size={15} />}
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
 * In Customize → Skills and → MCP servers, beneath Ramu's own: what each agent's own folders and config and each
 * project declare, with the one switch that gives an item to every provider and account, for every project or as an
 * exception for one. Changes apply at once, as the rest of Customize does.
 */
export function ProviderFound({ kind }: { kind: 'mcp' | 'skills' }) {
  useLanguage()
  const { id: host, invoke } = useHost()
  const loginsFor = useHostLogins()
  const viewOnly = useViewOnly()
  const hostName = useComputers()?.computers.find((computer) => computer.id === host)?.name ?? t('This host')
  const projects = useQuery({ queryKey: ['mcp-projects', host], queryFn: () => invoke('projects.list') })
  const status = useQuery({ queryKey: ['mcp-settings', host], queryFn: () => invoke('mcpConnectors.status') })
  const [picked, setPicked] = useState<string>()
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [importing, setImporting] = useState<ProjectMcpServer | null>(null)
  const epoch = useRef(0)
  useEffect(() => {
    epoch.current++
    setPicked(undefined)
    setImporting(null)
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
  const mcp = (scopeName: 'user' | 'project') => (data?.mcp ?? []).filter((server) => server.scope === scopeName)
  const query = search.trim().toLowerCase()
  const skills = (data?.skills ?? []).filter(
    (skill) => !query || skill.name.toLowerCase().includes(query) || skill.description.toLowerCase().includes(query),
  )
  const skillsIn = (scopeName: 'user' | 'project') => skills.filter((skill) => skill.scope === scopeName)
  const servers = (scopeName: 'user' | 'project') =>
    mcp(scopeName).map((server) => (
      <ShareRow
        key={server.key}
        name={server.name}
        icon={server.transport.type === 'http' ? <Globe size={15} /> : <SquareTerminal size={15} />}
        mono
        detail={
          server.transport.type === 'http'
            ? server.transport.url
            : [server.transport.command, ...server.transport.args].join(' ')
        }
        item={server}
        providers={server.providers}
        sources={server.sources}
        label={t('Share {name} with every provider and account', { name: server.name })}
        disabled={locked}
        onShare={(shared) =>
          void share(server.key, () => invoke('mcpConnectors.share', server.key, shared, projectId ?? undefined))
        }
        extra={
          server.managedConnectionId ? (
            <span className="text-caption text-muted-foreground">{t('Connected through Ramu')}</span>
          ) : projectId ? (
            <Button size="sm" variant="ghost" disabled={locked} onClick={() => setImporting(server)}>
              {t('Connect through Ramu')}
            </Button>
          ) : null
        }
        onReset={
          projectId
            ? () => void share(server.key, () => invoke('mcpConnectors.share', server.key, null, projectId))
            : undefined
        }
      />
    ))
  const skillList = (scopeName: 'user' | 'project') => (
    <Skills
      skills={skillsIn(scopeName)}
      query={query}
      disabled={locked}
      onShare={(name, shared) => void share(name, () => invoke('skills.share', name, shared, projectId ?? undefined))}
      onReset={projectId ? (name) => void share(name, () => invoke('skills.share', name, null, projectId)) : undefined}
    />
  )
  const count = kind === 'mcp' ? (data?.mcp.length ?? 0) : (data?.skills.length ?? 0)
  return (
    <section
      className="mt-4 flex flex-col"
      aria-label={t(kind === 'mcp' ? 'In your agents’ config' : 'In your agents’ folders')}
    >
      <SettingsSectionHead
        title={t(kind === 'mcp' ? 'In your agents’ config' : 'In your agents’ folders')}
        help={
          kind === 'mcp'
            ? t(
                'Servers each agent declares in its own files and in your projects. Sharing one gives it to every provider and account; new threads pick it up.',
              )
            : t(
                'Skills in each agent’s own folders and in your projects. Sharing one copies it to every provider and account that lacks it; the original files stay unchanged.',
              )
        }
      />
      {projects.data && projects.data.length > 0 && (
        <SettingsRow className="mb-0">
          <SettingsLabel
            title={t('Applies to')}
            help={
              projectId
                ? t('A switch here makes an exception for {project} only.', { project: projectName ?? '' })
                : t('Every project. Choose one to see its own servers and skills, or to make an exception.')
            }
          />
          <Dropdown
            label={t('Applies to')}
            value={projectId ?? ''}
            options={[
              { value: '', label: t('All projects') },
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
      {/* On the MCP page the notice above already says this; Skills changes need no more, but sharing them does. */}
      {kind === 'skills' && data && status.data?.canAdminister === false && !viewOnly && (
        <p role="note" className={CAPTION}>
          {t(refusal)}
        </p>
      )}
      {!data && !setup.error && (
        <p role="status" className={CAPTION}>
          {t('Loading…')}
        </p>
      )}
      {data && count === 0 && (
        <p className={CAPTION}>
          {t(
            kind === 'mcp'
              ? 'None of your agents declares an MCP server.'
              : 'None of your agents has skills of its own.',
          )}
        </p>
      )}
      {kind === 'skills' && count > 10 && (
        <div className="mt-3">
          <Input
            aria-label={t('Search skills')}
            placeholder={t('Search skills')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      )}
      {kind === 'skills' && count > 0 && skills.length === 0 && (
        <p role="status" className={`${CAPTION} mt-3`}>
          {t('No skills match your search.')}
        </p>
      )}
      {kind === 'mcp' ? (
        <>
          {mcp('user').length > 0 && (
            <Group title={t('Your settings')} help={t('From your own provider files, so every project has them.')}>
              {servers('user')}
            </Group>
          )}
          {mcp('project').length > 0 && (
            <Group
              title={projectName ? t('{project} only', { project: projectName }) : t('This project')}
              help={t('From the project’s repositories and Claude’s per-project list.')}
            >
              {servers('project')}
            </Group>
          )}
          {data?.providerManaged && data.providerManaged.length > 0 && (
            <Group
              title={t('Managed by the provider')}
              help={t(
                'Seen in an earlier thread. Only the provider holds their definitions, so Ramu cannot share them. To share one, add it above as a Ramu MCP server.',
              )}
              action={
                data.providerManaged.some((item) => item.provider === 'claude-code') && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="flex-none"
                    onClick={() => void ramu.invoke('app.openExternal', CLAUDE_CONNECTORS_URL).catch(() => {})}
                  >
                    {t('Manage connectors')}
                  </Button>
                )
              }
            >
              <SettingsCardList>
                {data.providerManaged.map((item) => (
                  <SettingsCard
                    key={`${item.provider}:${item.name}`}
                    title={item.name}
                    actions={
                      <span className={`${CAPTION} flex items-center gap-1.5`}>
                        <ProviderIcon provider={item.provider} size={13} />
                        {providerName(item.provider)}
                      </span>
                    }
                  />
                ))}
              </SettingsCardList>
            </Group>
          )}
          {data && data.diagnostics.length > 0 && (
            <details className={`${CAPTION} mt-4`}>
              <summary className="cursor-pointer select-none">
                {t('{count} files could not be read', { count: data.diagnostics.length })}
              </summary>
              <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0">
                {data.diagnostics.map((item) => (
                  <li key={item.file} className="break-all">
                    {item.file}: {item.message}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      ) : (
        <>
          {skillsIn('user').length > 0 && (
            <Group title={t('Your settings')} help={t('From your own provider folders, so every project has them.')}>
              {skillList('user')}
            </Group>
          )}
          {skillsIn('project').length > 0 && (
            <Group
              title={projectName ? t('{project} only', { project: projectName }) : t('This project')}
              help={t('From the project’s repositories.')}
            >
              {skillList('project')}
            </Group>
          )}
        </>
      )}
      {importing && projectId && (
        <ImportDialog
          server={importing}
          projectName={projectName ?? ''}
          hostName={hostName}
          busy={pending !== null}
          error={error}
          onCancel={() => {
            if (pending === null) setImporting(null)
          }}
          onImport={(providers) =>
            void share(importing.key, async () => {
              const created = await invoke('mcpConnectors.import', importing.key, projectId, providers)
              const logins = await loginsFor(created)
              if (logins.length) await invoke('mcpConnectors.turnOn', created.id, logins).catch(() => {})
              setImporting(null)
            })
          }
        />
      )}
    </section>
  )
}
