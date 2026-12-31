import { useEffect, useState, type ReactNode } from 'react'
import { Alert, View } from 'react-native'
import QRCode from 'qrcode'
import { SvgXml } from 'react-native-svg'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
  CAN_ASK_RIGHTS,
  CHAT_APPS,
  chatAppState,
  GROUP_RIGHTS,
  IGNORED_RIGHTS,
  OWNER_RIGHTS,
  REACTION_LABELS,
  REACTIONS_HELP,
  SLACK_MANIFEST,
  unlinkQuestion,
  WHATSAPP_SCAN,
  WHATSAPP_WARNING,
  whoCanWrite,
  type ChatAppToken,
} from '@ramu/shared/chatAppSetup'
import { levelOf, PERSON_LEVELS } from '@ramu/shared/personTools'
import { chatAppName } from '@ramu/shared/chatAppTools'
import { administerRefusal } from '@ramu/shared/devicePermissions'
import {
  CHANNEL_APP_NAMES,
  CHANNEL_KINDS,
  CHANNEL_MUTE_NOTES,
  CHANNEL_REACTIONS,
  type ChannelInfo,
  type ChannelKind,
  type ChannelReactions,
  type ChannelUpdate,
} from '@ramu/shared/types'
import { LoadingLine } from '../components/LoadingLine'
import { ActionError, Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../components/Screen'
import { ChoiceRow, Hint, RowLabel, ToggleRow } from '../components/SettingRows'
import { Button, Card, Divider, Row, SectionLabel, T, TextField } from '../components/ui'
import { useSay } from '../i18n'
import { copyText, failed, openLink } from '../runtime/feedback'
import { useStore } from '../runtime/store'
import { showToast } from '../runtime/toast'
import { useChannels } from '../runtime/useChannels'
import { usePeople } from '../runtime/usePeople'
import { useHostSettings } from '../runtime/useHostSettings'
import { font, radius, space } from '../theme'
import { useHostConnecting } from '../components/HostUnreachable'

const messageOf = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason))

/**
 * One chat app of a host: set up step by step while it is not linked, then its settings by what a person asks: who can
 * write to it, where messages go and how it replies. The tools it may use are chosen in Customize.
 */
export default function ChatAppScreen() {
  const params = useLocalSearchParams<{ host?: string; kind?: string; id?: string }>()
  const say = useSay()
  const edge = useScrolledUnderBar()
  const store = useStore()
  const host = params.host ?? store.selected
  const { summary, error, online, put } = useChannels(host)
  const connecting = useHostConnecting(host)
  const [linked, setLinked] = useState<string | null>(null)
  const kind = CHANNEL_KINDS.find((entry) => entry === params.kind)
  const id = params.id ?? linked
  const channel = summary?.channels.find((entry) => entry.id === id) ?? null
  // The steps stay up after the last code arrives, so the test message that ends them can be sent.
  const [settingUp, setSettingUp] = useState(!params.id)
  const steps = settingUp || (channel !== null && !channel.owner)
  useEffect(() => {
    if (channel && !channel.owner) setSettingUp(true)
  }, [channel])
  const app = channel?.kind ?? kind
  const title = app
    ? channel
      ? chatAppName(channel, summary?.channels ?? [])
      : CHANNEL_APP_NAMES[app]
    : say('Chat apps')
  const state = channel ? chatAppState(channel) : null
  return (
    <Screen>
      <Header
        large
        scrollEdge
        collapsed={edge.scrolled}
        title={title}
        subtitle={store.computers.find((computer) => computer.id === host)?.name}
      />
      <PageScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: space.xl * 2 }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{title}</LargeTitle>
        {error ? <ActionError style={{ paddingHorizontal: space.l }}>{error}</ActionError> : null}
        {!summary ? (
          online || connecting ? (
            error ? null : (
              <LoadingLine label={say('Loading chat apps…')} />
            )
          ) : (
            <Hint>{say('This host is not reachable right now.')}</Hint>
          )
        ) : !app || (id && !channel) ? (
          <Hint>{say('This chat app is not linked any more.')}</Hint>
        ) : (
          <>
            {state && !steps ? (
              <T tone={state.tone === 'bad' ? 'bad' : 'text2'} style={{ paddingHorizontal: space.l }}>
                {[say(state.text, state.values), state.detail && say(state.detail)].filter(Boolean).join('. ')}
              </T>
            ) : null}
            {steps ? (
              summary.canAdminister ? (
                <SetUp
                  host={host}
                  kind={app}
                  channel={channel}
                  onLinked={(next) => {
                    put(next)
                    setLinked(next.id)
                  }}
                  onFinish={() => setSettingUp(false)}
                />
              ) : (
                <Hint>{say(administerRefusal(summary.administerBlock))}</Hint>
              )
            ) : null}
            {channel && (!steps || !channel.owner) ? (
              <Settings host={host} channel={channel} canAdminister={summary.canAdminister} onChange={put} />
            ) : null}
          </>
        )}
      </PageScrollView>
    </Screen>
  )
}

/** Rows in one card, parted by hairlines. */
function Rows({ children }: { children: ReactNode[] }) {
  const rows = children.flat().filter(Boolean)
  if (!rows.length) return null
  return (
    <Card style={{ marginHorizontal: space.l }}>
      {rows.map((row, index) => (
        // The rows of one card keep their order while it shows.
        <View key={index}>
          {index ? <Divider inset={space.l} /> : null}
          {row}
        </View>
      ))}
    </Card>
  )
}

function Settings({
  host,
  channel,
  canAdminister,
  onChange,
}: {
  host: string
  channel: ChannelInfo
  canAdminister: boolean
  onChange: (next: ChannelInfo) => void
}) {
  const say = useSay()
  const router = useRouter()
  const { invoke, mayUse } = useStore()
  const settings = useHostSettings(host, true)
  const [busy, setBusy] = useState(false)
  const [newToken, setNewToken] = useState(false)
  const run = (work: Promise<ChannelInfo>) => {
    setBusy(true)
    void work.then(onChange, failed).finally(() => setBusy(false))
  }
  const update = (change: ChannelUpdate) => run(invoke(host, 'channels.update', channel.id, change))
  const { people } = usePeople(host)
  const who = whoCanWrite(channel)
  const unlink = unlinkQuestion(channel)
  const here = `channel:${channel.id}`
  const reachMeOn = settings.state.status === 'ready' ? settings.read('notifications.reachMeOn') : undefined
  const signInAgain = channel.needsToken || !!(channel.account && channel.qr)
  const disabled = busy || !canAdminister
  // Nobody can write yet: there is only the set-up above, and leaving it.
  const bare = !channel.owner && channel.canAsk.length + channel.groups.length === 0
  const remove = (name: string, change: ChannelUpdate) =>
    Alert.alert(say('Remove {0}?', { 0: name }), say('Ramu stops answering there.'), [
      { text: say('Cancel'), style: 'cancel' },
      { text: say('Remove'), style: 'destructive', onPress: () => update(change) },
    ])
  return (
    <>
      {canAdminister && (signInAgain || newToken) ? (
        <SignInAgain
          host={host}
          channel={channel}
          onChange={(next) => {
            setNewToken(false)
            onChange(next)
          }}
        />
      ) : null}
      {bare ? null : (
        <>
          <SectionLabel>{say('Who can write to it')}</SectionLabel>
          <Hint>{say(who.text, who.values)}</Hint>
          <View style={{ height: space.s }} />
          <Rows>
            {[
              channel.owner ? (
                <Row>
                  <RowLabel title={say('You ({0})', { 0: channel.owner.name })} help={say(OWNER_RIGHTS)} />
                </Row>
              ) : null,
              ...channel.canAsk.map((entry) => {
                // An older host keeps no level per person, so there is nothing to open.
                const person = people?.personTools
                  ? people.people.find((item) =>
                      item.accounts.some((account) => account.channelId === channel.id && account.id === entry.id),
                    )
                  : undefined
                const level = person && PERSON_LEVELS.find((item) => item.id === levelOf(person))
                return (
                  <PersonRow
                    key={entry.id}
                    title={person?.called ?? entry.name}
                    help={level ? `${say(level.label)}. ${say(level.help)}` : say(CAN_ASK_RIGHTS)}
                    onOpen={
                      person && (() => router.push({ pathname: '/chat-person', params: { host, id: person.id } }))
                    }
                    action={say('Remove')}
                    disabled={disabled}
                    onPress={() =>
                      remove(entry.name, { canAsk: channel.canAsk.filter((other) => other.id !== entry.id) })
                    }
                  />
                )
              }),
              ...channel.groups.map((group) => (
                <PersonRow
                  key={group.id}
                  title={say('Group {0}', { 0: group.name })}
                  help={say(GROUP_RIGHTS)}
                  onOpen={
                    people?.repositories &&
                    (() =>
                      router.push({
                        pathname: '/chat-group',
                        params: { host, channel: channel.id, group: group.id, name: group.name },
                      }))
                  }
                  action={say('Remove')}
                  disabled={disabled}
                  onPress={() =>
                    remove(group.name, { groups: channel.groups.filter((other) => other.id !== group.id) })
                  }
                />
              )),
              ...channel.ignored.map((entry) => (
                <PersonRow
                  key={`${entry.kind}:${entry.id}`}
                  title={say(entry.kind === 'group' ? 'Group {0} (not allowed)' : '{0} (not allowed)', {
                    0: entry.name,
                  })}
                  help={say(IGNORED_RIGHTS, { 0: String(entry.count) })}
                  action={say('Allow')}
                  disabled={disabled}
                  onPress={() =>
                    Alert.alert(
                      say('Allow {0}?', { 0: entry.name }),
                      say(entry.kind === 'group' ? GROUP_RIGHTS : CAN_ASK_RIGHTS),
                      [
                        { text: say('Cancel'), style: 'cancel' },
                        {
                          text: say('Allow'),
                          onPress: () =>
                            update(
                              entry.kind === 'group'
                                ? { groups: [...channel.groups, { id: entry.id, name: entry.name }] }
                                : { canAsk: [...channel.canAsk, { id: entry.id, name: entry.name }] },
                            ),
                        },
                      ],
                    )
                  }
                />
              )),
            ]}
          </Rows>
          <SectionLabel>{say('Where messages go')}</SectionLabel>
          <Rows>
            {[
              channel.owner && reachMeOn !== undefined ? (
                <ToggleRow
                  title={say('Reach me here when I am away')}
                  help={say('Notices about your threads come to your direct messages here instead of your phone.')}
                  value={reachMeOn === here}
                  disabled={!mayUse(host, 'settings')}
                  onChange={(on) => settings.set('notifications.reachMeOn', on ? here : 'phone')}
                />
              ) : null,
              channel.notifications ? (
                <ToggleRow
                  title={say('Mute notifications')}
                  help={`${say('Only a question waiting for you and a finished answer notify.')} ${say(CHANNEL_MUTE_NOTES[channel.kind])}`}
                  value={channel.notifications === 'muted'}
                  disabled={busy}
                  onChange={(muted) => run(invoke(host, 'channels.notifications', channel.id, muted ? 'muted' : 'all'))}
                />
              ) : null,
            ]}
          </Rows>
          <SectionLabel>{say('What it may do')}</SectionLabel>
          <Rows>
            {[
              <Row key="tools" onPress={() => router.push({ pathname: '/customize', params: { host } })}>
                <RowLabel
                  title={say('Tools')}
                  help={say('Open an MCP server or skill in Customize and choose where it works.')}
                />
              </Row>,
            ]}
          </Rows>
          <SectionLabel>{say('How it replies')}</SectionLabel>
          <Rows>
            {[
              <ChoiceRow
                key="reactions"
                title={say('Reactions')}
                help={say(REACTIONS_HELP)}
                value={channel.reactions}
                options={CHANNEL_REACTIONS.map((value) => ({ value, label: say(REACTION_LABELS[value]) }))}
                disabled={disabled}
                onChange={(value) => update({ reactions: value as ChannelReactions })}
              />,
            ]}
          </Rows>
        </>
      )}
      <SectionLabel>{say('Connection')}</SectionLabel>
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        {channel.owner ? <TestMessage host={host} channel={channel} /> : null}
        {canAdminister && channel.kind !== 'whatsapp' && channel.account && !signInAgain && !newToken ? (
          <Button kind="secondary" title={say('Replace the token')} onPress={() => setNewToken(true)} />
        ) : null}
        {canAdminister ? (
          <Button
            kind="destructive"
            title={say('Unlink…')}
            disabled={busy}
            onPress={() =>
              Alert.alert(say(unlink.title, unlink.values), say(unlink.body, unlink.values), [
                { text: say('Cancel'), style: 'cancel' },
                {
                  text: say('Unlink'),
                  style: 'destructive',
                  onPress: () =>
                    void invoke(host, 'channels.remove', channel.id).then(
                      () => (router.canGoBack() ? router.back() : undefined),
                      failed,
                    ),
                },
              ])
            }
          />
        ) : null}
      </View>
      {bare ? null : (
        <Hint>{say('Notes on people, group profiles and the monthly limit are in Settings on the host.')}</Hint>
      )}
    </>
  )
}

function PersonRow({
  title,
  help,
  action,
  disabled,
  onPress,
  onOpen,
}: {
  title: string
  help: string
  action: string
  disabled: boolean
  onPress: () => void
  /** Opens what the person may do. */
  onOpen?: () => void
}) {
  return (
    <Row onPress={onOpen}>
      <RowLabel title={title} help={help} />
      <Button
        size="sm"
        kind="secondary"
        title={action}
        accessibilityLabel={`${action}: ${title}`}
        disabled={disabled}
        onPress={onPress}
      />
    </Row>
  )
}

/** Setting the app up as numbered steps, one card, ending in a test message that shows it works. */
function SetUp({
  host,
  kind,
  channel,
  onLinked,
  onFinish,
}: {
  host: string
  kind: ChannelKind
  channel: ChannelInfo | null
  onLinked: (next: ChannelInfo) => void
  onFinish: () => void
}) {
  const say = useSay()
  const { invoke } = useStore()
  const app = CHAT_APPS[kind]
  const [tokens, setTokens] = useState<Record<ChatAppToken, string>>({ token: '', appToken: '' })
  const [separate, setSeparate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fields = app.steps.flatMap((step) => (step.field ? [step.field.token] : []))
  const ready = kind === 'whatsapp' ? separate : fields.every((field) => tokens[field].trim().length >= 8)
  const signedIn = !!channel?.account
  const link = () => {
    setBusy(true)
    setError(null)
    void invoke(host, 'channels.add', kind, ...fields.map((field) => tokens[field].trim()))
      .then(onLinked, (reason: unknown) => setError(messageOf(reason)))
      .finally(() => setBusy(false))
  }
  const code = app.steps.length + (kind === 'whatsapp' ? 2 : 1)
  return (
    <Card style={{ marginHorizontal: space.l }}>
      <View style={{ padding: space.l, gap: space.l }}>
        {app.steps.map((step, index) => (
          <Step key={step.text} number={index + 1} done={!!channel} text={say(step.text)}>
            {channel ? null : (
              <>
                {step.manifest ? (
                  <Button
                    size="sm"
                    kind="secondary"
                    title={say('Copy the manifest')}
                    onPress={() => void copyText(SLACK_MANIFEST)}
                  />
                ) : null}
                {step.page ? (
                  <Button
                    size="sm"
                    kind="secondary"
                    title={say(step.page.label)}
                    onPress={() => void openLink(step.page!.url)}
                  />
                ) : null}
                {step.field ? (
                  <TokenField
                    label={say(step.field.label)}
                    value={tokens[step.field.token]}
                    disabled={busy}
                    onChange={(value) => setTokens({ ...tokens, [step.field!.token]: value })}
                  />
                ) : null}
              </>
            )}
          </Step>
        ))}
        {!channel ? (
          <View style={{ gap: space.m }}>
            {kind === 'whatsapp' ? (
              <>
                <T tone="bad" size={font.caption}>
                  {say(WHATSAPP_WARNING)}
                </T>
                <ToggleRow
                  title={say('I will link a separate number, not my own')}
                  value={separate}
                  disabled={busy}
                  onChange={setSeparate}
                />
              </>
            ) : null}
            {error ? <ActionError>{error}</ActionError> : null}
            <Button
              title={busy ? say('Checking…') : kind === 'whatsapp' ? say('Show the QR code') : say('Check and link')}
              busy={busy}
              disabled={!ready}
              onPress={link}
            />
            <T size={font.caption} tone="text2">
              {say(app.tokenCheck)}
            </T>
          </View>
        ) : null}
        {kind === 'whatsapp' ? (
          <Step
            number={2}
            done={signedIn}
            waiting={!channel}
            text={say(channel && !signedIn ? WHATSAPP_SCAN : 'Scan the QR code with that phone.')}
          >
            {channel && !signedIn ? <ScanCode channel={channel} /> : null}
          </Step>
        ) : null}
        <Step
          number={code}
          done={!!channel?.owner}
          waiting={!signedIn}
          text={
            channel && signedIn && !channel.owner
              ? say(app.send, { 0: channel.account })
              : say('Send Ramu a code from your own account, so it knows you.')
          }
        >
          {channel && signedIn && !channel.owner ? (
            <>
              <T size={font.title} weight="600" copyable={channel.linkCode ?? ''} style={{ letterSpacing: 2 }}>
                {channel.linkCode}
              </T>
              {channel.link ? (
                <Button
                  size="sm"
                  kind="secondary"
                  title={say(app.openApp)}
                  onPress={() => void openLink(channel.link)}
                />
              ) : null}
              <T size={font.caption} tone="text2">
                {say('Waiting for your message…')}
              </T>
            </>
          ) : null}
        </Step>
        <Step number={code + 1} waiting={!channel?.owner} text={say('Check that a message from Ramu arrives.')}>
          {channel?.owner ? (
            <>
              <TestMessage host={host} channel={channel} />
              <Button kind="ghost" title={say('Open its settings')} onPress={onFinish} />
            </>
          ) : null}
        </Step>
      </View>
    </Card>
  )
}

function Step({
  number,
  text,
  done = false,
  waiting = false,
  children,
}: {
  number: number
  text: string
  done?: boolean
  waiting?: boolean
  children?: ReactNode
}) {
  const say = useSay()
  const tone = done || waiting ? 'text2' : 'text'
  return (
    <View style={{ flexDirection: 'row', gap: space.m }}>
      <T tone={tone} accessibilityLabel={done ? say('Step {0}, done', { 0: String(number) }) : undefined}>
        {done ? '✓' : `${number}.`}
      </T>
      <View style={{ flex: 1, gap: space.m, alignItems: 'stretch' }}>
        <T tone={tone}>{text}</T>
        {children}
      </View>
    </View>
  )
}

function TokenField({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <TextField
      label={label}
      value={value}
      secureTextEntry
      autoCapitalize="none"
      autoCorrect={false}
      disabled={disabled}
      onChangeText={onChange}
    />
  )
}

/** WhatsApp's device-link code, for the separate number's phone to scan from this one. */
function ScanCode({ channel }: { channel: ChannelInfo }) {
  const say = useSay()
  const [svg, setSvg] = useState('')
  const code = channel.qr
  useEffect(() => {
    let live = true
    setSvg('')
    if (code)
      void QRCode.toString(code, { type: 'svg', margin: 2 }).then(
        (next) => live && setSvg(next),
        () => {},
      )
    return () => {
      live = false
    }
  }, [code])
  return (
    <>
      {channel.error ? <ActionError>{say(channel.error)}</ActionError> : null}
      <View
        accessible
        accessibilityLabel={svg ? say('WhatsApp link code') : say('Waiting for the code…')}
        style={{ alignSelf: 'center', backgroundColor: '#ffffff', borderRadius: radius.m, padding: space.s }}
      >
        {svg ? <SvgXml xml={svg} width={220} height={220} /> : <View style={{ width: 220, height: 220 }} />}
      </View>
    </>
  )
}

function TestMessage({ host, channel }: { host: string; channel: ChannelInfo }) {
  const say = useSay()
  const { invoke } = useStore()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <View style={{ gap: space.s }}>
      <Button
        kind="secondary"
        title={say('Send a test message')}
        busy={busy}
        onPress={() => {
          setBusy(true)
          setError(null)
          void invoke(host, 'channels.test', channel.id)
            .then(
              () =>
                showToast(say('Sent. Look in your direct messages on {0}.', { 0: CHANNEL_APP_NAMES[channel.kind] })),
              (reason: unknown) => setError(messageOf(reason)),
            )
            .finally(() => setBusy(false))
        }}
      />
      {error ? <ActionError>{error}</ActionError> : null}
    </View>
  )
}

/** A new token for a bot the app refused, or WhatsApp's code to scan again; nothing else changes. */
function SignInAgain({
  host,
  channel,
  onChange,
}: {
  host: string
  channel: ChannelInfo
  onChange: (next: ChannelInfo) => void
}) {
  const say = useSay()
  const { invoke } = useStore()
  const app = CHAT_APPS[channel.kind]
  const [tokens, setTokens] = useState<Record<ChatAppToken, string>>({ token: '', appToken: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fields = app.steps.flatMap((step) => (step.field ? [step.field] : []))
  return (
    <Card style={{ marginHorizontal: space.l, marginTop: space.m }}>
      <View style={{ padding: space.l, gap: space.m }}>
        <T>{say(channel.kind === 'whatsapp' ? WHATSAPP_SCAN : app.newToken)}</T>
        {channel.kind === 'whatsapp' ? (
          <ScanCode channel={channel} />
        ) : (
          <>
            {fields.map((field) => (
              <TokenField
                key={field.token}
                label={say(field.label)}
                value={tokens[field.token]}
                disabled={busy}
                onChange={(value) => setTokens({ ...tokens, [field.token]: value })}
              />
            ))}
            {error ? <ActionError>{error}</ActionError> : null}
            <Button
              title={say('Check and use it')}
              busy={busy}
              disabled={!fields.some((field) => tokens[field.token].trim().length >= 8)}
              onPress={() => {
                setBusy(true)
                setError(null)
                void invoke(host, 'channels.setToken', channel.id, tokens.token.trim(), tokens.appToken.trim())
                  .then(onChange, (reason: unknown) => setError(messageOf(reason)))
                  .finally(() => setBusy(false))
              }}
            />
          </>
        )}
      </View>
    </Card>
  )
}
