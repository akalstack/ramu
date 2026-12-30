import { ToolsChoice } from './ToolsChoice'
import { LoadingLine } from '@/components/loading-line'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, Plug, Plus } from '@/icons'
import { Spinner } from '@/components/ui/spinner'
import {
  RECOMMENDED_MCP_SERVERS,
  recommendedConnection,
  serverAddress,
  type RecommendedMcpServer,
} from '@ramu/shared/mcpCatalog'
import {
  type McpConnectorConnection,
  type McpConnectorManagement,
  mcpServerIsOn,
  mcpSignInMark,
  mcpSignInsEnded,
  mcpSwitchStep,
  readyToTurnOn,
  type McpSignInsOpen,
} from '@ramu/shared/mcp'
import {
  askingChoices,
  importable,
  importScope,
  LOGINS_REMOVED,
  loginsAdded,
  loginsWaiting,
  mcpUsersText,
  placeText,
  sharedBeforeText,
  tidyLogins,
  type FoundMcpServer,
  type FoundMcpServers,
  type McpUse,
} from '@ramu/shared/mcpUse'
import { mcpProblemView } from '@ramu/shared/mcpProblem'
import type { PortableMcpServer, WaitingTool } from '@ramu/shared/toolSync'
import type { Project } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Badge } from '@/components/ui/badge'
import { InlineAction } from '@/components/inline-action'
import { OlderRamuNote } from '@/components/older-ramu-note'
import { Dialog } from '../Menu'
import { ramu } from '../ipc'
import { useHost, useHostConnection } from '../workspace/HostProvider'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import { useHostLogins, useHostPreferences } from './hostLogins'
import { useHostWork } from './hostWork'
import { useLoginNames, type LoginNames } from './loginNames'
import { finishSignInFrom } from './PasteSignInAddress'
import { ConnectionEditor, type Definition } from './ConnectionEditor'
import { ImportServers } from './ImportServers'
import { connectorOwns, iconOf, McpServerDetail } from './McpServerDetail'
import { errorText } from '../lib/errors'
import { mcpLogins, useToolSync, WaitingTools } from './toolSync'
import { t, useLanguage } from '../i18n'
import { useAdminister } from '../settings/administerNote'
import { EVERY_USE, UseFor, useChatApps, type ChatAppChoice, type UseChoice } from './UseFor'
import { scopeForPlace } from '@ramu/shared/chatAppTools'
import { brandOf } from '@ramu/shared/brands'
import { displayName } from '@ramu/shared/browseCatalog'
import { ToolSettingsHeader, ExtensionGrid, ExtensionItem, Quiet, SectionTitle } from './parts'
import { cn } from 'cn'
import type { AdministerBlock } from '@ramu/shared/devicePermissions'
import { onHostChanges } from '../workspace/hostChanges'

type Entry = McpConnectorManagement['connections'][number]

/** A command by its program's name; the full path is in the server's details. */
const addressOf = ({ transport }: McpConnectorConnection) =>
  transport.type === 'http' ? transport.url : [transport.command.split(/[\\/]/).pop(), ...transport.args].join(' ')

/**
 * MCP servers: each one is turned on for every agent in one step (checked once, every login given its tools), with
 * each tool following the thread's access mode unless the person always allows it. Recommended servers add in one click.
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
  const { id: hostId, invoke, isLocal } = useHost()
  const { name: hostName } = useHostConnection()
  const { on } = useHostRuntime()
  const ws = useWorkspace()
  const [status, setStatus] = useState<
    (McpConnectorManagement & { canAdminister: boolean; administerBlock?: AdministerBlock }) | null
  >(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState<{ id: string; text: string } | null>(null)
  const work = useHostWork()
  const busyOn = (key: string) => key in work.running
  const [openId, setOpenId] = useState<string | null>(null)
  const [editing, setEditing] = useState<McpConnectorConnection | 'new' | null>(null)
  /** Sign-ins started here that have not ended, each tied to its own server. */
  const [signIns, setSignIns] = useState<McpSignInsOpen>({})
  const openSignIns = useRef<McpSignInsOpen>({})
  const waitForSignIns = useCallback((next: McpSignInsOpen) => {
    openSignIns.current = next
    setSignIns(next)
  }, [])
  const { status: sync } = useToolSync()
  const [received, setReceived] = useState<WaitingTool | null>(null)
  const [adding, setAdding] = useState<RecommendedMcpServer | null>(null)
  const [found, setFound] = useState<FoundMcpServers | null>(null)
  const [importing, setImporting] = useState<{ start?: string } | null>(null)
  const [failed, setFailed] = useState<Record<string, string>>({})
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
  const load = useCallback(
    () =>
      invoke('mcpConnectors.status').then(
        (next) => {
          setStatus(next)
          // An older host has no list of what can be imported.
          if (next.loginChoice) void invoke('mcpConnectors.found').then(setFound, () => {})
        },
        (reason) => setError({ id: 'page', text: errorText(reason) }),
      ),
    [invoke],
  )
  const loginsFor = useHostLogins()
  const preferences = useHostPreferences()
  const loginNames = useLoginNames()
  useEffect(() => onHostChanges(on, [], () => void load()), [on, load])
  /** Whether the server's own state already says this, in the person's language and with what to do about it. */
  const told = useCallback(
    async (id: string, text: string) => {
      const fresh = await invoke('mcpConnectors.status').catch(() => null)
      if (fresh) setStatus(fresh)
      const entry = fresh?.connections.find((item) => item.connection.id === id)
      // Still being connected there: the row says so, and its end arrives as a change.
      return entry?.status === 'connecting' || entry?.reason === text
    },
    [invoke],
  )
  const act = (id: string, task: () => Promise<unknown>) => {
    setError((current) => (current?.id === id || current?.id === 'page' ? null : current))
    return work.run(
      id,
      async () => {
        await task()
        // The row offers what the host has now, never the step just taken.
        await load()
      },
      // `told` reads the host's state: a call lost on the way may have done its work there.
      async (reason) => {
        const text = errorText(reason)
        if (!(await told(id, text))) setError({ id, text })
      },
    )
  }
  // A server copied from another host turns on with that host's tools on: the host kept its choices.
  const giveTo = async (connection: McpConnectorConnection, given: Entry['granted'] = []) => {
    const logins = given.length
      ? given.map(({ provider, accountId }) => ({ provider, accountId }))
      : await loginsFor(connection)
    if (!logins.length) throw new Error(t('No agent this server is offered to is signed in here.'))
    try {
      await invoke('mcpConnectors.turnOn', connection.id, logins)
    } catch (reason) {
      // Lost on the way back: it is on there all the same.
      const fresh = await invoke('mcpConnectors.status').catch(() => null)
      if (
        given.length ||
        !fresh?.connections.some((entry) => entry.connection.id === connection.id && mcpServerIsOn(entry))
      )
        throw reason
    }
  }
  /** Gives a server to the logins that have it, or to every login it is for; its row says why when it could not. */
  const turnOn = (connection: McpConnectorConnection, given?: Entry['granted']) =>
    act(connection.id, () => giveTo(connection, given))
  const turnOnNow = useRef(turnOn)
  turnOnNow.current = turnOn
  useEffect(() => {
    void load()
    void invoke('projects.list').then(setProjects, () => {})
    return on('mcp:changed', () => {
      if (!Object.keys(openSignIns.current).length) return void load()
      void invoke('mcpConnectors.status').then(
        (next) => {
          setStatus(next)
          const { ended, still } = mcpSignInsEnded(openSignIns.current, next.connections)
          waitForSignIns(still)
          for (const entry of ended) if (readyToTurnOn(entry)) void turnOnNow.current(entry.connection, entry.granted)
        },
        (reason) => setError({ id: 'page', text: errorText(reason) }),
      )
    })
  }, [load, invoke, on, waitForSignIns])
  /** After a long wait: what the host really has decides whether to go on waiting, to be done, or to start over. */
  const tryAgain = async (id: string) => {
    work.waitOn(id)
    const fresh = await invoke('mcpConnectors.status').catch(() => null)
    if (!fresh) return
    setStatus(fresh)
    const entry = fresh.connections.find((item) => item.connection.id === id)
    if (entry?.status === 'connecting') return
    work.letGo(id)
    if (entry && mcpSwitchStep(entry, true) === 'turn-on') void turnOn(entry.connection)
  }
  /** Imports each ticked server on its own, so one that fails says why while the others are kept. */
  const importServers = (servers: FoundMcpServer[], use: UseChoice) =>
    act('import', async () => {
      const problems: Record<string, string> = {}
      const added: { connection: McpConnectorConnection; ready: boolean }[] = []
      const logins = tidyLogins(use.providers, use.logins)
      for (const server of servers) {
        const choice: McpUse = {
          providers: use.providers,
          ...(logins ? { logins } : {}),
          scope: importScope(server, use.place, use.channels),
        }
        try {
          const connection = await invoke('mcpConnectors.import', server.key, choice)
          added.push({ connection, ready: !server.keys.length })
        } catch (reason) {
          problems[server.key] = errorText(reason)
        }
      }
      setFailed(problems)
      if (!Object.keys(problems).length) setImporting(null)
      if (added.length === 1) setOpenId(added[0]!.connection.id)
      // One still missing a key would only fail to connect; its key is asked for instead.
      // Each connects on its own, holding nothing else up, and its row says why one could not.
      for (const { connection } of added.filter((item) => item.ready)) void turnOn(connection)
    })
  /**
   * Who uses a server and where. Logins that keep it keep their tools; ones just added get the tools the others have,
   * each following the access mode.
   */
  const changeUse = (entry: Entry, use: UseChoice) => {
    const { connection } = entry
    const { id, hostId: _host, revision: _revision, ...definition } = connection
    // Several projects are chosen in the editor, and a connector decides its own.
    const fixed = !!entry.connector || connection.scope.projectIds.length > 1
    const scope = fixed ? connection.scope : scopeForPlace(connection.scope, use.place, use.channels)
    const logins = tidyLogins(use.providers, use.logins)
    const samePeople = use.providers.join() === connection.providers.join()
    void act(id, async () => {
      let saved: McpConnectorConnection
      if (status?.loginChoice)
        saved = await invoke('mcpConnectors.setUse', id, {
          providers: use.providers,
          ...(logins ? { logins } : {}),
          scope,
        })
      else if (samePeople) return invoke('mcpConnectors.setScope', id, scope)
      else saved = await invoke('mcpConnectors.save', { ...definition, providers: use.providers, scope }, id)
      const added = loginsAdded(await loginsFor(connection), await loginsFor(saved))
      if (entry.granted?.length && added.length)
        await invoke('mcpConnectors.turnOn', id, added, askingChoices(entry.granted), 'off')
    })
  }
  const signIn = (connection: McpConnectorConnection) =>
    act(connection.id, async () => {
      const started = await invoke('mcpConnectors.signIn', connection.id)
      const fresh = await invoke('mcpConnectors.status').catch(() => null)
      const entry = fresh?.connections.find((item) => item.connection.id === connection.id)
      if (started) {
        waitForSignIns({ ...openSignIns.current, [connection.id]: mcpSignInMark(entry) })
        await ramu.invoke('app.openExternal', started.url)
      } else if (entry && readyToTurnOn(entry)) await giveTo(connection, entry.granted)
    })
  const add = (definition: Definition) =>
    act('new', async () => {
      const saved = await invoke('mcpConnectors.save', definition)
      setEditing((current) => (current === 'new' ? null : current))
      setAdding(null)
      // A server is useful only once it is on; a sign-in it needs is asked for next.
      setOpenId(saved.id)
      void turnOn(saved)
    })
  /**
   * A server another host sent: added as it is there, then turned on with the same tools on, unless it needs a secret
   * or a command this host lacks, which open next.
   */
  const addReceived = (entry: WaitingTool) =>
    act(entry.key, async () => {
      const added = await invoke('toolSync.addServer', entry.key)
      setReceived((current) => (current === entry ? null : current))
      if (added.connectHere || added.secrets.length) {
        setEditing(added.connection)
        return
      }
      setOpenId(added.connection.id)
      void turnOn(added.connection)
    })
  const addRecommended = (server: RecommendedMcpServer, use: UseChoice) => {
    const definition = recommendedConnection(server, null, use.providers)
    const logins = tidyLogins(use.providers, use.logins)
    return add({
      ...definition,
      ...(logins ? { logins } : {}),
      scope: scopeForPlace(definition.scope, use.place, use.channels),
    })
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
  const openFound = found?.servers.find((server) => server.connectionId === openId)
  const loginsOf = status?.loginChoice ? loginNames : undefined
  // Servers with one name are told apart by their address.
  const names = connections.map((entry) => entry.connection.name.toLowerCase())
  const shared = (found?.servers ?? []).filter(
    (server) => server.shared && !server.connectionId && fits(`${server.name} ${server.address}`),
  )
  const waiting = importable(found?.servers ?? []).filter((server) => !server.shared).length
  const isSigningIn = (entry: Entry) => entry.signingIn ?? entry.connection.id in signIns
  /** Being turned on there already: from another device, or from here before the connection was lost. */
  const connectingFirst = (entry: Entry) => entry.status === 'connecting' && !entry.granted?.length
  const describe = (entry: Entry) => {
    const { connection } = entry
    const sameName = names.filter((name) => name === connection.name.toLowerCase()).length > 1
    const state = (() => {
      if (work.running[connection.id]?.late) return t('Still waiting for {0}', { 0: hostName })
      if (entry.status === 'disabled') return entry.reason === LOGINS_REMOVED ? t(LOGINS_REMOVED) : t('Off')
      if (connectingFirst(entry)) return t('Connecting…')
      if (entry.needs?.length) return t('Needs {0}', { 0: entry.needs.join(', ') })
      const problem = mcpProblemView(entry, t)
      if (problem) return problem.state
      if (entry.turnOnAgain) return t('Changed, turn it on again')
      if (!entry.granted?.length) return t('Not on yet')
      if (entry.changes) return t('Tools changed')
      return entry.toolCount ? t('{0} tools', { '0': entry.toolCount }) : ''
    })()
    return [
      sameName ? addressOf(connection) : '',
      mcpUsersText(connection, preferences.providerBinaries, t),
      placeText(connection.scope, projects, t) ?? '',
      state,
    ]
      .filter(Boolean)
      .join(' · ')
  }
  /** Whether a row or an open dialog says this failure itself. */
  const shownBeside = (id: string) =>
    connections.some((entry) => entry.connection.id === id) ||
    shared.some((server) => server.key === id) ||
    (id === 'new' && (adding !== null || editing === 'new')) ||
    (id === 'import' && importing !== null) ||
    received?.key === id
  const action = (entry: Entry) => {
    const { connection } = entry
    if (work.running[connection.id]?.late)
      return (
        <Button size="sm" variant="outline" onClick={() => void tryAgain(connection.id)}>
          {t('Try again')}
        </Button>
      )
    if (busyOn(connection.id) || connectingFirst(entry))
      return <Spinner className="text-muted-foreground" aria-label={t('Working…')} />
    if (entry.status === 'disabled') return null
    if (entry.needs?.length)
      return (
        <Button size="sm" variant="outline" disabled={!canAdminister} onClick={() => setOpenId(connection.id)}>
          {t(entry.needs.length > 1 ? 'Add keys' : 'Add key')}
        </Button>
      )
    const problem = mcpProblemView(entry, t)
    const fix = problem?.action
    // A key or an address is changed in the details, which the row opens.
    if (fix === 'edit' || fix === 'connector' || fix === 'use-address') return null
    if (fix === 'sign-in')
      return (
        <Button size="sm" variant="outline" disabled={!canAdminister} onClick={() => void signIn(connection)}>
          {t('Sign in')}
        </Button>
      )
    if (!entry.granted?.length)
      return (
        <>
          {entry.offersSignIn && (
            <Button size="sm" variant="ghost" disabled={!canAdminister} onClick={() => void signIn(connection)}>
              {t('Sign in')}
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={!canAdminister} onClick={() => void turnOn(connection)}>
            {problem || error?.id === connection.id ? t('Try again') : t('Turn on')}
          </Button>
        </>
      )
    return null
  }
  const startImport = (start?: string) => {
    setError(null)
    setFailed({})
    setImporting(start ? { start } : {})
  }
  return (
    <div className="flex flex-col">
      <ToolSettingsHeader
        title={t('MCP servers')}
        description={t('Tools from other services, for every agent. They follow each thread’s access mode.')}
        query={query}
        onQuery={setQuery}
        placeholder={t('Search MCP servers')}
        actions={
          <>
            {status?.loginChoice && (
              <Button variant="outline" disabled={!found} onClick={() => startImport()}>
                <Download size={14} />
                {t('Import')}
              </Button>
            )}
            <Button variant="outline" disabled={!canAdminister || busyOn('new')} onClick={() => setEditing('new')}>
              <Plus size={14} />
              {t('Add server')}
            </Button>
          </>
        }
      />
      {error && !shownBeside(error.id) && <Quiet alert>{error.text}</Quiet>}
      {status && !status.loginChoice && <OlderRamuNote hostId={hostId} />}
      {/* A server's details open beside the list, so its tools are set without losing the list; a narrow page shows them in its
          place, and closing them brings it back. */}
      <div className={cn('grid min-w-0 border-t border-line', open && '@[720px]:grid-cols-[minmax(0,1fr)_340px]')}>
        <div className={cn('flex min-w-0 flex-col pb-2', open && 'border-r border-line pr-4 @max-[720px]:hidden')}>
          {!status ? (
            <LoadingLine label={t('Loading MCP servers…')} />
          ) : (
            <>
              <WaitingTools
                kind="mcp"
                status={sync}
                busy={sync?.waiting.find((entry) => busyOn(entry.key))?.key ?? null}
                onReview={setReceived}
                onRemove={(entry) => {
                  const here = (status?.connections ?? []).find(
                    (item) => item.connection.name === entry.tool.name && !item.connection.split && !item.connector,
                  )
                  if (here) void act(entry.key, () => invoke('mcpConnectors.remove', here.connection.id))
                }}
              />
              {status.accessModes && !query && (
                <ToolsChoice
                  every
                  entries={status.connections}
                  disabled={!canAdminister}
                  onChanged={() => void load()}
                />
              )}
              <SectionTitle title={t('Your servers')} count={connections.length} />
              {connections.length ? (
                <ExtensionGrid label={t('Your servers')}>
                  {connections.map((entry) => (
                    <ExtensionItem
                      key={entry.connection.id}
                      name={entry.connection.name}
                      icon={brandOf(entry.connection.name) ? undefined : iconOf(entry.connection.transport)}
                      subtitle={
                        error?.id === entry.connection.id ? (
                          <span className="text-bad">{error.text}</span>
                        ) : (
                          describe(entry)
                        )
                      }
                      muted={entry.status === 'disabled'}
                      badge={
                        isSigningIn(entry) ? (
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
                !shared.length && (
                  <Quiet>{query ? t('No server matches.') : t('No servers yet. Add one below or your own.')}</Quiet>
                )
              )}
              {shared.length > 0 && (
                <ExtensionGrid label={t('Shared before')}>
                  {shared.map((server) => (
                    <ExtensionItem
                      key={server.key}
                      name={server.name}
                      icon={brandOf(server.name) ? undefined : iconOf(server)}
                      subtitle={
                        error?.id === server.key ? (
                          <span className="text-bad">{error.text}</span>
                        ) : (
                          <span title={server.address}>
                            {[server.sameName ? server.address : '', sharedBeforeText(server.shared!, t)]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        )
                      }
                      action={
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={!canAdminister || busyOn(server.key)}
                            aria-label={t('Stop sharing {name}', { name: server.name })}
                            onClick={() => void act(server.key, () => invoke('mcpConnectors.stopSharing', server.key))}
                          >
                            {t('Stop sharing')}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!canAdminister || busyOn(server.key) || busyOn('import') || !!server.blocked}
                            title={server.blocked ? t(server.blocked) : undefined}
                            aria-label={t('Import {name}', { name: server.name })}
                            onClick={() => startImport(server.key)}
                          >
                            {t('Import')}
                          </Button>
                        </>
                      }
                    />
                  ))}
                </ExtensionGrid>
              )}
              {waiting > 0 && !query && (
                <p className="m-0 px-0 py-2 text-caption text-muted-foreground">
                  <InlineAction onClick={() => startImport()}>
                    {t(
                      waiting === 1
                        ? '1 server found in your agents’ settings'
                        : '{count} servers found in your agents’ settings',
                      { count: waiting },
                    )}
                  </InlineAction>
                </p>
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
                            disabled={!canAdminister || busyOn('new')}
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
        </div>
        {open && (
          <McpServerDetail
            key={open.connection.id}
            entry={open}
            entries={status?.connections ?? []}
            sync={sync}
            projects={projects}
            chatApps={chatApps}
            busy={busyOn(open.connection.id) ? open.connection.id : null}
            error={error?.id === open.connection.id ? error.text : null}
            told={told}
            canAdminister={canAdminister}
            accessModes={status?.accessModes === true}
            onChanged={() => void load()}
            logins={mcpLogins(preferences, open.connection)}
            {...(loginsOf ? { loginsOf } : {})}
            {...(openFound ? { found: openFound } : {})}
            signingIn={isSigningIn(open)}
            onClose={() => setOpenId(null)}
            onEdit={() => setEditing(open.connection)}
            onSignIn={() => void signIn(open.connection)}
            onSignInAccount={(connection) => void signIn(connection)}
            onCancelSignIn={() => {
              const { [open.connection.id]: _cancelled, ...rest } = openSignIns.current
              waitForSignIns(rest)
              void invoke('mcpConnectors.cancelSignIn', open.connection.id).catch(() => {})
            }}
            onAct={(work) => void act(open.connection.id, work)}
            onStopSharing={(key) => void act(open.connection.id, () => invoke('mcpConnectors.stopSharing', key))}
            onTurnOnWaiting={(logins) =>
              void act(open.connection.id, () =>
                invoke('mcpConnectors.turnOn', open.connection.id, logins, askingChoices(open.granted), 'off'),
              )
            }
            onPasteAddress={
              !isLocal && isSigningIn(open)
                ? (address) => void act(open.connection.id, () => finishSignInFrom(invoke, open.connection.id, address))
                : undefined
            }
            onApply={(choices) =>
              void act(open.connection.id, async () => {
                const all = await loginsFor(open.connection)
                // Saving tools changes the logins that have them; one still waiting has its own Turn on.
                const waits = loginsWaiting(open.granted, all)
                await invoke(
                  'mcpConnectors.turnOn',
                  open.connection.id,
                  all.filter((login) => !waits.includes(login)),
                  choices,
                )
              })
            }
            onEnabled={(enabled) => {
              const { id, hostId: _host, revision: _revision, ...definition } = open.connection
              const step = mcpSwitchStep(open, enabled)
              // One that waits for a key has no sign-in page: turning it on tries again and says so.
              if (step === 'sign-in' && mcpProblemView(open, t)?.action === 'sign-in')
                return void signIn(open.connection)
              void act(id, async () => {
                if (step === 'save' || !open.connection.enabled)
                  await invoke('mcpConnectors.save', { ...definition, enabled }, id)
                if (step !== 'save') await giveTo(open.connection)
              })
            }}
            onUse={(use) => changeUse(open, use)}
            onRemove={() =>
              void act(open.connection.id, async () => {
                await invoke('mcpConnectors.remove', open.connection.id)
                setOpenId((current) => (current === open.connection.id ? null : current))
              })
            }
          />
        )}
      </div>
      {importing && found && (
        <ImportServers
          found={found}
          {...(status?.providerManaged ? { providerManaged: status.providerManaged } : {})}
          {...(importing.start ? { start: importing.start } : {})}
          projects={projects}
          chatApps={chatApps}
          loginsOf={loginNames}
          busy={busyOn('import')}
          failed={failed}
          error={error?.id === 'import' ? error.text : null}
          canAdminister={canAdminister}
          onCancel={() => setImporting(null)}
          onImport={(servers, use) => void importServers(servers, use)}
        />
      )}
      {adding && (
        <AddRecommended
          {...(loginsOf ? { loginsOf } : {})}
          server={adding}
          projects={projects}
          chatApps={chatApps}
          busy={busyOn('new')}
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
          busy={busyOn(received.key)}
          error={error?.id === received.key ? error.text : null}
          canAdminister={canAdminister}
          onCancel={() => setReceived(null)}
          onAdd={() => void addReceived(received)}
        />
      )}
      {editing && (
        <ConnectionEditor
          {...(loginsOf ? { loginsOf } : {})}
          initial={editing === 'new' ? undefined : editing}
          projects={projects}
          chatApps={chatApps}
          defaultProject={
            projects.some((project) => project.id === ws.composing) ? (ws.composing ?? undefined) : undefined
          }
          hostName={t('this host')}
          busy={busyOn(editing === 'new' ? 'new' : editing.id)}
          error={
            error && (error.id === 'new' || (editing !== 'new' && error.id === editing.id)) ? error.text : undefined
          }
          onSave={(definition) =>
            editing === 'new'
              ? void add(definition)
              : void act(editing.id, async () => {
                  await invoke('mcpConnectors.save', definition, editing.id)
                  setEditing((current) => (current === editing ? null : current))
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
  loginsOf,
  onCancel,
  onAdd,
}: {
  server: RecommendedMcpServer
  projects: Project[]
  chatApps: ChatAppChoice[]
  busy: boolean
  error: string | null
  canAdminister: boolean
  loginsOf?: LoginNames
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
      leavable
      error={error ?? (canAdminister ? null : t(refusal))}
      onConfirm={() => onAdd(use)}
      onCancel={onCancel}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <p className="m-0 text-control text-muted-foreground">{server.description}</p>
        <p className="m-0 truncate font-mono text-caption text-muted-foreground" title={server.url}>
          {server.url}
        </p>
        <UseFor
          value={use}
          onChange={setUse}
          projects={projects}
          chatApps={chatApps}
          disabled={busy}
          {...(loginsOf ? { loginsOf } : {})}
        />
        <p className="m-0 text-caption text-muted-foreground">
          {server.signIn
            ? t('Hosted by {0}. You sign in with your own account next. Its tools follow each thread’s access mode.', {
                0: server.title,
              })
            : t('Hosted by {0}. Its tools follow each thread’s access mode.', { 0: server.title })}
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
      leavable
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
                0: on
                  .map(([name, choice]) => (choice === 'allow' ? name : `${name} (${t('follows the access mode')})`))
                  .join(', '),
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
