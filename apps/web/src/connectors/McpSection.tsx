import { LoadingLine } from '@/components/loading-line'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Globe, Plug, Plus, RefreshCw, SquareTerminal, X } from '@/icons'
import {
  RECOMMENDED_MCP_SERVERS,
  recommendedConnection,
  serverAddress,
  type RecommendedMcpServer,
} from '@ramu/shared/mcpCatalog'
import {
  defaultToolChoice,
  type McpConnectorConnection,
  type McpConnectorInspection,
  type McpConnectorManagement,
  type McpConnectorToolChoice,
  mcpServerIsOn,
  mcpSwitchStep,
} from '@ramu/shared/mcp'
import { mcpProblemView, mcpServerHost, type McpProblemAction } from '@ramu/shared/mcpProblem'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import { ProviderIcon } from '../models/ProviderIcon'
import type { PortableMcpServer, WaitingTool } from '@ramu/shared/toolSync'
import type { AgentProvider, Project } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { Dialog } from '../Menu'
import { ramu } from '../ipc'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import { useHostLogins, useHostPreferences } from './hostLogins'
import { finishSignInFrom, PasteSignInAddress } from './PasteSignInAddress'
import { ConnectionEditor, McpSettings, type Definition } from '../settings/McpSettings'
import { errorText } from '../lib/errors'
import { openToolSettings } from './openToolSettings'
import { AvailableOn, mcpLogins, RemoveElsewhere, useRemoveElsewhere, useToolSync, WaitingTools } from './toolSync'
import { t, useLanguage } from '../i18n'
import { useAdminister } from '../settings/administerNote'
import { SafetyCheck } from './SafetyCheck'
import { EVERY_USE, UseFor, useChatApps, type ChatAppChoice, type UseChoice } from './UseFor'
import { placeOfScope, scopeForPlace } from '@ramu/shared/chatAppTools'
import { brandOf } from '@ramu/shared/brands'
import { displayName } from '@ramu/shared/browseCatalog'
import { ToolSettingsHeader, ExtensionGrid, ExtensionIcon, ExtensionItem, Quiet, SectionTitle } from './parts'
import { ProviderFound } from './ProviderFound'
import { cn } from 'cn'
import type { AdministerBlock } from '@ramu/shared/devicePermissions'
import { onHostChanges } from '../workspace/hostChanges'

type Entry = McpConnectorManagement['connections'][number]

/** A tool's Ask / Allow / Off: the segmented control at its smallest, to fit the detail column. */
const TOOL_CHOICE_CLASS = 'h-5 min-h-5 px-[7px] text-[length:var(--font-micro)]'

/** Why a connector's server has no Edit or Remove of its own. */
const connectorOwns = (name: string) =>
  t('Comes with the {0} connector: it updates, turns off and is removed with it.', { '0': displayName(name) })

const iconOf = (connection: McpConnectorConnection) =>
  connection.transport.type === 'http' ? <Globe size={16} /> : <SquareTerminal size={16} />

/**
 * MCP servers: each one is turned on for every agent in one step (checked once, every login given its tools), with
 * each tool asking on every call unless the person lets it run. Recommended servers add in one click.
 */
export function McpSection({
  open: requested,
  add: addAsked,
  onTaken,
}: {
  open?: { id: string } | null
  /** A recommended server asked for from Browse, opened on its add screen. A new object each time. */
  add?: { name: string } | null
  /** Called once `open` or `add` is on screen, so closing it is final. */
  onTaken: () => void
}) {
  useLanguage()
  const { invoke, isLocal } = useHost()
  const { on } = useHostRuntime()
  const ws = useWorkspace()
  const [status, setStatus] = useState<
    (McpConnectorManagement & { canAdminister: boolean; administerBlock?: AdministerBlock }) | null
  >(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState<{ id: string; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [editing, setEditing] = useState<McpConnectorConnection | 'new' | null>(null)
  const [signingIn, setSigningIn] = useState<string | null>(null)
  const pendingSignIn = useRef<McpConnectorConnection | null>(null)
  const { status: sync } = useToolSync()
  const [received, setReceived] = useState<WaitingTool | null>(null)
  const [adding, setAdding] = useState<RecommendedMcpServer | null>(null)
  const chatApps = useChatApps(invoke)
  useEffect(() => {
    if (!requested) return
    setOpenId(requested.id)
    onTaken()
  }, [requested, onTaken])
  useEffect(() => {
    if (!addAsked) return
    const server = RECOMMENDED_MCP_SERVERS.find((entry) => entry.name === addAsked.name)
    if (server) setAdding(server)
    onTaken()
  }, [addAsked, onTaken])
  const load = useCallback(() => {
    void invoke('mcpConnectors.status').then(setStatus, (reason) => setError({ id: 'page', text: errorText(reason) }))
  }, [invoke])
  const loginsFor = useHostLogins()
  const preferences = useHostPreferences()
  useEffect(() => onHostChanges(on, [], load), [on, load])
  useEffect(() => {
    load()
    void invoke('projects.list').then(setProjects, () => {})
    return on('mcp:changed', () => {
      setSigningIn(null)
      const pending = pendingSignIn.current
      if (pending) {
        pendingSignIn.current = null
        void (async () => {
          const refreshed = await invoke('mcpConnectors.status').catch(() => null)
          const entry = refreshed?.connections.find((item) => item.connection.id === pending.id)
          if (
            entry &&
            entry.connection.enabled &&
            entry.status !== 'sign-in-required' &&
            entry.status !== 'insufficient-permission' &&
            !entry.granted?.length
          ) {
            const logins = await loginsFor(entry.connection)
            if (logins.length) await invoke('mcpConnectors.turnOn', entry.connection.id, logins).catch(() => {})
          }
          load()
        })()
        return
      }
      load()
    })
  }, [load, invoke, on, loginsFor])
  /** Whether the server's own state already says this, in the person's language and with what to do about it. */
  const told = useCallback(
    async (id: string, text: string) => {
      const fresh = await invoke('mcpConnectors.status').catch(() => null)
      if (fresh) setStatus(fresh)
      return fresh?.connections.some((entry) => entry.connection.id === id && entry.reason === text) === true
    },
    [invoke],
  )
  const act = async (id: string, work: () => Promise<unknown>) => {
    setBusy(id)
    setError(null)
    try {
      await work()
    } catch (reason) {
      const text = errorText(reason)
      if (!(await told(id, text))) setError({ id, text })
    } finally {
      setBusy(null)
      load()
    }
  }
  // A server copied from another host turns on with that host's tools on: the host kept its choices.
  const turnOn = (connection: McpConnectorConnection, choices?: Record<string, McpConnectorToolChoice>) =>
    act(connection.id, async () => invoke('mcpConnectors.turnOn', connection.id, await loginsFor(connection), choices))
  const signIn = (connection: McpConnectorConnection) =>
    act(connection.id, async () => {
      const started = await invoke('mcpConnectors.signIn', connection.id)
      if (started) {
        pendingSignIn.current = connection
        setSigningIn(connection.id)
        await ramu.invoke('app.openExternal', started.url)
      } else {
        const logins = await loginsFor(connection)
        if (logins.length) await invoke('mcpConnectors.turnOn', connection.id, logins).catch(() => {})
      }
    })
  const add = (definition: Definition) =>
    act('new', async () => {
      const saved = await invoke('mcpConnectors.save', definition)
      setEditing(null)
      setAdding(null)
      // A server is useful only once it is on; a sign-in it needs is asked for next.
      await invoke('mcpConnectors.turnOn', saved.id, await loginsFor(saved)).catch(() => {})
      setOpenId(saved.id)
    })
  /**
   * A server another host sent: added as it is there, then turned on with the same tools on, unless it needs a secret
   * or a command this host lacks, which open next.
   */
  const addReceived = (entry: WaitingTool) =>
    act(entry.key, async () => {
      const added = await invoke('toolSync.addServer', entry.key)
      setReceived(null)
      if (added.connectHere || added.secrets.length) {
        setEditing(added.connection)
        return
      }
      const logins = await loginsFor(added.connection)
      if (logins.length) await invoke('mcpConnectors.turnOn', added.connection.id, logins).catch(() => {})
      setOpenId(added.connection.id)
    })
  const addRecommended = (server: RecommendedMcpServer, use: UseChoice) => {
    const definition = recommendedConnection(server, null, use.providers)
    return add({ ...definition, scope: scopeForPlace(definition.scope, use.place, use.channels) })
  }
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const fits = (text: string) => words.every((word) => text.toLowerCase().includes(word))
  const connections = (status?.connections ?? []).filter(
    (entry) =>
      !entry.connection.split &&
      fits(
        `${entry.connection.name} ${entry.connection.transport.type === 'http' ? entry.connection.transport.url : entry.connection.transport.command}`,
      ),
  )
  const added = new Set(
    (status?.connections ?? []).map((entry) =>
      entry.connection.transport.type === 'http' ? serverAddress(entry.connection.transport.url) : '',
    ),
  )
  const recommended = RECOMMENDED_MCP_SERVERS.filter(
    (server) => !added.has(serverAddress(server.url)) && fits(`${server.name} ${server.description}`),
  )
  const canAdminister = status?.canAdminister === true
  const open = status?.connections.find((entry) => entry.connection.id === openId) ?? null
  const describe = (entry: Entry) => {
    const agents = [...new Set((entry.granted ?? []).map((login) => login.provider))]
    if (entry.status === 'disabled') return t('Off')
    const problem = mcpProblemView(entry, t)
    if (problem) return problem.state
    if (agents.length)
      return [
        agents.length === AGENT_PROVIDERS.length ? t('On for every agent') : agents.map(providerName).join(', '),
        entry.toolCount ? t('{0} tools', { '0': entry.toolCount }) : '',
      ]
        .filter(Boolean)
        .join(' · ')
    return t('Not on yet')
  }
  const action = (entry: Entry) => {
    const { connection } = entry
    if (busy === connection.id)
      return <RefreshCw size={15} className="animate-spin text-muted-foreground" aria-label={t('Working…')} />
    if (entry.status === 'disabled') return null
    const fix = mcpProblemView(entry, t)?.action
    // A key or an address is changed in the details, which the row opens.
    if (fix === 'edit' || fix === 'connector') return null
    if (fix === 'sign-in')
      return (
        <Button size="sm" variant="outline" disabled={!canAdminister} onClick={() => void signIn(connection)}>
          {t('Sign in')}
        </Button>
      )
    if (!entry.granted?.length)
      return (
        <Button
          size="sm"
          variant="outline"
          disabled={!canAdminister || busy !== null}
          onClick={() => void turnOn(connection)}
        >
          {t('Turn on')}
        </Button>
      )
    return null
  }
  return (
    <div className="flex flex-col">
      <ToolSettingsHeader
        title={t('MCP servers')}
        description={t('Tools from other services, for every agent. Each tool asks before it runs unless you let it.')}
        query={query}
        onQuery={setQuery}
        placeholder={t('Search MCP servers')}
        actions={
          <Button size="sm" variant="outline" disabled={!canAdminister} onClick={() => setEditing('new')}>
            <Plus size={14} />
            {t('Add server')}
          </Button>
        }
      />
      {error?.id === 'page' && <Quiet alert>{error.text}</Quiet>}
      {/* A server's details open beside the list, so its tools are set without losing the list. */}
      <div className={cn('grid min-w-0 border-t border-line', open && 'grid-cols-[minmax(0,1fr)_340px]')}>
        <div className={cn('flex min-w-0 flex-col pb-2', open && 'border-r border-line pr-4')}>
          {!status ? (
            <LoadingLine label={t('Loading MCP servers…')} />
          ) : (
            <>
              <WaitingTools
                kind="mcp"
                status={sync}
                busy={busy}
                onReview={setReceived}
                onRemove={(entry) => {
                  const here = (status?.connections ?? []).find(
                    (item) => item.connection.name === entry.tool.name && !item.connection.split && !item.connector,
                  )
                  if (here) void act(entry.key, () => invoke('mcpConnectors.remove', here.connection.id))
                }}
              />
              <SectionTitle title={t('Your servers')} count={connections.length} />
              {connections.length ? (
                <ExtensionGrid label={t('Your servers')}>
                  {connections.map((entry) => (
                    <ExtensionItem
                      key={entry.connection.id}
                      name={entry.connection.name}
                      icon={brandOf(entry.connection.name) ? undefined : iconOf(entry.connection)}
                      subtitle={
                        error?.id === entry.connection.id ? (
                          <span className="text-bad">{error.text}</span>
                        ) : (
                          describe(entry)
                        )
                      }
                      muted={entry.status === 'disabled'}
                      badge={
                        signingIn === entry.connection.id ? (
                          <Badge variant="outline">{t('Signing in…')}</Badge>
                        ) : entry.connector ? (
                          <Badge variant="outline" title={connectorOwns(entry.connector.name)}>
                            <Plug size={11} aria-hidden />
                            {displayName(entry.connector.name)}
                          </Badge>
                        ) : undefined
                      }
                      selected={entry.connection.id === openId}
                      onOpen={() => setOpenId(entry.connection.id)}
                      action={action(entry)}
                    />
                  ))}
                </ExtensionGrid>
              ) : (
                <Quiet>{query ? t('No server matches.') : t('No servers yet. Add one below or your own.')}</Quiet>
              )}
              {recommended.length > 0 && (
                <>
                  <SectionTitle
                    title={t('Recommended')}
                    help={t('Hosted by each service; you sign in with your own account.')}
                  />
                  <ExtensionGrid label={t('Recommended')}>
                    {recommended.map((server) => (
                      <ExtensionItem
                        key={server.url}
                        name={server.name}
                        title={server.title}
                        subtitle={server.description}
                        onOpen={() => setAdding(server)}
                        action={
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={t('Add {name}', { name: server.title })}
                            disabled={!canAdminister || busy !== null}
                            onClick={() => setAdding(server)}
                          >
                            {t('Add')}
                          </Button>
                        }
                      />
                    ))}
                  </ExtensionGrid>
                </>
              )}
            </>
          )}
          <SectionTitle title={t('Accounts and server settings')} />
          <McpSettings />
          <ProviderFound kind="mcp" />
        </div>
        {open && (
          <ServerDetail
            key={open.connection.id}
            entry={open}
            sync={sync}
            projects={projects}
            chatApps={chatApps}
            busy={busy}
            error={error?.id === open.connection.id ? error.text : null}
            told={told}
            canAdminister={canAdminister}
            logins={mcpLogins(preferences, open.connection)}
            onClose={() => setOpenId(null)}
            onEdit={() => setEditing(open.connection)}
            onSignIn={() => void signIn(open.connection)}
            onPasteAddress={
              !isLocal && signingIn === open.connection.id
                ? (address) => void act(open.connection.id, () => finishSignInFrom(invoke, open.connection.id, address))
                : undefined
            }
            onApply={(choices) => void turnOn(open.connection, choices)}
            onEnabled={(enabled) => {
              const { id, hostId: _host, revision: _revision, ...definition } = open.connection
              const step = mcpSwitchStep(open, enabled)
              // One that waits for a key has no sign-in page: turning it on tries again and says so.
              if (step === 'sign-in' && mcpProblemView(open, t)?.action === 'sign-in')
                return void signIn(open.connection)
              void act(id, async () => {
                if (step === 'save' || !open.connection.enabled)
                  await invoke('mcpConnectors.save', { ...definition, enabled }, id)
                if (step !== 'save') await invoke('mcpConnectors.turnOn', id, await loginsFor(open.connection))
              })
            }}
            onUse={(use) => {
              const { id: _id, hostId: _host, revision: _revision, ...definition } = open.connection
              const scope = scopeForPlace(definition.scope, use.place, use.channels)
              // Where it works alone keeps every login's tool choices; another agent needs its own turn on below.
              if (use.providers.join() === definition.providers.join()) {
                void act(open.connection.id, () => invoke('mcpConnectors.setScope', open.connection.id, scope))
                return
              }
              void act(open.connection.id, async () => {
                const saved = await invoke(
                  'mcpConnectors.save',
                  { ...definition, providers: use.providers, scope },
                  open.connection.id,
                )
                // An agent just added gets the tools the others have; its own login is asked for next if it needs one.
                const logins = await loginsFor(saved)
                if (open.granted?.length && logins.length)
                  await invoke('mcpConnectors.turnOn', saved.id, logins).catch(() => {})
              })
            }}
            onRemove={() =>
              void act(open.connection.id, async () => {
                await invoke('mcpConnectors.remove', open.connection.id)
                setOpenId(null)
              })
            }
          />
        )}
      </div>
      {adding && (
        <AddRecommended
          server={adding}
          projects={projects}
          chatApps={chatApps}
          busy={busy === 'new'}
          error={error?.id === 'new' ? error.text : null}
          canAdminister={canAdminister}
          onCancel={() => {
            setAdding(null)
            setError(null)
          }}
          onAdd={(use) => void addRecommended(adding, use)}
        />
      )}
      {received && received.tool.kind === 'mcp' && (
        <ReceivedServer
          entry={received}
          server={received.tool}
          busy={busy === received.key}
          error={error?.id === received.key ? error.text : null}
          canAdminister={canAdminister}
          onCancel={() => setReceived(null)}
          onAdd={() => void addReceived(received)}
        />
      )}
      {editing && (
        <ConnectionEditor
          initial={editing === 'new' ? undefined : editing}
          projects={projects}
          chatApps={chatApps}
          defaultProject={
            projects.some((project) => project.id === ws.composing) ? (ws.composing ?? undefined) : undefined
          }
          hostName={t('this host')}
          busy={busy === 'new' || (editing !== 'new' && busy === editing.id)}
          error={
            error && (error.id === 'new' || (editing !== 'new' && error.id === editing.id)) ? error.text : undefined
          }
          onSave={(definition) =>
            editing === 'new'
              ? void add(definition)
              : void act(editing.id, async () => {
                  await invoke('mcpConnectors.save', definition, editing.id)
                  setEditing(null)
                })
          }
          onCancel={() => setEditing(null)}
          onSetCredential={(name, value) =>
            editing !== 'new' &&
            void act(editing.id, () => invoke('mcpConnectors.setCredential', editing.id, name, value))
          }
          onRemoveCredential={(name) =>
            editing !== 'new' && void act(editing.id, () => invoke('mcpConnectors.removeCredential', editing.id, name))
          }
        />
      )}
    </div>
  )
}

/** A recommended server before it is added: what it is, and which agents use it and where. */
function AddRecommended({
  server,
  projects,
  chatApps,
  busy,
  error,
  canAdminister,
  onCancel,
  onAdd,
}: {
  server: RecommendedMcpServer
  projects: Project[]
  chatApps: ChatAppChoice[]
  busy: boolean
  error: string | null
  canAdminister: boolean
  onCancel: () => void
  onAdd: (use: UseChoice) => void
}) {
  useLanguage()
  const refusal = useAdminister().note
  const [use, setUse] = useState<UseChoice>(EVERY_USE)
  return (
    <Dialog
      title={t('Add {name}', { name: server.title })}
      confirmLabel={server.signIn ? t('Add and sign in') : t('Add')}
      confirmDisabled={!canAdminister}
      busy={busy}
      error={error ?? (canAdminister ? null : t(refusal))}
      onConfirm={() => onAdd(use)}
      onCancel={onCancel}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <p className="m-0 text-control text-muted-foreground">{server.description}</p>
        <p className="m-0 truncate font-mono text-caption text-muted-foreground" title={server.url}>
          {server.url}
        </p>
        <UseFor value={use} onChange={setUse} projects={projects} chatApps={chatApps} disabled={busy} />
        <p className="m-0 text-caption text-muted-foreground">
          {server.signIn
            ? t(
                'Hosted by {0}. You sign in with your own account next; every tool asks before it runs until you let it.',
                {
                  0: server.title,
                },
              )
            : t('Hosted by {0}. Every tool asks before it runs until you let it.', { 0: server.title })}
        </p>
      </div>
    </Dialog>
  )
}

/** A server another host sent, before it is added here: what it runs, which tools are on there, and what it needs. */
function ReceivedServer({
  entry,
  server,
  busy,
  error,
  canAdminister,
  onCancel,
  onAdd,
}: {
  entry: WaitingTool
  server: PortableMcpServer
  busy: boolean
  error: string | null
  canAdminister: boolean
  onCancel: () => void
  onAdd: () => void
}) {
  useLanguage()
  const refusal = useAdminister().note
  const { transport } = server
  const secrets = transport.type === 'http' ? transport.headers : transport.env
  const on = Object.entries(server.tools).filter(([, choice]) => choice !== 'off')
  return (
    <Dialog
      title={t('Add {name}', { name: displayName(server.name) })}
      confirmLabel={t('Add')}
      confirmDisabled={!canAdminister}
      busy={busy}
      error={error ?? (canAdminister ? null : t(refusal))}
      onConfirm={onAdd}
      onCancel={onCancel}
    >
      <div className="flex min-w-0 flex-col gap-2 text-control">
        <p className="m-0 text-muted-foreground">{t('From {0}', { 0: entry.from })}</p>
        <code className="block rounded-(--radius-s) bg-fill px-3 py-2 text-caption break-all">
          {transport.type === 'http' ? transport.url : [transport.command, ...transport.args].join(' ')}
        </code>
        {transport.type === 'stdio' && transport.cwd !== '~' && (
          <p className="m-0 text-caption text-muted-foreground">{t('Runs in {0}', { 0: transport.cwd })}</p>
        )}
        {entry.state === 'connect-here' && transport.type === 'stdio' && (
          <p className="m-0 text-caption text-bad">
            {t('{0} is not on this host. It is added turned off; install it, then turn the server on.', {
              0: transport.command,
            })}
          </p>
        )}
        <p className="m-0">
          {on.length
            ? t('Turned on with the same tools as there: {0}', {
                0: on.map(([name, choice]) => (choice === 'allow' ? name : `${name} (${t('asks')})`)).join(', '),
              })
            : t('Its tools are chosen here once it connects.')}
        </p>
        {secrets.length > 0 && (
          <p className="m-0 text-caption text-muted-foreground">
            {t('Enter {0} on this host next. Secrets never leave the host they were entered on.', {
              0: secrets.join(', '),
            })}
          </p>
        )}
      </div>
    </Dialog>
  )
}

/**
 * One server, beside the list: whether it is on, which agents use it and where, and its tools, each asking before it
 * runs, running without asking, or left off. Check connection reads the tools again from the server.
 */
function ServerDetail({
  entry,
  sync,
  projects,
  chatApps,
  busy,
  error,
  told,
  canAdminister,
  logins,
  onClose,
  onEdit,
  onSignIn,
  onPasteAddress,
  onApply,
  onEnabled,
  onUse,
  onRemove,
}: {
  entry: Entry
  sync: ReturnType<typeof useToolSync>['status']
  projects: Project[]
  chatApps: ChatAppChoice[]
  busy: string | null
  error: string | null
  told: (id: string, text: string) => Promise<boolean>
  canAdminister: boolean
  logins: { provider: AgentProvider; accountId: string }[]
  onClose: () => void
  onEdit: () => void
  onSignIn: () => void
  /** Set while this server's sign-in is open here but returns to another computer. */
  onPasteAddress?: (address: string) => void
  onApply: (choices: Record<string, McpConnectorToolChoice>) => void
  onEnabled: (enabled: boolean) => void
  onUse: (use: UseChoice) => void
  onRemove: () => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const { connection } = entry
  const elsewhere = useRemoveElsewhere(`mcp:${connection.name}`, sync)
  const [tools, setTools] = useState<McpConnectorInspection['tools'] | null>(null)
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState<string | null>(null)
  const [choices, setChoices] = useState<Record<string, McpConnectorToolChoice>>({})
  const [confirmRemove, setConfirmRemove] = useState(false)
  const granted = entry.granted?.[0]
  const problem = mcpProblemView(entry, t)
  const check = useCallback(async () => {
    const first = logins[0]
    if (!first) {
      setCheckError(t('No agent this server is offered to is signed in here.'))
      return
    }
    setChecking(true)
    setCheckError(null)
    try {
      const inspection = await invoke('mcpConnectors.check', connection.id, {
        ...first,
        projectId: connection.scope.hostWide ? null : (connection.scope.projectIds[0] ?? null),
      })
      setTools(inspection.tools)
    } catch (reason) {
      const text = errorText(reason)
      if (!(await told(connection.id, text))) setCheckError(text)
    } finally {
      setChecking(false)
    }
  }, [invoke, connection, logins, told])
  useEffect(() => {
    if (connection.enabled && entry.status !== 'sign-in-required') void check()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- checks once when the server's details open
  }, [connection.id])
  // Signed in again: its tools are read without another press.
  const waited = useRef(false)
  useEffect(() => {
    if (entry.status === 'sign-in-required') waited.current = true
    else if (waited.current && entry.status === 'not-connected') {
      waited.current = false
      if (entry.granted?.length) void check()
    }
  }, [entry.status, entry.granted, check])
  // A server copied from another host starts on that host's choices, the rest off.
  const asThere = sync?.asThere[connection.id]
  const current = (name: string, tool: McpConnectorInspection['tools'][number]): McpConnectorToolChoice =>
    choices[name] ??
    (granted
      ? (() => {
          const kept = granted.tools.find((entry) => entry.name === name)
          return kept ? (kept.approval === 'connection' ? 'allow' : 'ask') : 'off'
        })()
      : asThere
        ? (asThere[name] ?? 'off')
        : defaultToolChoice(tool))
  const agents = [...new Set((entry.granted ?? []).map((login) => login.provider))]
  const full =
    connection.transport.type === 'http'
      ? connection.transport.url
      : [connection.transport.command, ...connection.transport.args].join(' ')
  // A command reads by its name and an address by its host, the part that fits; the whole is on hover.
  const shown =
    connection.transport.type === 'http'
      ? mcpServerHost(connection)
      : [connection.transport.command.split(/[\\/]/).pop(), ...connection.transport.args].join(' ')
  const working = busy === connection.id
  const names = (providers: AgentProvider[]) => providers.map(providerName).join(', ')
  const missing = connection.providers.filter((provider) => !agents.includes(provider))
  const usable = missing.filter((provider) => logins.some((login) => login.provider === provider))
  const off = missing.filter((provider) => !usable.includes(provider))
  /** Who gets it beyond the agents it is on for, only when there is something to explain. */
  const reach = !agents.length
    ? []
    : problem
      ? [t('{0} get its tools back once this is fixed.', { 0: names(agents) })]
      : [
          usable.length ? t('Not on yet for {0}. Save below turns it on for them.', { 0: names(usable) }) : '',
          off.length ? t('Also for {0}, once turned on in Settings.', { 0: names(off) }) : '',
        ].filter(Boolean)
  const fixes: Record<McpProblemAction, { label: string; run: () => void }> = {
    'sign-in': { label: t('Sign in'), run: onSignIn },
    'try-again': { label: t('Try again'), run: () => void check() },
    edit: { label: t('Edit'), run: onEdit },
    connector: {
      label: t('Manage connectors'),
      run: () => entry.connector && openToolSettings('connectors', entry.connector.id),
    },
  }
  const fix = problem?.action ? fixes[problem.action] : null
  return (
    <aside
      aria-label={displayName(connection.name)}
      className="server-detail flex min-w-0 flex-col gap-2.5 pt-3 pb-4 pl-4"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <ExtensionIcon
          name={connection.name}
          icon={brandOf(connection.name) ? undefined : iconOf(connection)}
          size={32}
        />
        <h3 className="m-0 min-w-0 flex-1 truncate text-[length:var(--font-large)] font-semibold">
          {displayName(connection.name)}
        </h3>
        {entry.connector ? (
          // What it runs comes from the connector, so removing or changing it happens there.
          <Button
            size="sm"
            variant="ghost"
            title={connectorOwns(entry.connector.name)}
            onClick={() => openToolSettings('connectors', entry.connector!.id)}
          >
            <Plug size={13} />
            {t('Manage connectors')}
          </Button>
        ) : (
          <>
            <Button size="sm" variant="ghost" disabled={!canAdminister} onClick={onEdit}>
              {t('Edit')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-bad hover:text-bad"
              disabled={!canAdminister}
              onClick={() => setConfirmRemove(true)}
            >
              {t('Remove')}
            </Button>
          </>
        )}
        <Button
          size="icon-sm"
          variant="ghost"
          className="size-6 flex-none"
          aria-label={t('Close details')}
          onClick={onClose}
        >
          <X size={14} />
        </Button>
      </div>
      <p className="m-0 flex min-w-0 items-center gap-1.5 text-caption text-(--text-3)">
        <span className="truncate font-mono" title={full}>
          {shown}
        </span>
        {entry.connector && <span className="flex-none">· {displayName(entry.connector.name)}</span>}
      </p>
      {!entry.connector && !connection.split && <AvailableOn toolKey={`mcp:${connection.name}`} status={sync} />}
      <div className="flex flex-col gap-1.5 rounded-(--radius-row) px-2.5 py-2 shadow-[inset_0_0_0_1px_var(--line)]">
        <div className="flex min-h-[22px] items-center gap-2">
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-control text-foreground">
            {connection.enabled &&
              !problem &&
              agents.map((provider) => <ProviderIcon key={provider} provider={provider} size={13} />)}
            {!connection.enabled
              ? t('Off')
              : problem
                ? problem.state
                : agents.length
                  ? agents.length === AGENT_PROVIDERS.length
                    ? t('On for every agent')
                    : t('On for {0}', { '0': agents.map(providerName).join(', ') })
                  : t('Not on yet')}
          </span>
          <Switch
            aria-label={t('Use {name}', { name: connection.name })}
            checked={mcpServerIsOn(entry)}
            disabled={!canAdminister || busy !== null}
            onCheckedChange={onEnabled}
          />
        </div>
        {problem && (
          <div role="status" className="flex items-center justify-between gap-3 pb-1 text-caption">
            <span className="min-w-0 text-muted-foreground">{problem.text}</span>
            {fix && (
              <Button
                size="sm"
                variant="outline"
                className="flex-none"
                disabled={!canAdminister || checking || working}
                onClick={fix.run}
              >
                {fix.label}
              </Button>
            )}
          </div>
        )}
        {connection.enabled &&
          reach.map((line) => (
            <span key={line} className="text-caption text-(--text-3)">
              {line}
            </span>
          ))}
        {entry.connector ? null : connection.scope.projectIds.length > 1 ? (
          <span className="text-caption text-(--text-3)">
            {t('Used in {0} projects. Change them with Edit.', { 0: connection.scope.projectIds.length })}
          </span>
        ) : (
          <UseFor
            value={{
              providers: AGENT_PROVIDERS.filter((provider) => connection.providers.includes(provider)),
              ...placeOfScope(connection.scope),
            }}
            onChange={onUse}
            projects={projects}
            chatApps={chatApps}
            disabled={!canAdminister || busy !== null}
          />
        )}
      </div>
      {onPasteAddress && <PasteSignInAddress onSubmit={onPasteAddress} />}
      <div className="mt-0.5 flex items-center gap-2">
        <span className="text-caption font-semibold text-(--text-3)">{t('Tools')}</span>
        {tools && <span className="text-micro font-medium text-(--text-3) tabular-nums">{tools.length}</span>}
        <span className="min-w-0 flex-1" />
        <Button size="sm" variant="outline" disabled={checking || !connection.enabled} onClick={() => void check()}>
          <RefreshCw size={13} className={checking ? 'animate-spin' : undefined} />
          {t('Check connection')}
        </Button>
      </div>
      {checkError ? (
        <p role="alert" className="m-0 text-caption text-bad">
          {checkError}
        </p>
      ) : problem ? null : !tools ? (
        <p className="m-0 text-caption text-(--text-3)">
          {checking ? t('Connecting…') : t('Check the connection to see its tools.')}
        </p>
      ) : (
        <>
          <ul className="m-0 flex max-h-[420px] list-none flex-col overflow-auto p-0" aria-label={t('Tools')}>
            {tools.map((tool) => (
              <li key={tool.name} className="flex h-[30px] flex-none items-center gap-2">
                <span
                  className="min-w-0 flex-1 truncate font-mono text-caption text-foreground"
                  title={tool.description || undefined}
                >
                  {tool.name}
                </span>
                <SegmentedControl
                  size="sm"
                  aria-label={t('{0}: when it runs', { '0': tool.name })}
                  value={[current(tool.name, tool)]}
                  onValueChange={(values) =>
                    values[0] && setChoices({ ...choices, [tool.name]: values[0] as McpConnectorToolChoice })
                  }
                >
                  <SegmentedItem value="ask" className={TOOL_CHOICE_CLASS} title={t('Asks you before each call')}>
                    {t('Ask')}
                  </SegmentedItem>
                  <SegmentedItem value="allow" className={TOOL_CHOICE_CLASS} title={t('Runs without asking')}>
                    {t('Allow')}
                  </SegmentedItem>
                  <SegmentedItem value="off" className={TOOL_CHOICE_CLASS} title={t('Agents do not get it')}>
                    {t('Off')}
                  </SegmentedItem>
                </SegmentedControl>
              </li>
            ))}
          </ul>
          <p className="m-0 border-t border-line pt-1 text-caption text-(--text-3)">
            {t('Ask asks before each call, Allow runs without asking, Off hides it.')}
          </p>
        </>
      )}
      <SafetyCheck
        target={{
          kind: 'mcp',
          connectionId: connection.id,
          ...(tools
            ? {
                tools: tools.slice(0, 300).map((tool) => ({
                  name: tool.name.slice(0, 200),
                  ...(tool.description ? { description: tool.description.slice(0, 4000) } : {}),
                })),
              }
            : {}),
        }}
        disabled={checking}
      />
      {error && (
        <p role="alert" className="m-0 text-caption text-bad">
          {error}
        </p>
      )}
      {/* The tool choices are a draft until applied: Save keeps them, Turn on gives a new server its first ones. */}
      <div className="flex justify-end">
        <Button
          size="sm"
          variant="default"
          disabled={!canAdminister || !connection.enabled || !tools?.length || working}
          onClick={() =>
            onApply(Object.fromEntries((tools ?? []).map((tool) => [tool.name, current(tool.name, tool)])))
          }
        >
          {working && <RefreshCw size={13} className="animate-spin" aria-hidden />}
          {granted ? t('Save') : t('Turn on')}
        </Button>
      </div>
      {confirmRemove && (
        <Dialog
          title={t('Remove {name}?', { name: connection.name })}
          confirmLabel={t('Remove')}
          danger
          busy={working}
          onCancel={() => setConfirmRemove(false)}
          onConfirm={() => void elsewhere.before().then(onRemove)}
        >
          <p className="m-0 text-control">
            {t('Agents lose its tools, and its saved sign-in is deleted from this host.')}
          </p>
          <RemoveElsewhere control={elsewhere} />
        </Dialog>
      )}
    </aside>
  )
}
