import { CutText } from './CutText'
import { LoadingLine } from './LoadingLine'
import { ActionError } from './Screen'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Linking, View } from 'react-native'
import {
  connectorIsOn,
  connectorNeedsSetup,
  connectorWaitsForKey,
  type ConnectorListing,
  type InstalledConnector,
} from '@ramu/shared/builtInConnectors'
import { administerRefusal, type AdministerBlock } from '@ramu/shared/devicePermissions'
import { mcpLogins, type WaitingTool } from '@ramu/shared/toolSync'
import { useSay } from '../i18n'
import { optimistic, messageOf } from '../runtime/customize'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space } from '../theme'
import { ExtensionIcon, EXTENSION_ROW_DIVIDER } from './ExtensionIcon'
import { McpSignIn } from './McpSignIn'
import type { CustomizeRequest } from './PluginBrowse'
import { Hint, RowLabel } from './SettingRows'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Card, Divider, Row, RowAction, SectionLabel, Sheet, T, TextField, Toggle } from './ui'
import { saysChanged } from '../runtime/hostSubscription'

const lacksKey = (connector: InstalledConnector) => connector.credentials.some((slot) => slot.state !== 'saved')

/**
 * Customize → Connectors on the phone: the services built into Ramu (Jira, Linear, Google, Microsoft). Sign in to one,
 * paste its key, turn it or one of its parts on and off, and remove it; the host keeps every credential. Servers and
 * skills other hosts sent wait here to be reviewed on the host.
 */
export function ConnectorSettings({ hostId, ask, onTaken }: { hostId: string } & CustomizeRequest) {
  const say = useSay()
  const store = useStore()
  const online = store.isOnline(hostId)
  const [connectors, setConnectors] = useState<InstalledConnector[] | null>(null)
  const [listings, setListings] = useState<ConnectorListing[]>([])
  const [waiting, setWaiting] = useState<WaitingTool[]>([])
  const [canAdminister, setCanAdminister] = useState(false)
  const [block, setBlock] = useState<AdministerBlock | undefined>()
  const [error, setError] = useState('')
  const [flips, setFlips] = useState<Record<string, boolean>>({})
  const [openId, setOpenId] = useState<string | null>(null)
  // A service opened from Sign in is only tried until its key is saved or its sign-in starts: closing it before then
  // takes it out again, so looking at a service never leaves it added.
  const [trial, setTrial] = useState<string | null>(null)
  // What is under way, each on its own, so a service that is slow holds up no other.
  const [busy, setBusy] = useState<readonly string[]>([])
  const [signInFailed, setSignInFailed] = useState<{ connectorId: string; slot: string; message: string } | null>(null)
  const runtime = useRef(store)
  runtime.current = store
  const read = useCallback(() => {
    void runtime.current.invoke(hostId, 'connectors.list').then(
      (next) => {
        setConnectors(next)
        setError('')
      },
      (reason: unknown) => setError(messageOf(reason)),
    )
    void runtime.current.invoke(hostId, 'connectors.available').then(setListings, () => {})
    void runtime.current.invoke(hostId, 'mcpConnectors.status').then(
      (status) => {
        setCanAdminister(status.canAdminister)
        setBlock(status.administerBlock)
      },
      () => {},
    )
  }, [hostId])
  useEffect(() => {
    if (!online) return
    const readWaiting = () =>
      void runtime.current.invoke(hostId, 'toolSync.status').then(
        (next) => setWaiting(next.waiting),
        () => {},
      )
    read()
    readWaiting()
    return runtime.current.subscribe(hostId, (...[channel, payload]) => {
      if (channel === 'connectors:changed' || channel === 'background:connection') read()
      // An account sign-in finishes on the MCP connection the connector added.
      if (channel === 'mcp:changed') read()
      if (channel === 'connectors:signInFailed') setSignInFailed(payload)
      if (saysChanged(channel, 'toolSync:changed', 'mcp:changed')) readWaiting()
    })
  }, [hostId, online, read])
  const act = async (key: string, work: () => Promise<unknown>) => {
    setBusy((all) => [...all, key])
    try {
      await work()
    } catch (reason) {
      showError(messageOf(reason), { again: true })
    } finally {
      setBusy((all) => all.filter((entry) => entry !== key))
      read()
    }
  }
  const preferences = store.appPreferences[hostId]
  /** A suite's parts that are on but were never turned on for this host's logins get each tool's default. */
  const turnOnParts = async (connector: InstalledConnector, only?: string) => {
    if (!preferences) return
    const status = await store.invoke(hostId, 'mcpConnectors.status')
    for (const part of connector.parts ?? []) {
      if (!part.connectionId || (only ? part.server !== only : !part.on)) continue
      const entry = status.connections.find((item) => item.connection.id === part.connectionId)
      if (!entry || entry.granted?.length) continue
      const logins = mcpLogins(preferences, entry.connection)
      if (logins.length) await store.invoke(hostId, 'mcpConnectors.turnOn', part.connectionId, logins)
    }
  }
  const signIn = (name: string) =>
    void act(`listing:${name}`, async () => {
      const connector = await store.invoke(hostId, 'connectors.add', name)
      setTrial(connector.id)
      setOpenId(connector.id)
    })
  const setEnabled = (connector: InstalledConnector, enabled: boolean) =>
    void optimistic({
      apply: () => setFlips((all) => ({ ...all, [connector.id]: enabled })),
      revert: () => setFlips(({ [connector.id]: _gone, ...rest }) => rest),
      save: async () => {
        const saved = await store.invoke(hostId, 'connectors.setEnabled', connector.id, enabled)
        setConnectors((all) => all?.map((entry) => (entry.id === saved.id ? saved : entry)) ?? all)
        setFlips(({ [connector.id]: _gone, ...rest }) => rest)
      },
      failed: (reason) => showError(`${say('Could not save')}: ${messageOf(reason)}`, { again: true }),
    })
  // The switch shows whether agents really have it: one with no key yet opens on where to add it.
  const toggle = (connector: InstalledConnector, on: boolean) => {
    if (!on || !lacksKey(connector)) return setEnabled(connector, on)
    setOpenId(connector.id)
    if (!connector.enabled)
      void act(connector.id, () => store.invoke(hostId, 'connectors.setEnabled', connector.id, true))
  }
  const setPart = (connector: InstalledConnector, server: string, on: boolean) => {
    const key = `${connector.id}:${server}`
    void optimistic({
      apply: () => setFlips((all) => ({ ...all, [key]: on })),
      revert: () => setFlips(({ [key]: _gone, ...rest }) => rest),
      save: async () => {
        const saved = await store.invoke(hostId, 'connectors.setPart', connector.id, server, on)
        setConnectors((all) => all?.map((entry) => (entry.id === saved.id ? saved : entry)) ?? all)
        setFlips(({ [key]: _gone, ...rest }) => rest)
        if (on) await turnOnParts(saved, server).catch(() => {})
      },
      failed: (reason) => showError(`${say('Could not save')}: ${messageOf(reason)}`, { again: true }),
    })
  }
  useEffect(() => {
    if (!ask || !connectors) return
    if ('open' in ask) setOpenId(ask.open)
    else signIn(ask.add)
    onTaken()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- answers each request once, after the list is read
  }, [ask, connectors])
  const close = () => {
    const tried = connectors?.find((connector) => connector.id === trial && connector.id === openId)
    setOpenId(null)
    setTrial(null)
    if (tried && connectorNeedsSetup(tried))
      void store.invoke(hostId, 'connectors.remove', tried.id).then(read, (reason) => showError(messageOf(reason)))
  }
  const remove = (connector: InstalledConnector) =>
    Alert.alert(
      say('Remove {name}?', { name: connector.label }),
      say('Its skills, MCP servers, rule and saved key go with it. Threads already running keep what they had.'),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Remove'),
          style: 'destructive',
          onPress: () =>
            void act(`remove:${connector.id}`, async () => {
              await store.invoke(hostId, 'connectors.remove', connector.id)
              setOpenId(null)
              setTrial(null)
            }),
        },
      ],
    )
  const trying = connectors?.find((connector) => connector.id === trial)?.name
  const added = (connectors ?? []).filter((connector) => connector.id !== trial)
  const available = listings.filter((listing) => !listing.added || listing.name === trying)
  const open = connectors?.find((connector) => connector.id === openId) ?? null
  if (!online)
    return (
      <T tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.l }}>
        {say('Reconnect to use these controls.')}
      </T>
    )
  return (
    <View>
      {waiting.length ? (
        <>
          <SectionLabel>{say('From your other hosts')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            {waiting.map((entry, index) => (
              <View key={entry.key}>
                {index ? <Divider inset={space.l} /> : null}
                <Row style={{ paddingVertical: space.m }}>
                  <RowLabel
                    title={entry.tool.name}
                    help={
                      entry.tool.kind === 'mcp'
                        ? say('From {0} · review it in Connectors on the host', { 0: entry.from })
                        : say('From {0} · review it in Skills on the host', { 0: entry.from })
                    }
                  />
                </Row>
              </View>
            ))}
          </Card>
        </>
      ) : null}
      <SectionLabel>{say('Signed in')}</SectionLabel>
      {error ? <ActionError style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>{error}</ActionError> : null}
      <Card style={{ marginHorizontal: space.l }}>
        {connectors === null && !error ? <LoadingLine /> : null}
        {connectors && !added.length ? (
          <Row style={{ paddingVertical: space.m }}>
            <RowLabel title={say('None signed in yet. Pick one below.')} />
          </Row>
        ) : null}
        {added.map((connector, index) => {
          const enabled = flips[connector.id] ?? connector.enabled
          const waiting = connectorWaitsForKey({ ...connector, enabled })
          const help = [
            !enabled ? say('Off') : waiting ? say('Waiting for its key') : null,
            !connectorNeedsSetup(connector)
              ? null
              : enabled && !waiting
                ? say('Sign in for its tools')
                : say('Needs setup'),
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <View key={connector.id}>
              {index ? <Divider {...EXTENSION_ROW_DIVIDER} /> : null}
              <Row
                accessibilityLabel={[connector.label, help].filter(Boolean).join(', ')}
                accessibilityHint={say('Opens its sign-in and keys')}
                style={{ paddingVertical: space.m }}
                action={
                  <Toggle
                    accessibilityLabel={say('Use {name}', { name: connector.label })}
                    value={connectorIsOn({ ...connector, enabled })}
                    disabled={!canAdminister}
                    onValueChange={(value) => toggle(connector, value)}
                  />
                }
                onPress={() => setOpenId(connector.id)}
              >
                <ExtensionIcon name={connector.name} />
                <RowLabel title={connector.label} description={connector.description} help={help || undefined} />
              </Row>
            </View>
          )
        })}
      </Card>
      {available.length ? (
        <>
          <SectionLabel>{say('Built into Ramu')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            {available.map((listing, index) => (
              <View key={listing.name}>
                {index ? <Divider {...EXTENSION_ROW_DIVIDER} /> : null}
                <Row style={{ paddingVertical: space.m }}>
                  <ExtensionIcon name={listing.name} />
                  <RowLabel title={listing.label} description={listing.description} />
                  {canAdminister ? (
                    <RowAction
                      label={busy.includes(`listing:${listing.name}`) ? say('Signing in…') : say('Sign in')}
                      onPress={() => !busy.includes(`listing:${listing.name}`) && signIn(listing.name)}
                    />
                  ) : null}
                </Row>
              </View>
            ))}
          </Card>
          <Hint>{say('Sign in; there is nothing to install.')}</Hint>
        </>
      ) : null}
      <Sheet open={!!open} onClose={close} title={open?.label}>
        {open ? (
          <ConnectorDetail
            key={open.id}
            hostId={hostId}
            connector={open}
            enabled={flips[open.id] ?? open.enabled}
            partOn={(server, on) => flips[`${open.id}:${server}`] ?? on}
            canAdminister={canAdminister}
            refusal={administerRefusal(block)}
            busy={busy.includes(open.id) || busy.includes(`remove:${open.id}`)}
            signInFailed={signInFailed?.connectorId === open.id ? signInFailed : null}
            onEnabled={(value) => toggle(open, value)}
            onPart={(server, on) => setPart(open, server, on)}
            onSaved={() => {
              setTrial(null)
              read()
            }}
            onRemove={() => remove(open)}
          />
        ) : null}
      </Sheet>
    </View>
  )
}

/** An added connector in its sheet: on or off, each account to sign in to, each key to paste, its parts, Remove. */
function ConnectorDetail({
  hostId,
  connector,
  enabled,
  partOn,
  canAdminister,
  refusal,
  busy,
  signInFailed,
  onEnabled,
  onPart,
  onSaved,
  onRemove,
}: {
  hostId: string
  connector: InstalledConnector
  enabled: boolean
  partOn: (server: string, on: boolean) => boolean
  canAdminister: boolean
  /** Why changes are off here, in the host's words. */
  refusal: string
  busy: boolean
  signInFailed: { slot: string; message: string } | null
  onEnabled: (enabled: boolean) => void
  onPart: (server: string, on: boolean) => void
  onSaved: () => void
  onRemove: () => void
}) {
  const say = useSay()
  const store = useStore()
  const waitingForKey = connectorWaitsForKey({ ...connector, enabled })
  const on = connectorIsOn({ ...connector, enabled })
  const signOut = (connectionId: string) =>
    void store
      .invoke(hostId, 'mcpConnectors.disconnect', connectionId)
      .then(onSaved, (reason) => showError(messageOf(reason), { again: true }))
  return (
    <View style={{ paddingBottom: space.l }}>
      <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
        {connector.description}
      </T>
      <SheetGroup footer={canAdminister ? undefined : say(refusal)}>
        <SheetOption
          title={!enabled ? say('Off') : waitingForKey ? say('Waiting for its key') : say('On')}
          help={
            !enabled
              ? say('Agents do not get it until you turn it on.')
              : waitingForKey
                ? say('Agents get it once the key below is saved.')
                : say('Agents use it in new turns.')
          }
          trailing={
            <Toggle
              accessibilityLabel={say('Use {name}', { name: connector.label })}
              value={on}
              disabled={!canAdminister || waitingForKey}
              onValueChange={onEnabled}
            />
          }
        />
      </SheetGroup>
      {connector.accounts.map((account) =>
        account.connectionId ? (
          <View key={account.server} style={{ paddingHorizontal: space.l, paddingTop: space.m, gap: space.s }}>
            <T weight="500">{account.signedIn ? say('{label}: signed in', { label: account.label }) : account.label}</T>
            {account.signedIn ? (
              <View style={{ flexDirection: 'row' }}>
                <Button
                  kind="ghost"
                  title={say('Sign out')}
                  disabled={!canAdminister}
                  onPress={() => signOut(account.connectionId!)}
                />
              </View>
            ) : (
              <McpSignIn
                hostId={hostId}
                connectionId={account.connectionId}
                label={say('Sign in to {label}', { label: account.label })}
                disabled={!canAdminister}
                onDone={onSaved}
              />
            )}
          </View>
        ) : null,
      )}
      {connector.credentials.map((slot) => (
        <ConnectorKey
          key={slot.id}
          hostId={hostId}
          connector={connector}
          slot={slot}
          disabled={!canAdminister}
          failure={signInFailed?.slot === slot.id ? signInFailed.message : null}
          onSaved={onSaved}
        />
      ))}
      {connector.parts?.length ? (
        <SheetGroup
          title={say('Its parts')}
          footer={say('One sign-in covers every part; turning one off takes only its tools.')}
        >
          {connector.parts.map((part) => (
            <SheetOption
              key={part.server}
              title={part.label}
              trailing={
                <Toggle
                  accessibilityLabel={say('Use {name}', { name: part.label })}
                  value={on && partOn(part.server, part.on)}
                  disabled={!canAdminister || !on}
                  onValueChange={(on) => onPart(part.server, on)}
                />
              }
            />
          ))}
        </SheetGroup>
      ) : null}
      <SheetGroup>
        <SheetOption title={say('Remove')} danger disabled={!canAdminister || busy} onPress={onRemove} />
      </SheetGroup>
    </View>
  )
}

/** One key on a connector: what is saved and Replace or Remove, or a secure field to paste it (or a client id to sign in with). */
function ConnectorKey({
  hostId,
  connector,
  slot,
  disabled,
  failure,
  onSaved,
}: {
  hostId: string
  connector: InstalledConnector
  slot: InstalledConnector['credentials'][number]
  disabled: boolean
  /** Why the host's last browser sign-in for this key failed, which it reports after the browser comes back. */
  failure: string | null
  onSaved: () => void
}) {
  const say = useSay()
  const store = useStore()
  const declared = connector.slots.find((entry) => entry.id === slot.id)
  const [editing, setEditing] = useState(slot.state !== 'saved')
  const [token, setToken] = useState('')
  const [secret, setSecret] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [started, setStarted] = useState(false)
  if (!declared) return null
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await work()
      setToken('')
      setSecret('')
      setFields({})
      onSaved()
      return true
    } catch (reason) {
      setError(messageOf(reason))
      return false
    } finally {
      setBusy(false)
    }
  }
  const signIn = declared.kind === 'sign-in'
  const submit = () =>
    void run(async () => {
      if (signIn) {
        const { url } = await store.invoke(hostId, 'connectors.signIn', connector.id, slot.id, {
          clientId: token.trim(),
          ...(declared.clientSecret ? { clientSecret: secret.trim() } : {}),
        })
        setStarted(true)
        await Linking.openURL(url)
      } else {
        await store.invoke(hostId, 'connectors.setCredential', connector.id, slot.id, { token, fields })
        setEditing(false)
      }
    })
  const problem = error || failure
  if (!editing && slot.state === 'saved')
    return (
      <View style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <CutText fill lines={2}>
            {declared.label}: {slot.account}
          </CutText>
          <Button kind="ghost" size="sm" title={say('Replace')} disabled={disabled} onPress={() => setEditing(true)} />
          <Button
            kind="ghost"
            size="sm"
            title={say('Remove')}
            accessibilityLabel={say('Remove {0}', { 0: declared.label })}
            disabled={disabled || busy}
            onPress={() => void run(() => store.invoke(hostId, 'connectors.removeCredential', connector.id, slot.id))}
          />
        </View>
      </View>
    )
  return (
    <View style={{ paddingTop: space.s }}>
      <SectionLabel>{declared.label}</SectionLabel>
      <Card style={{ marginHorizontal: space.l, padding: space.m, gap: space.m }}>
        <T size={font.caption} tone="text2">
          {signIn
            ? declared.clientSecret
              ? say('Sign in with your own client: paste its client id and secret, then finish in the browser.')
              : say('Sign in with your own client: paste its client id, then finish in the browser.')
            : say('Paste {label}. It stays in the host’s credential store.', { label: declared.label })}
          {declared.scope ? ` ${say('Scope: {scope}', { scope: declared.scope })}` : ''}
        </T>
        {declared.page ? (
          <View style={{ flexDirection: 'row' }}>
            <Button
              kind="link"
              title={signIn ? say('Make a client') : say('Get one')}
              onPress={() => void Linking.openURL(declared.page!)}
            />
          </View>
        ) : null}
        <TextField
          label={signIn ? say('Client id') : declared.label}
          value={token}
          secureTextEntry={!signIn}
          autoCapitalize="none"
          autoCorrect={false}
          textContentType={signIn ? 'none' : 'password'}
          disabled={disabled || busy}
          onChangeText={setToken}
        />
        {signIn && declared.clientSecret ? (
          <TextField
            label={say('Client secret')}
            value={secret}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="password"
            disabled={disabled || busy}
            onChangeText={setSecret}
          />
        ) : null}
        {!signIn
          ? declared.fields.map((field) => (
              <TextField
                key={field.id}
                label={field.label}
                value={fields[field.id] ?? ''}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType={field.kind === 'url' ? 'url' : 'default'}
                disabled={disabled || busy}
                onChangeText={(value) => setFields({ ...fields, [field.id]: value })}
              />
            ))
          : null}
        {started && signIn ? (
          <T size={font.caption} tone="text2">
            {say(
              'The service returns to the host to finish. If its page does not load on this phone, sign in on the host.',
            )}
          </T>
        ) : null}
        {problem ? <ActionError size={font.caption}>{problem}</ActionError> : null}
        <View style={{ flexDirection: 'row', gap: space.s }}>
          <Button
            title={signIn ? say('Sign in') : busy ? say('Checking…') : say('Save')}
            busy={busy}
            disabled={disabled || !token.trim() || (signIn && !!declared.clientSecret && !secret.trim())}
            onPress={submit}
          />
          {slot.state === 'saved' ? (
            <Button kind="ghost" title={say('Cancel')} onPress={() => setEditing(false)} />
          ) : null}
        </View>
      </Card>
    </View>
  )
}
