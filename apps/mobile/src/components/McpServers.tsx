import { CutText } from './CutText'
import { LoadingLine } from './LoadingLine'
import { ActionError } from './Screen'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import { administerRefusal, type AdministerBlock } from '@ramu/shared/devicePermissions'
import {
  mcpServerIsOn,
  mcpSignInMark,
  mcpSignInsEnded,
  mcpSwitchStep,
  readyToTurnOn,
  savedToolChoice,
  toolChangesText,
  type McpSignInsOpen,
} from '@ramu/shared/mcp'
import type {
  McpConnectorToolChoice,
  McpConnectorConnection,
  McpConnectorInspection,
  McpConnectorManagement,
} from '@ramu/shared/mcp'
import { RECOMMENDED_MCP_SERVERS, recommendedConnection, serverAddress } from '@ramu/shared/mcpCatalog'
import {
  askingChoices,
  importable,
  importScope,
  LOGINS_REMOVED,
  loginsAdded,
  loginsWaiting,
  mcpUsersText,
  ownCopyText,
  placeText,
  sharedBeforeText,
  tidyLogins,
  type FoundMcpServer,
  type FoundMcpServers,
  type McpUse,
} from '@ramu/shared/mcpUse'
import { displayName } from '@ramu/shared/browseCatalog'
import { mcpProblemView, mcpServerHost, movedMcpServer } from '@ramu/shared/mcpProblem'
import { revocationNotice } from '@ramu/shared/mcpRevocation'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import { mcpLogins } from '@ramu/shared/toolSync'
import { Download, Plus } from '../icons'
import { useSay } from '../i18n'
import { optimistic, type HostCall, messageOf } from '../runtime/customize'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space } from '../theme'
import { ExtensionIcon, EXTENSION_ROW_DIVIDER } from './ExtensionIcon'
import { McpImport } from './McpImport'
import { McpServerForm } from './McpServerForm'
import { McpSignIn } from './McpSignIn'
import { McpUsers, type McpUsersChoice } from './McpUsers'
import type { CustomizeRequest } from './PluginBrowse'
import { useChatApps, WhereItWorks } from './WhereItWorks'
import { placeOfScope, scopeForPlace, withChatApp, withOthers } from '@ramu/shared/chatAppTools'
import type { McpScope } from '@ramu/shared/mcp'
import { ChoiceRow, Hint, RowLabel } from './SettingRows'
import { ToolsChoice } from './ToolsChoice'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Card, Divider, Row, RowAction, SectionLabel, Sheet, T, TextField, Toggle } from './ui'
import { saysChanged } from '../runtime/hostSubscription'
import { usePaged } from './usePaged'

type Status = McpConnectorManagement & { canAdminister: boolean; administerBlock?: AdministerBlock }
type Entry = McpConnectorManagement['connections'][number]

type Logins = ReturnType<typeof mcpLogins>

const addressOf = ({ transport }: McpConnectorConnection) =>
  transport.type === 'http' ? transport.url : [transport.command, ...transport.args].join(' ')
const definitionOf = ({ id: _id, hostId: _host, revision: _revision, ...definition }: McpConnectorConnection) =>
  definition
const secretsOf = (connection: McpConnectorConnection) =>
  Object.keys(
    connection.transport.type === 'http' ? connection.transport.headerSecretRefs : connection.transport.envSecretRefs,
  ).sort()

/**
 * Customize → MCP servers on the phone, as on the desktop: each server is turned on for every agent in one step, signed
 * in to through the browser, given its keys, checked, switched off or removed. Adding one takes its command or address,
 * or a pasted JSON config, and the recommended hosted servers add with one tap.
 */
export function McpServers({
  hostId,
  ask,
  onTaken,
  onOpenConnector,
}: {
  hostId: string
  /** Shows the connector a server came with, where its key and sign-in are. */
  onOpenConnector: (id: string) => void
} & CustomizeRequest) {
  const say = useSay()
  const store = useStore()
  const online = store.isOnline(hostId)
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState('')
  // Switches moved under the finger, shown until the host's list agrees or the save fails.
  const [flips, setFlips] = useState<Record<string, boolean>>({})
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  // What is under way, each on its own, so one server that is slow holds up no other.
  const [busy, setBusy] = useState<readonly string[]>([])
  const isBusy = (key: string) => busy.includes(key)
  // Why a server could not be turned on, until it is tried again.
  const [refused, setRefused] = useState<Record<string, string>>({})
  const [signIns, setSignIns] = useState<McpSignInsOpen>({})
  const [found, setFound] = useState<FoundMcpServers | null>(null)
  const [importing, setImporting] = useState<{ start?: string } | null>(null)
  const [failed, setFailed] = useState<Record<string, string>>({})
  const latest = useRef(store)
  latest.current = store
  const call: HostCall = (method, ...args) => latest.current.invoke(hostId, method, ...args)
  const load = useCallback(
    () =>
      latest.current.invoke(hostId, 'mcpConnectors.status').then(
        (next) => {
          setStatus(next)
          setError('')
          // An older host has no list of what can be imported.
          if (next.loginChoice) latest.current.invoke(hostId, 'mcpConnectors.found').then(setFound, () => {})
        },
        (reason: unknown) => setError(messageOf(reason)),
      ),
    [hostId],
  )
  useEffect(() => {
    if (!online) return
    void load()
    return latest.current.subscribe(hostId, (...[channel]) => {
      if (saysChanged(channel, 'mcp:changed')) void load()
    })
  }, [hostId, online, load])
  const preferences = store.appPreferences[hostId]
  const loginsFor = (connection: Pick<McpConnectorConnection, 'providers' | 'logins'>) =>
    preferences ? mcpLogins(preferences, connection) : []
  const canAdminister = status?.canAdminister === true
  const act = async (
    key: string,
    work: () => Promise<unknown>,
    failed: (reason: unknown) => void = (reason) => showError(messageOf(reason), { again: true }),
  ) => {
    setBusy((all) => [...all, key])
    try {
      await work()
      return true
    } catch (reason) {
      failed(reason)
      return false
    } finally {
      setBusy((all) => all.filter((entry) => entry !== key))
      void load()
    }
  }
  const setEnabled = (connection: McpConnectorConnection, enabled: boolean) =>
    void optimistic({
      apply: () => setFlips((all) => ({ ...all, [connection.id]: enabled })),
      revert: () => setFlips(({ [connection.id]: _gone, ...rest }) => rest),
      save: async () => {
        await call('mcpConnectors.save', { ...definitionOf(connection), enabled }, connection.id)
        await load()
        setFlips(({ [connection.id]: _gone, ...rest }) => rest)
      },
      failed: (reason) => showError(`${say('Could not save')}: ${messageOf(reason)}`, { again: true }),
    })
  // The switch shows whether agents really have the server, so turning it on also gives it to them.
  const toggle = (entry: Entry, on: boolean) => {
    const { connection } = entry
    const step = mcpSwitchStep(entry, on)
    if (step === 'save') return setEnabled(connection, on)
    const save = () => call('mcpConnectors.save', { ...definitionOf(connection), enabled: true }, connection.id)
    // One that waits for a sign-in opens on it.
    if (step === 'sign-in' && mcpProblemView(entry, say)?.action === 'sign-in') {
      setOpenId(connection.id)
      if (!connection.enabled) void act(connection.id, save)
      return
    }
    void optimistic({
      apply: () => setFlips((all) => ({ ...all, [connection.id]: true })),
      revert: () => setFlips(({ [connection.id]: _gone, ...rest }) => rest),
      save: async () => {
        const logins = loginsFor(connection)
        if (!logins.length) throw new Error(say('No agent this server is offered to is signed in here.'))
        if (!connection.enabled) await save()
        await call('mcpConnectors.turnOn', connection.id, logins)
        await load()
        setFlips(({ [connection.id]: _gone, ...rest }) => rest)
      },
      failed: (reason) => showError(`${say('Could not save')}: ${messageOf(reason)}`, { again: true }),
    })
  }
  /** Gives a server to the logins that have it, or to every login it is for; its details say why when it could not. */
  const turnOn = (connection: McpConnectorConnection, given: Entry['granted'] = []) => {
    setRefused(({ [connection.id]: _gone, ...rest }) => rest)
    return act(
      connection.id,
      async () => {
        const logins = given.length
          ? given.map(({ provider, accountId }) => ({ provider, accountId }))
          : loginsFor(connection)
        if (!logins.length) throw new Error(say('No agent this server is offered to is signed in here.'))
        await call('mcpConnectors.turnOn', connection.id, logins)
      },
      (reason) => setRefused((all) => ({ ...all, [connection.id]: messageOf(reason) })),
    )
  }
  /** Waits for a sign-in this phone opened, by that server's own state; one that needed no page is done already. */
  const signInStarted = async (connection: McpConnectorConnection, opened: boolean) => {
    const next = await call('mcpConnectors.status')
    setStatus(next)
    const entry = next.connections.find((item) => item.connection.id === connection.id)
    if (opened) setSignIns((all) => ({ ...all, [connection.id]: mcpSignInMark(entry) }))
    else if (entry && readyToTurnOn(entry)) void turnOn(connection, entry.granted)
  }
  useEffect(() => {
    if (!status || !Object.keys(signIns).length) return
    const { ended, still } = mcpSignInsEnded(signIns, status.connections)
    if (!ended.length) return
    setSignIns(still)
    for (const entry of ended) if (readyToTurnOn(entry)) void turnOn(entry.connection, entry.granted)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- each sign-in ends once, when the host's list says so
  }, [status, signIns])
  const addRecommended = (server: (typeof RECOMMENDED_MCP_SERVERS)[number]) =>
    void act(`recommended:${server.url}`, async () => {
      const saved = await call('mcpConnectors.save', recommendedConnection(server, null, [...AGENT_PROVIDERS]))
      // One that asks for a sign-in opens on it next.
      setOpenId(saved.id)
      void turnOn(saved)
    })
  useEffect(() => {
    if (!ask || !status) return
    if ('open' in ask) setOpenId(ask.open)
    else {
      const server = RECOMMENDED_MCP_SERVERS.find((entry) => entry.name === ask.add)
      if (server) addRecommended(server)
    }
    onTaken()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- answers each request once, after the list is read
  }, [ask, status])
  /** Imports each ticked server on its own, so one that fails says why while the others are kept. */
  const importServers = (servers: FoundMcpServer[], use: McpUsersChoice, place: string) =>
    void act('import', async () => {
      const problems: Record<string, string> = {}
      const ready: McpConnectorConnection[] = []
      const added: string[] = []
      const logins = tidyLogins(use.providers, use.logins)
      for (const server of servers) {
        const choice: McpUse = {
          providers: use.providers,
          ...(logins ? { logins } : {}),
          scope: importScope(server, place, []),
        }
        try {
          const connection = await call('mcpConnectors.import', server.key, choice)
          added.push(connection.id)
          // One still missing a key would only fail to connect; its key is asked for instead.
          if (!server.keys.length) ready.push(connection)
        } catch (reason) {
          problems[server.key] = messageOf(reason)
        }
      }
      setFailed(problems)
      if (Object.keys(problems).length) return
      setImporting(null)
      if (added.length === 1) setOpenId(added[0]!)
      // Connecting for the first time can take a while and holds nothing else up.
      for (const connection of ready) void turnOn(connection)
    })
  /**
   * Who uses a server: logins that keep it keep their tools, and ones just added get the tools the others have, each
   * following the access mode.
   */
  const changeUsers = (entry: Entry, use: McpUsersChoice) => {
    const { connection } = entry
    const logins = tidyLogins(use.providers, use.logins)
    void act(connection.id, async () => {
      const saved = status?.loginChoice
        ? await call('mcpConnectors.setUse', connection.id, {
            providers: use.providers,
            ...(logins ? { logins } : {}),
            scope: connection.scope,
          })
        : await call('mcpConnectors.save', { ...definitionOf(connection), providers: use.providers }, connection.id)
      const added = loginsAdded(loginsFor(connection), loginsFor(saved))
      if (entry.granted?.length && added.length)
        await call('mcpConnectors.turnOn', connection.id, added, askingChoices(entry.granted), 'off')
    })
  }
  const startImport = (start?: string) => {
    setFailed({})
    setImporting(start ? { start } : {})
  }
  const describe = (entry: Entry) => {
    const { connection } = entry
    const state = (() => {
      if (!(flips[connection.id] ?? connection.enabled))
        return entry.reason === LOGINS_REMOVED ? say(LOGINS_REMOVED) : say('Off')
      if (entry.needs?.length) return say('Needs {0}', { 0: entry.needs.join(', ') })
      const problem = mcpProblemView(entry, say)
      if (problem) return problem.state
      if (entry.turnOnAgain) return say('Changed, turn it on again')
      if (!entry.granted?.length) return refused[connection.id] ?? say('Not on yet')
      if (entry.changes) return say('Tools changed')
      return entry.toolCount ? say('{0} tools', { 0: entry.toolCount }) : ''
    })()
    return [
      sameName(connection.name) ? addressOf(connection) : '',
      mcpUsersText(connection, preferences?.providerBinaries, say),
      placeText(connection.scope, projects, say) ?? '',
      state,
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const connections = (status?.connections ?? []).filter((entry) => !entry.connection.split)
  // Servers with one name are told apart by their address.
  const sameName = (name: string) =>
    connections.filter((entry) => entry.connection.name.toLowerCase() === name.toLowerCase()).length > 1
  const projects = store.projects
    .filter((project) => project.computerId === hostId)
    .map((project) => ({ id: project.id.slice(project.id.indexOf(':') + 1), name: project.name }))
  const shared = (found?.servers ?? []).filter((server) => server.shared && !server.connectionId)
  const waiting = importable(found?.servers ?? []).filter((server) => !server.shared).length
  const added = new Set(
    connections.map((entry) =>
      entry.connection.transport.type === 'http' ? serverAddress(entry.connection.transport.url) : '',
    ),
  )
  const recommended = RECOMMENDED_MCP_SERVERS.filter((server) => !added.has(serverAddress(server.url)))
  const open = connections.find((entry) => entry.connection.id === openId) ?? null
  const folder = store.projects.find((project) => project.computerId === hostId && project.root)?.root ?? ''
  if (!online)
    return (
      <T tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.l }}>
        {say('Reconnect to use these controls.')}
      </T>
    )
  return (
    <View>
      {status?.accessModes ? (
        <ToolsChoice
          every
          hostId={hostId}
          entries={status.connections}
          disabled={!canAdminister}
          onChanged={() => void load()}
        />
      ) : null}
      <SectionLabel
        right={
          <View style={{ flexDirection: 'row', gap: space.s }}>
            {status?.loginChoice ? (
              <Button
                kind="secondary"
                size="sm"
                icon={Download}
                title={say('Import')}
                disabled={!found}
                onPress={() => startImport()}
              />
            ) : null}
            <Button
              kind="secondary"
              size="sm"
              icon={Plus}
              title={say('Add')}
              accessibilityLabel={say('Add server')}
              disabled={!canAdminister}
              onPress={() => setAdding(true)}
            />
          </View>
        }
      >
        {say('Your servers')}
      </SectionLabel>
      {error ? <ActionError style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>{error}</ActionError> : null}
      <Card style={{ marginHorizontal: space.l }}>
        {!status && !error ? <LoadingLine /> : null}
        {status && !connections.length && !shared.length ? (
          <Row style={{ paddingVertical: space.m }}>
            <RowLabel
              title={say('No MCP servers yet')}
              help={say('Add one by its command or address, paste its JSON config, or pick one below.')}
            />
          </Row>
        ) : null}
        {connections.map((entry, index) => {
          const { connection } = entry
          const on = flips[connection.id] ?? mcpServerIsOn(entry)
          return (
            <View key={connection.id}>
              {index ? <Divider {...EXTENSION_ROW_DIVIDER} /> : null}
              <Row
                accessibilityLabel={`${connection.name}, ${describe(entry)}`}
                accessibilityHint={say('Opens its sign-in, tools and keys')}
                style={{ paddingVertical: space.m }}
                action={
                  <Toggle
                    accessibilityLabel={say('Use {name}', { name: connection.name })}
                    value={on}
                    disabled={!canAdminister}
                    onValueChange={(value) => toggle(entry, value)}
                  />
                }
                onPress={() => setOpenId(connection.id)}
              >
                <ExtensionIcon name={connection.name} />
                <RowLabel
                  title={connection.name}
                  help={[
                    describe(entry),
                    entry.connector ? say('From {0}', { 0: displayName(entry.connector.name) }) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
              </Row>
            </View>
          )
        })}
        {shared.map((server, index) => (
          <View key={server.key}>
            {index || connections.length ? <Divider {...EXTENSION_ROW_DIVIDER} /> : null}
            <Row style={{ paddingVertical: space.m }}>
              <ExtensionIcon name={server.name} />
              <View style={{ flex: 1, gap: space.s }}>
                <RowLabel
                  title={server.name}
                  help={[
                    server.sameName ? server.address : '',
                    sharedBeforeText(server.shared!, say),
                    server.blocked ? say(server.blocked) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
                  <Button
                    kind="secondary"
                    size="sm"
                    title={say('Import')}
                    accessibilityLabel={say('Import {name}', { name: server.name })}
                    disabled={!canAdminister || isBusy(server.key) || isBusy('import') || !!server.blocked}
                    onPress={() => startImport(server.key)}
                  />
                  <Button
                    kind="ghost"
                    size="sm"
                    title={say('Stop sharing')}
                    accessibilityLabel={say('Stop sharing {name}', { name: server.name })}
                    disabled={!canAdminister || isBusy(server.key)}
                    onPress={() => void act(server.key, () => call('mcpConnectors.stopSharing', server.key))}
                  />
                </View>
              </View>
            </Row>
          </View>
        ))}
      </Card>
      {waiting ? (
        <View style={{ paddingHorizontal: space.l, paddingTop: space.s, flexDirection: 'row' }}>
          <Button
            kind="ghost"
            size="sm"
            title={
              waiting === 1
                ? say('1 server found in your agents’ settings')
                : say('{count} servers found in your agents’ settings', { count: waiting })
            }
            onPress={() => startImport()}
          />
        </View>
      ) : null}
      {status && !status.loginChoice ? (
        <Hint>{say('Update Ramu on this host to import servers and choose which logins use them.')}</Hint>
      ) : null}
      {status && recommended.length ? (
        <>
          <SectionLabel>{say('Recommended')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            {recommended.map((server, index) => (
              <View key={server.url}>
                {index ? <Divider {...EXTENSION_ROW_DIVIDER} /> : null}
                <Row style={{ paddingVertical: space.m }}>
                  <ExtensionIcon name={server.name} />
                  <RowLabel title={server.title} help={say(server.description)} />
                  {canAdminister ? (
                    <RowAction
                      label={isBusy(`recommended:${server.url}`) ? say('Adding…') : say('Add')}
                      onPress={() => !isBusy(`recommended:${server.url}`) && addRecommended(server)}
                    />
                  ) : null}
                </Row>
              </View>
            ))}
          </Card>
          <Hint>{say('Hosted by each service; you sign in with your own account.')}</Hint>
        </>
      ) : null}
      <McpServerForm
        open={adding}
        hostId={hostId}
        folder={folder}
        onClose={() => setAdding(false)}
        onAdded={(connection, problem, more) => {
          void load()
          if (!more) setOpenId(connection.id)
          if (problem) setRefused((all) => ({ ...all, [connection.id]: problem }))
          else void turnOn(connection)
        }}
      />
      <Sheet open={!!importing && !!found} onClose={() => setImporting(null)} title={say('Import MCP servers')}>
        {importing && found ? (
          <McpImport
            hostId={hostId}
            found={found}
            providerManaged={status?.providerManaged}
            start={importing.start}
            busy={isBusy('import')}
            failed={failed}
            canAdminister={canAdminister}
            onImport={importServers}
          />
        ) : null}
      </Sheet>
      <Sheet open={!!open} onClose={() => setOpenId(null)} title={open?.connection.name}>
        {open ? (
          <ServerDetail
            key={open.connection.id}
            hostId={hostId}
            entry={open}
            enabled={flips[open.connection.id] ?? mcpServerIsOn(open)}
            describe={describe(open)}
            canAdminister={canAdminister}
            refusal={administerRefusal(status?.administerBlock)}
            working={isBusy(open.connection.id)}
            refused={refused[open.connection.id]}
            signingIn={open.connection.id in signIns}
            logins={loginsFor(open.connection)}
            loginChoice={status?.loginChoice === true}
            accessModes={status?.accessModes === true}
            onTool={(tool, choice) =>
              void act(open.connection.id, () => {
                const all = loginsFor(open.connection)
                const waits = loginsWaiting(open.granted, all)
                return call(
                  'mcpConnectors.turnOn',
                  open.connection.id,
                  all.filter((login) => !waits.includes(login)),
                  { [tool]: choice },
                )
              })
            }
            found={found?.servers.find((server) => server.connectionId === open.connection.id)}
            onUsers={(use) => changeUsers(open, use)}
            onTurnOnWaiting={(logins) =>
              void act(open.connection.id, () =>
                call('mcpConnectors.turnOn', open.connection.id, logins, askingChoices(open.granted), 'off'),
              )
            }
            onStopSharing={(key) => void act(open.connection.id, () => call('mcpConnectors.stopSharing', key))}
            onEnabled={(value) => toggle(open, value)}
            onTurnOn={() => void turnOn(open.connection)}
            onSignInStarted={(opened) => signInStarted(open.connection, opened)}
            onUseAddress={() => {
              const moved = movedMcpServer(open)
              if (moved) void act(open.connection.id, () => call('mcpConnectors.save', moved, open.connection.id))
            }}
            onConnector={(id) => {
              setOpenId(null)
              onOpenConnector(id)
            }}
            onChanged={() => void load()}
            onRemove={() =>
              Alert.alert(
                say('Remove {name}?', { name: open.connection.name }),
                say('Agents lose its tools, and its saved sign-in is deleted from this host.'),
                [
                  { text: say('Cancel'), style: 'cancel' },
                  {
                    text: say('Remove'),
                    style: 'destructive',
                    onPress: () =>
                      void act(open.connection.id, async () => {
                        await call('mcpConnectors.remove', open.connection.id)
                        setOpenId(null)
                      }),
                  },
                ],
              )
            }
          />
        ) : null}
      </Sheet>
    </View>
  )
}

/** One server in its sheet: on or off, its sign-in, its keys, its tools on a check, and Remove. */
function ServerDetail({
  hostId,
  entry,
  enabled,
  describe,
  canAdminister,
  refusal,
  working,
  refused,
  signingIn,
  logins,
  loginChoice,
  accessModes,
  onTool,
  found,
  onUsers,
  onTurnOnWaiting,
  onStopSharing,
  onEnabled,
  onTurnOn,
  onSignInStarted,
  onUseAddress,
  onConnector,
  onChanged,
  onRemove,
}: {
  hostId: string
  entry: Entry
  enabled: boolean
  describe: string
  canAdminister: boolean
  /** Why changes are off here, in the host's words. */
  refusal: string
  working: boolean
  /** Why it could not be turned on the last time. */
  refused: string | undefined
  /** A sign-in opened on this phone that has not ended. */
  signingIn: boolean
  logins: Logins
  /** Whether the host keeps a choice of logins per server. */
  loginChoice: boolean
  /** The host lets tools follow the access mode, and keeps every other tool's choice when one changes. */
  accessModes: boolean
  onTool: (tool: string, choice: McpConnectorToolChoice) => void
  /** The same server in the person's own files, when it is there. */
  found: FoundMcpServer | undefined
  onUsers: (use: McpUsersChoice) => void
  /** Gives the logins that lack it the tools the others have, each following the access mode. */
  onTurnOnWaiting: (waiting: Logins) => void
  onStopSharing: (key: string) => void
  onEnabled: (enabled: boolean) => void
  onTurnOn: () => void
  onSignInStarted: (opened: boolean) => Promise<void>
  /** Saves the address the server moved to in place of the one it had. */
  onUseAddress: () => void
  onConnector: (id: string) => void
  onChanged: () => void
  onRemove: () => void
}) {
  const say = useSay()
  const store = useStore()
  const { connection } = entry
  const [inspection, setInspection] = useState<McpConnectorInspection | null>(null)
  const tools = inspection?.tools ?? null
  /** The tools under review, by their catalog: another change closes it, so nothing unseen is kept. */
  const [reviewing, setReviewing] = useState<string | null>(null)
  const [keeping, setKeeping] = useState(false)
  const paged = usePaged(tools ?? [], 100)
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState('')
  const [secret, setSecret] = useState<{ name: string; value: string; needed?: boolean } | null>(null)
  const [savingSecret, setSavingSecret] = useState(false)
  const [placing, setPlacing] = useState(false)
  const chatApps = useChatApps(hostId)
  const kind = connection.transport.type === 'http' ? 'header' : 'env'
  // Where it works alone: every login keeps its tool choices, so nothing needs turning on again.
  const place = (scope: McpScope) => {
    setPlacing(true)
    return store
      .invoke(hostId, 'mcpConnectors.setScope', connection.id, scope)
      .then(onChanged, (reason) => {
        showError(messageOf(reason), { again: true })
        return false
      })
      .finally(() => setPlacing(false))
  }
  const where = placeOfScope(connection.scope)
  const hasSignIn = connection.transport.type === 'http' && 'mcp-oauth' in connection.transport.headerSecretRefs
  /** What signing out did at the service, until the sheet is closed. */
  const [signedOut, setSignedOut] = useState<string | null>(null)
  const signOut = () =>
    void store.invoke(hostId, 'mcpConnectors.disconnect', connection.id).then(
      (result) => {
        setSignedOut(revocationNotice(result))
        onChanged()
      },
      (reason) => showError(messageOf(reason), { again: true }),
    )
  const check = async () => {
    const first = logins[0]
    if (!first) {
      setCheckError(say('No agent this server is offered to is signed in here.'))
      return null
    }
    setChecking(true)
    setCheckError('')
    try {
      const found = await store.invoke(hostId, 'mcpConnectors.check', connection.id, {
        ...first,
        projectId: connection.scope.hostWide ? null : (connection.scope.projectIds[0] ?? null),
      })
      setInspection(found)
      return found
    } catch (reason) {
      setCheckError(messageOf(reason))
      return null
    } finally {
      setChecking(false)
    }
  }
  /** Opens the review on the tools as they are now, reading them first when this phone has older ones. */
  const review = async () => {
    const seen = inspection?.catalogRevision === entry.changes?.catalogRevision ? inspection : await check()
    if (!seen) return
    if (seen !== inspection) onChanged()
    setReviewing(seen.catalogRevision)
  }
  const keep = (catalogRevision: string) => {
    setKeeping(true)
    void store
      .invoke(hostId, 'mcpConnectors.acceptChanges', connection.id, catalogRevision)
      .then(
        () => setReviewing(null),
        (reason) => showError(messageOf(reason), { again: true }),
      )
      .finally(() => {
        setKeeping(false)
        onChanged()
      })
  }
  const saveSecret = async () => {
    if (!secret) return
    setSavingSecret(true)
    try {
      await store.invoke(hostId, 'mcpConnectors.setSecret', connection.id, kind, secret.name.trim(), secret.value)
      setSecret(null)
      onChanged()
    } catch (reason) {
      showError(messageOf(reason), { again: true })
    } finally {
      setSavingSecret(false)
    }
  }
  const dismissNeed = (name: string) =>
    void store
      .invoke(hostId, 'mcpConnectors.dismissNeed', connection.id, name)
      .then(onChanged, (reason) => showError(messageOf(reason), { again: true }))
  const removeSecret = (name: string) =>
    void store
      .invoke(hostId, 'mcpConnectors.removeSecret', connection.id, kind, name)
      .then(onChanged, (reason) => showError(messageOf(reason), { again: true }))
  const waiting = loginsWaiting(entry.granted, logins)
  const ownCopy = ownCopyText(found, say)
  const missing = entry.needs ?? []
  const owned = entry.connector
  const turnedOn = !!entry.granted?.length
  const problem = mcpProblemView(entry, say)
  // Entered beside the key that asks for it, or with the server's other keys further down.
  const secretForm = secret ? (
    <View style={{ padding: space.m, gap: space.s }}>
      {secret.needed ? null : (
        <TextField
          label={say('Name')}
          value={secret.name}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={kind === 'header' ? 'Authorization' : 'API_KEY'}
          onChangeText={(name) => setSecret({ ...secret, name })}
        />
      )}
      <TextField
        label={say('Value')}
        value={secret.value}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="password"
        help={say('Paste it here. It is stored on the host and never shown again.')}
        onChangeText={(value) => setSecret({ ...secret, value })}
      />
      <View style={{ flexDirection: 'row', gap: space.s }}>
        <Button
          title={savingSecret ? say('Saving…') : say('Save')}
          busy={savingSecret}
          disabled={!/^[A-Za-z_][A-Za-z0-9_-]{0,127}$/.test(secret.name.trim()) || !secret.value}
          onPress={() => void saveSecret()}
        />
        <Button kind="ghost" title={say('Cancel')} onPress={() => setSecret(null)} />
      </View>
    </View>
  ) : null
  return (
    <View style={{ paddingBottom: space.l }}>
      <CutText size={font.caption} tone="text2" mono lines={3} style={{ paddingHorizontal: space.l }}>
        {connection.transport.type === 'http' ? mcpServerHost(connection) : addressOf(connection)}
      </CutText>
      <SheetGroup footer={!canAdminister ? say(refusal) : problem ? undefined : (ownCopy ?? undefined)}>
        <SheetOption
          title={describe}
          trailing={
            <Toggle
              accessibilityLabel={say('Use {name}', { name: connection.name })}
              value={enabled}
              disabled={!canAdminister}
              onValueChange={onEnabled}
            />
          }
        />
        {enabled && waiting.length ? (
          <SheetOption
            title={say('Turn on for {0} more logins', { 0: waiting.length })}
            help={say('Not turned on yet for {0}', {
              0: [...new Set(waiting.map((login) => providerName(login.provider)))].join(', '),
            })}
            disabled={!canAdminister || working}
            onPress={() => onTurnOnWaiting(waiting)}
          />
        ) : null}
        {found?.shared ? (
          <SheetOption
            title={say('Stop sharing')}
            help={say('Its earlier shared copy keeps working until you turn this one on.')}
            disabled={!canAdminister || working}
            onPress={() => onStopSharing(found.key)}
          />
        ) : null}
      </SheetGroup>
      {missing.length ? (
        <SheetGroup
          title={say('Keys it needs')}
          footer={say(
            'Ramu did not copy these from the original file. They are stored on this host and never shown again.',
          )}
        >
          {missing.flatMap((name) => [
            <SheetOption
              key={name}
              title={name}
              help={say('Tap to enter it')}
              disabled={!canAdminister}
              onPress={() => setSecret({ name, value: '', needed: true })}
              trailing={
                <Button
                  kind="ghost"
                  size="sm"
                  title={say('Not needed')}
                  accessibilityLabel={say('{0} is not needed', { 0: name })}
                  disabled={!canAdminister}
                  onPress={() => dismissNeed(name)}
                />
              }
            />,
            ...(secret?.needed && secret.name === name ? [<View key={`${name}:value`}>{secretForm}</View>] : []),
          ])}
        </SheetGroup>
      ) : null}
      <McpUsers
        hostId={hostId}
        value={{ providers: connection.providers, ...(connection.logins ? { logins: connection.logins } : {}) }}
        onChange={onUsers}
        agentsLocked={!!entry.connector}
        loginChoice={loginChoice}
        disabled={!canAdminister || working}
      />
      {problem ? (
        <View style={{ paddingHorizontal: space.l, paddingTop: space.m, gap: space.s }}>
          <T size={font.caption} tone="text2" accessibilityLiveRegion="polite">
            {problem.text}
          </T>
          {problem.action === 'sign-in' ? (
            <McpSignIn
              hostId={hostId}
              connectionId={connection.id}
              label={say('Sign in')}
              disabled={!canAdminister}
              said={entry.reason}
              waiting={signingIn}
              onStarted={onSignInStarted}
              onDone={onChanged}
            />
          ) : problem.action === 'try-again' ? (
            <View style={{ flexDirection: 'row' }}>
              <Button
                kind="secondary"
                title={say('Try again')}
                busy={checking || working}
                disabled={!canAdminister}
                onPress={() => (turnedOn ? void check() : onTurnOn())}
              />
            </View>
          ) : problem.action === 'use-address' ? (
            <View style={{ flexDirection: 'row' }}>
              <Button
                kind="secondary"
                title={say('Use this address')}
                disabled={!canAdminister || working}
                onPress={onUseAddress}
              />
            </View>
          ) : problem.action === 'edit' && entry.status === 'failed' ? (
            // Keys are entered below; the address has no form on the phone.
            <T size={font.caption} tone="text2">
              {say('Edit it on the desktop.')}
            </T>
          ) : null}
        </View>
      ) : null}
      {entry.connector ? null : (
        <WhereItWorks
          place={where.place}
          chosen={where.channels}
          others={(connection.scope.channels ?? []).filter((use) => use.others).map((use) => use.id)}
          chatApps={chatApps}
          disabled={!canAdminister || placing}
          onPlace={(next) =>
            place(
              scopeForPlace(
                connection.scope,
                next,
                where.channels.length ? where.channels : chatApps.map((app) => app.id),
              ),
            )
          }
          onChatApp={(id, on) => place(withChatApp(connection.scope, id, on))}
          onOthers={(id, on) => place(withOthers(connection.scope, id, on))}
        />
      )}
      {!problem && connection.enabled && !turnedOn && !missing.length ? (
        <View style={{ paddingHorizontal: space.l, paddingTop: space.m, gap: space.s }}>
          {entry.turnOnAgain ? (
            <T size={font.caption} tone="text2">
              {say('Its address or command changed, so its tools have to be turned on again.')}
            </T>
          ) : null}
          {refused && !working ? <ActionError size={font.caption}>{refused}</ActionError> : null}
          <View style={{ flexDirection: 'row' }}>
            <Button
              title={working ? say('Turning on…') : refused ? say('Try again') : say('Turn on')}
              busy={working}
              disabled={!canAdminister}
              onPress={onTurnOn}
            />
          </View>
        </View>
      ) : null}
      {!problem && connection.enabled && entry.offersSignIn ? (
        <View style={{ paddingHorizontal: space.l, paddingTop: space.m, gap: space.s }}>
          <T size={font.caption} tone="text2">
            {say('It works without signing in. With your account it may offer more.')}
          </T>
          <McpSignIn
            hostId={hostId}
            connectionId={connection.id}
            label={say('Sign in')}
            disabled={!canAdminister}
            waiting={signingIn}
            onStarted={onSignInStarted}
            onDone={onChanged}
          />
        </View>
      ) : null}
      {hasSignIn ? (
        <SheetGroup>
          <SheetOption
            title={entry.status === 'sign-in-required' ? say('Needs sign-in') : say('Signed in')}
            trailing={
              <Button
                kind="ghost"
                size="sm"
                title={say('Disconnect')}
                disabled={!canAdminister || working}
                onPress={signOut}
              />
            }
          />
        </SheetGroup>
      ) : signedOut ? (
        <T
          size={font.caption}
          tone="text2"
          accessibilityLiveRegion="polite"
          style={{ paddingHorizontal: space.l, paddingTop: space.m }}
        >
          {say(signedOut)}
        </T>
      ) : null}
      {hasSignIn && problem?.action !== 'sign-in' ? (
        <View style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
          <McpSignIn
            hostId={hostId}
            connectionId={connection.id}
            label={say('Sign in again')}
            disabled={!canAdminister}
            waiting={signingIn}
            onStarted={onSignInStarted}
            onDone={onChanged}
          />
        </View>
      ) : null}
      {connection.enabled && entry.changes ? (
        <SheetGroup
          footer={
            reviewing === entry.changes.catalogRevision
              ? say(
                  'Changed tools follow each thread’s access mode until you keep them. New tools stay off; turn them on in the list of tools.',
                )
              : undefined
          }
        >
          {reviewing === entry.changes.catalogRevision ? (
            <>
              {[...entry.changes.changed, ...entry.changes.added].map((name) => (
                <SheetOption
                  key={name}
                  title={name}
                  help={[
                    entry.changes!.added.includes(name) ? say('New') : say('Changed'),
                    tools?.find((tool) => tool.name === name)?.description ?? '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
              ))}
              <SheetOption
                title={keeping ? say('Saving…') : say('Keep my choices')}
                help={
                  entry.changes.removed.length
                    ? say('No longer there: {0}', { 0: entry.changes.removed.join(', ') })
                    : undefined
                }
                disabled={!canAdminister || keeping}
                onPress={() => keep(entry.changes!.catalogRevision)}
              />
            </>
          ) : (
            <SheetOption
              title={say('Review changed tools')}
              help={toolChangesText(entry.changes, say)}
              disabled={!canAdminister || checking || working}
              onPress={() => void review()}
            />
          )}
        </SheetGroup>
      ) : null}
      {accessModes ? (
        <ToolsChoice hostId={hostId} entries={[entry]} disabled={!canAdminister || working} onChanged={onChanged} />
      ) : null}
      <SectionLabel
        right={
          <Button
            kind="ghost"
            size="sm"
            title={checking ? say('Connecting…') : say('Check connection')}
            busy={checking}
            disabled={!connection.enabled || !canAdminister}
            onPress={() => void check()}
          />
        }
      >
        {tools ? `${say('Tools')} · ${tools.length}` : say('Tools')}
      </SectionLabel>
      {checkError && checkError !== entry.reason ? (
        <T size={font.caption} tone="bad" style={{ paddingHorizontal: space.l }} accessibilityLiveRegion="polite">
          {checkError}
        </T>
      ) : problem && !entry.problem?.moreAccess ? null : tools ? (
        <>
          <Card style={{ marginHorizontal: space.l }}>
            {paged.shown.map((tool, index) => (
              <View key={tool.name}>
                {index ? <Divider inset={space.l} /> : null}
                {accessModes && turnedOn ? (
                  <ChoiceRow
                    title={tool.name}
                    help={tool.description}
                    value={savedToolChoice(tool.name, entry.granted, entry.off)}
                    options={[
                      { value: 'ask', label: say('Follow access mode') },
                      { value: 'allow', label: say('Always allow') },
                      { value: 'off', label: say('Off') },
                    ]}
                    disabled={!canAdminister || working}
                    onChange={(choice) => onTool(tool.name, choice as McpConnectorToolChoice)}
                  />
                ) : (
                  <Row style={{ paddingVertical: space.s }}>
                    <RowLabel title={tool.name} description={tool.description ?? ''} />
                  </Row>
                )}
              </View>
            ))}
          </Card>
          {paged.more}
        </>
      ) : (
        <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
          {say('Check the connection to see its tools.')}
        </T>
      )}
      {owned ? null : (
        <>
          <SectionLabel
            right={
              secret ? null : (
                <Button
                  kind="ghost"
                  size="sm"
                  icon={Plus}
                  title={kind === 'header' ? say('Add header') : say('Add variable')}
                  disabled={!canAdminister}
                  onPress={() => setSecret({ name: '', value: '' })}
                />
              )
            }
          >
            {kind === 'header' ? say('Headers') : say('Environment')}
          </SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            {secretsOf(connection).map((name, index) => (
              <View key={name}>
                {index ? <Divider inset={space.l} /> : null}
                <Row style={{ paddingVertical: space.s }}>
                  <RowLabel title={name} help={say('Saved on the host')} />
                  <Button
                    kind="ghost"
                    size="sm"
                    title={say('Replace')}
                    accessibilityLabel={say('Replace {0}', { 0: name })}
                    disabled={!canAdminister}
                    onPress={() => setSecret({ name, value: '' })}
                  />
                  <Button
                    kind="ghost"
                    size="sm"
                    title={say('Remove')}
                    accessibilityLabel={say('Remove {0}', { 0: name })}
                    disabled={!canAdminister}
                    onPress={() => removeSecret(name)}
                  />
                </Row>
              </View>
            ))}
            {secret && !secret.needed ? (
              secretForm
            ) : !secretsOf(connection).length ? (
              <Row style={{ paddingVertical: space.m }}>
                <RowLabel
                  title={kind === 'header' ? say('No headers') : say('No variables')}
                  help={say('Add an API key or token the server asks for.')}
                />
              </Row>
            ) : null}
          </Card>
        </>
      )}
      {owned ? (
        <>
          <Hint>
            {say('Comes with the {0} connector: it updates, turns off and is removed with it.', {
              0: displayName(owned.name),
            })}
          </Hint>
          <SheetGroup>
            <SheetOption title={say('Manage connectors')} onPress={() => onConnector(owned.id)} />
          </SheetGroup>
        </>
      ) : (
        <SheetGroup>
          <SheetOption title={say('Remove')} danger disabled={!canAdminister || working} onPress={onRemove} />
        </SheetGroup>
      )}
    </View>
  )
}
