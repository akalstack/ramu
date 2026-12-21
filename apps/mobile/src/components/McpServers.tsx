import { LoadingLine } from './LoadingLine'
import { ActionError } from './Screen'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import { administerRefusal, type AdministerBlock } from '@ramu/shared/devicePermissions'
import { mcpServerIsOn, mcpSwitchStep } from '@ramu/shared/mcp'
import type { McpConnectorConnection, McpConnectorInspection, McpConnectorManagement } from '@ramu/shared/mcp'
import { RECOMMENDED_MCP_SERVERS, recommendedConnection, serverAddress } from '@ramu/shared/mcpCatalog'
import { displayName } from '@ramu/shared/browseCatalog'
import { mcpProblemView, mcpServerHost } from '@ramu/shared/mcpProblem'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import { mcpLogins } from '@ramu/shared/toolSync'
import { Plus } from '../icons'
import { useSay } from '../i18n'
import { optimistic, type HostCall, messageOf } from '../runtime/customize'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space } from '../theme'
import { ExtensionIcon, EXTENSION_ROW_DIVIDER } from './ExtensionIcon'
import { McpServerForm } from './McpServerForm'
import { McpSignIn } from './McpSignIn'
import type { CustomizeRequest } from './PluginBrowse'
import { useChatApps, WhereItWorks } from './WhereItWorks'
import { placeOfScope, scopeForPlace, withChatApp, withOthers } from '@ramu/shared/chatAppTools'
import type { McpScope } from '@ramu/shared/mcp'
import { Hint, RowLabel } from './SettingRows'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Card, Divider, Row, RowAction, SectionLabel, Sheet, T, TextField, Toggle } from './ui'
import { saysChanged } from '../runtime/hostSubscription'

type Status = McpConnectorManagement & { canAdminister: boolean; administerBlock?: AdministerBlock }
type Entry = McpConnectorManagement['connections'][number]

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
  const [busy, setBusy] = useState<string | null>(null)
  const latest = useRef(store)
  latest.current = store
  const call: HostCall = (method, ...args) => latest.current.invoke(hostId, method, ...args)
  const load = useCallback(
    () =>
      latest.current.invoke(hostId, 'mcpConnectors.status').then(
        (next) => {
          setStatus(next)
          setError('')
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
  const loginsFor = (connection: Pick<McpConnectorConnection, 'providers'>) =>
    preferences ? mcpLogins(preferences, connection) : []
  const canAdminister = status?.canAdminister === true
  const act = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key)
    try {
      await work()
      return true
    } catch (reason) {
      showError(messageOf(reason), { again: true })
      return false
    } finally {
      setBusy(null)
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
  const turnOn = (connection: McpConnectorConnection) =>
    act(connection.id, async () => {
      const logins = loginsFor(connection)
      if (!logins.length) throw new Error(say('No agent this server is offered to is signed in here.'))
      await call('mcpConnectors.turnOn', connection.id, logins)
    })
  const addRecommended = (server: (typeof RECOMMENDED_MCP_SERVERS)[number]) =>
    void act(`recommended:${server.url}`, async () => {
      const saved = await call('mcpConnectors.save', recommendedConnection(server, null, [...AGENT_PROVIDERS]))
      const logins = loginsFor(saved)
      if (logins.length) await call('mcpConnectors.turnOn', saved.id, logins).catch(() => {})
      // One that asks for a sign-in opens on it next.
      setOpenId(saved.id)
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
  const describe = (entry: Entry) => {
    const agents = [...new Set((entry.granted ?? []).map((login) => login.provider))]
    const enabled = flips[entry.connection.id] ?? entry.connection.enabled
    if (!enabled) return say('Off')
    const problem = mcpProblemView(entry, say)
    if (problem) return problem.state
    if (!agents.length) return say('Not on yet')
    return [
      agents.length === AGENT_PROVIDERS.length ? say('On for every agent') : agents.map(providerName).join(', '),
      entry.toolCount ? say('{0} tools', { 0: entry.toolCount }) : '',
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const connections = (status?.connections ?? []).filter((entry) => !entry.connection.split)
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
      <SectionLabel
        right={
          <Button
            kind="secondary"
            size="sm"
            icon={Plus}
            title={say('Add server')}
            disabled={!canAdminister}
            onPress={() => setAdding(true)}
          />
        }
      >
        {say('Your servers')}
      </SectionLabel>
      {error ? <ActionError style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>{error}</ActionError> : null}
      <Card style={{ marginHorizontal: space.l }}>
        {!status && !error ? <LoadingLine /> : null}
        {status && !connections.length ? (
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
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: space.l }}>
                <Row
                  accessibilityLabel={`${connection.name}, ${describe(entry)}`}
                  accessibilityHint={say('Opens its sign-in, tools and keys')}
                  style={{ flex: 1, paddingVertical: space.m }}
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
                <Toggle
                  accessibilityLabel={say('Use {name}', { name: connection.name })}
                  value={on}
                  disabled={!canAdminister}
                  onValueChange={(value) => toggle(entry, value)}
                />
              </View>
            </View>
          )
        })}
      </Card>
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
                      label={busy === `recommended:${server.url}` ? say('Adding…') : say('Add')}
                      onPress={() => busy === null && addRecommended(server)}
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
        loginsFor={loginsFor}
        onClose={() => setAdding(false)}
        onAdded={(id) => {
          void load()
          setOpenId(id)
        }}
      />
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
            working={busy === open.connection.id}
            logins={loginsFor(open.connection)}
            onEnabled={(value) => toggle(open, value)}
            onTurnOn={() => void turnOn(open.connection)}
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
  logins,
  onEnabled,
  onTurnOn,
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
  logins: { provider: McpConnectorConnection['providers'][number]; accountId: string }[]
  onEnabled: (enabled: boolean) => void
  onTurnOn: () => void
  onConnector: (id: string) => void
  onChanged: () => void
  onRemove: () => void
}) {
  const say = useSay()
  const store = useStore()
  const { connection } = entry
  const [tools, setTools] = useState<McpConnectorInspection['tools'] | null>(null)
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState('')
  const [secret, setSecret] = useState<{ name: string; value: string } | null>(null)
  const [savingSecret, setSavingSecret] = useState(false)
  const [placing, setPlacing] = useState(false)
  const chatApps = useChatApps(hostId)
  const kind = connection.transport.type === 'http' ? 'header' : 'env'
  // Where it works alone: every login keeps its tool choices, so nothing needs turning on again.
  const place = (scope: McpScope) => {
    setPlacing(true)
    store
      .invoke(hostId, 'mcpConnectors.setScope', connection.id, scope)
      .then(onChanged, (reason) => showError(messageOf(reason), { again: true }))
      .finally(() => setPlacing(false))
  }
  const where = placeOfScope(connection.scope)
  const check = async () => {
    const first = logins[0]
    if (!first) return setCheckError(say('No agent this server is offered to is signed in here.'))
    setChecking(true)
    setCheckError('')
    try {
      const inspection = await store.invoke(hostId, 'mcpConnectors.check', connection.id, {
        ...first,
        projectId: connection.scope.hostWide ? null : (connection.scope.projectIds[0] ?? null),
      })
      setTools(inspection.tools)
    } catch (reason) {
      setCheckError(messageOf(reason))
    } finally {
      setChecking(false)
    }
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
  const removeSecret = (name: string) =>
    void store
      .invoke(hostId, 'mcpConnectors.removeSecret', connection.id, kind, name)
      .then(onChanged, (reason) => showError(messageOf(reason), { again: true }))
  const shown =
    connection.transport.type === 'http'
      ? mcpServerHost(connection)
      : [connection.transport.command, ...connection.transport.args].join(' ')
  const owned = entry.connector
  const turnedOn = !!entry.granted?.length
  const problem = mcpProblemView(entry, say)
  const agents = [...new Set((entry.granted ?? []).map((login) => login.provider))]
  const missing = connection.providers.filter((provider) => !agents.includes(provider))
  // Who gets it beyond the agents it is on for, only when there is something to explain.
  const reach =
    !enabled || !agents.length
      ? undefined
      : problem
        ? say('{0} get its tools back once this is fixed.', { 0: agents.map(providerName).join(', ') })
        : missing.length
          ? say('Not on yet for {0}.', { 0: missing.map(providerName).join(', ') })
          : undefined
  return (
    <View style={{ paddingBottom: space.l }}>
      <T size={font.caption} tone="text2" mono numberOfLines={3} style={{ paddingHorizontal: space.l }}>
        {shown}
      </T>
      <SheetGroup footer={!canAdminister ? say(refusal) : problem ? undefined : reach}>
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
      </SheetGroup>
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
              onDone={() => {
                onChanged()
                if (!turnedOn && logins.length) onTurnOn()
              }}
            />
          ) : problem.action === 'try-again' ? (
            <View style={{ flexDirection: 'row' }}>
              <Button
                kind="secondary"
                title={say('Try again')}
                busy={checking}
                disabled={!canAdminister}
                onPress={() => void check()}
              />
            </View>
          ) : problem.action === 'edit' && entry.status === 'failed' ? (
            // Keys are entered below; the address has no form on the phone.
            <T size={font.caption} tone="text2">
              {say('Edit it on the desktop.')}
            </T>
          ) : null}
          {reach && canAdminister ? (
            <T size={font.caption} tone="text3">
              {reach}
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
      {!problem && enabled && !turnedOn ? (
        <View style={{ paddingHorizontal: space.l, paddingTop: space.m, flexDirection: 'row' }}>
          <Button
            title={working ? say('Turning on…') : say('Turn on')}
            busy={working}
            disabled={!canAdminister}
            onPress={onTurnOn}
          />
        </View>
      ) : null}
      <SectionLabel
        right={
          <Button
            kind="ghost"
            size="sm"
            title={checking ? say('Connecting…') : say('Check connection')}
            busy={checking}
            disabled={!enabled || !canAdminister}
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
      ) : problem ? null : tools ? (
        <Card style={{ marginHorizontal: space.l }}>
          {tools.slice(0, 100).map((tool, index) => (
            <View key={tool.name}>
              {index ? <Divider inset={space.l} /> : null}
              <Row style={{ paddingVertical: space.s }}>
                <RowLabel title={tool.name} description={tool.description ?? ''} />
              </Row>
            </View>
          ))}
        </Card>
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
            {secret ? (
              <View style={{ padding: space.m, gap: space.s }}>
                <TextField
                  label={say('Name')}
                  value={secret.name}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder={kind === 'header' ? 'Authorization' : 'API_KEY'}
                  onChangeText={(name) => setSecret({ ...secret, name })}
                />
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
