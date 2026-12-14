import { LoadingLine } from '@/components/loading-line'
import { Fragment, useContext, useEffect, useId, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, X } from '@/icons'
import {
  CHANNEL_KINDS,
  CHANNEL_MUTE_NOTES,
  CHANNEL_NOTIFICATIONS,
  CHANNEL_REACTIONS,
  type ChannelEntry,
  type ChannelGroup,
  type ChannelInfo,
  type ChannelKind,
  type ChannelNotifications,
  type ChannelReactions,
  type ChannelsSummary,
  type ChannelUpdate,
} from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { Input } from '@/components/desktop-input'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Dropdown } from '../Menu'
import { t, useLanguage } from '../i18n'
import { copyText, invoke as openOnThisComputer } from '../ipc'
import { errorText } from '../lib/errors'
import { SettingsScopeContext, useSettingsEvents, useSettingsInvoke } from '../settings/SettingsScope'
import { useQrImage } from '../settings/usePairingOffer'
import { SETTINGS_CARD_LINE, SettingsCard, SettingsCardList, SettingsEmpty } from '../settings/cards'
import { ExtensionGrid, ExtensionIcon, ExtensionItem, SectionTitle } from './parts'
import { GroupProfile, PeopleSection } from './ChannelPeople'
import { ChannelTools } from './ChannelTools'
import { ToggleRow, type DraftProps } from '../settings/ToggleRow'

interface AppCopy {
  name: string
  /** One line under the app's name in the list to link from. */
  about: string
  link: string
  setup: string
  /** The page where the bot is made, and its button. */
  page?: { url: string; label: string }
  tokenCheck: string
  /** What a sender's ID is called in the app, and how one typed in is read. */
  userId: string
  idOf: (typed: string) => string | null
  send: string
  /** The card's button that opens the bot in the app. */
  openApp: string
}

const numericId = (typed: string) => (/^\d{1,20}$/.test(typed.trim()) ? typed.trim() : null)

/** What each app needs to link: where its bot is made, what to do there, and what its user IDs are called. */
const APPS: Record<ChannelKind, AppCopy> = {
  telegram: {
    name: 'Telegram',
    about: 'A bot you make with @BotFather',
    link: 'Link Telegram',
    setup:
      'In Telegram, message @BotFather, send /newbot and paste the token it gives you. To use it in groups, send /setprivacy and turn privacy off, so it can read the recent messages when it is called.',
    page: { url: 'https://t.me/BotFather', label: 'Open @BotFather' },
    tokenCheck:
      'The token goes straight to the host’s credential store, is checked with Telegram, and is never shown again.',
    userId: 'Telegram user ID',
    idOf: numericId,
    send: 'Send this code to {0} from your own Telegram account:',
    openApp: 'Open in Telegram',
  },
  discord: {
    name: 'Discord',
    about: 'A bot you add to your server',
    link: 'Link Discord',
    setup:
      'In the Discord Developer Portal, make an application, open Bot, turn on Message Content Intent, then reset the token and paste it here. Add the bot to a server you are in, so you can message it.',
    page: { url: 'https://discord.com/developers/applications', label: 'Open the Developer Portal' },
    tokenCheck:
      'The token goes straight to the host’s credential store, is checked with Discord, and is never shown again.',
    userId: 'Discord user ID',
    idOf: numericId,
    send: 'Send this code to {0} in a direct message from your own Discord account:',
    openApp: 'Add to a server',
  },
  slack: {
    name: 'Slack',
    about: 'An app in your Slack workspace',
    link: 'Link Slack',
    setup:
      'In Slack’s app settings, choose Create New App → From a manifest, pick your workspace and paste the manifest below. Install the app to the workspace and copy the Bot User OAuth Token from OAuth & Permissions. Then, under Basic Information, make an app-level token with connections:write.',
    page: { url: 'https://api.slack.com/apps?new_app=1', label: 'Open Slack apps' },
    tokenCheck:
      'The tokens go straight to the host’s credential store, are checked with Slack, and are never shown again.',
    userId: 'Slack member ID',
    idOf: (typed) => (/^[UW][A-Z0-9]{2,20}$/.test(typed.trim()) ? typed.trim() : null),
    send: 'Send this code to {0} in a direct message from your own Slack account:',
    openApp: 'Open in Slack',
  },
  whatsapp: {
    name: 'WhatsApp',
    about: 'A separate number, linked as a device',
    link: 'Link WhatsApp',
    setup:
      'Ramu links a separate WhatsApp number to this host as a device, the way WhatsApp Web links. Have that number’s phone at hand to scan a QR code.',
    tokenCheck: 'The device’s keys stay on this host and are deleted when you unlink it.',
    userId: 'Phone number with country code',
    idOf: (typed) => {
      const digits = typed.replace(/[\s()+.-]/g, '')
      return /^\d{6,20}$/.test(digits) ? digits : null
    },
    send: 'Send this code to {0} from your own WhatsApp:',
    openApp: 'Open in WhatsApp',
  },
}

/** Creates the Slack app Ramu needs in one step: the scopes to read and answer, its events, buttons and Socket Mode. */
const SLACK_MANIFEST = JSON.stringify(
  {
    display_information: { name: 'Ramu' },
    features: {
      app_home: { home_tab_enabled: false, messages_tab_enabled: true, messages_tab_read_only_enabled: false },
      bot_user: { display_name: 'Ramu', always_online: true },
    },
    oauth_config: {
      scopes: {
        bot: [
          'app_mentions:read',
          'channels:history',
          'channels:read',
          'chat:write',
          'files:write',
          'groups:history',
          'groups:read',
          'im:history',
          'im:read',
          'mpim:history',
          'mpim:read',
          'reactions:read',
          'reactions:write',
          'users:read',
        ],
      },
    },
    settings: {
      event_subscriptions: {
        bot_events: [
          'app_mention',
          'message.channels',
          'message.groups',
          'message.im',
          'message.mpim',
          'reaction_added',
        ],
      },
      interactivity: { is_enabled: true },
      org_deploy_enabled: false,
      socket_mode_enabled: true,
      token_rotation_enabled: false,
    },
  },
  null,
  2,
)

/**
 * Settings → Hosts and devices → Chat apps: Chat in Ramu, then the chat apps linked to this host's Ramu chat, each with who may talk there (the
 * owner, Can ask senders and groups), what it ignored, its reactions and its monthly limit.
 */
export function ChannelsSection({ draft }: { draft?: DraftProps } = {}) {
  useLanguage()
  const invoke = useSettingsInvoke()
  const on = useSettingsEvents()
  const hostKey = useContext(SettingsScopeContext)?.primaryId ?? ''
  const queries = useQueryClient()
  const key = ['channels', hostKey]
  const channels = useQuery({ queryKey: key, queryFn: () => invoke('channels.list') })
  const refetch = channels.refetch
  useEffect(() => on('channels:changed', () => void refetch()), [on, refetch])
  const [adding, setAdding] = useState<ChannelKind | null>(null)
  const summary = channels.data
  const put = (next: ChannelsSummary) => queries.setQueryData(key, next)
  return (
    <section className="@container flex flex-col" aria-label={t('Chat apps')}>
      {draft && (
        <ToggleRow
          {...draft}
          setting="inAppChat"
          title="Chat in Ramu"
          description="Chat with Ramu inside the app to get work done across your projects: it picks projects, starts threads and tells you how they went. Your chats are listed first under Chats. Turning it off archives them."
        />
      )}
      {draft && (
        <SettingsRow setting="chatHistoryDays">
          <SettingsLabel
            title={t('Keep chat history for')}
            help={t(
              'Older messages in your chats and chat app conversations are deleted, and tool details after 7 days. The newest 50 messages, anything waiting on you and what Ramu has not yet summarized or learned from always stay.',
            )}
          />
          <Dropdown
            label={t('Keep chat history for')}
            value={String(draft.draft.chatHistoryDays)}
            options={[
              { value: '30', label: t('30 days') },
              { value: '7', label: t('7 days') },
              { value: '90', label: t('90 days') },
              { value: '0', label: t('Forever') },
            ]}
            onChange={(value) => draft.onChange({ ...draft.draft, chatHistoryDays: Number(value) || 0 })}
          />
        </SettingsRow>
      )}
      <p className="m-0 pb-4 text-caption text-muted-foreground">
        {t(
          'Talk to Ramu on this host from a chat app; each conversation there gets its own thread. Ramu acts only for people on each channel’s list.',
        )}
      </p>
      {channels.error && (
        <p role="alert" className="m-0 mb-3 text-caption text-destructive">
          {errorText(channels.error)}
        </p>
      )}
      {!summary ? (
        !channels.error && <LoadingLine label={t('Loading chat apps…')} />
      ) : (
        <>
          {summary.channels.length > 0 && (
            <>
              <SectionTitle title={t('Linked chat apps')} count={summary.channels.length} />
              <SettingsCardList>
                {summary.channels.map((channel) => (
                  <ChannelCard
                    key={channel.id}
                    channel={channel}
                    channels={summary.channels}
                    canAdminister={summary.canAdminister}
                    onChange={(next) =>
                      put({ ...summary, channels: summary.channels.map((c) => (c.id === next.id ? next : c)) })
                    }
                    onRemoved={put}
                  />
                ))}
              </SettingsCardList>
              <PeopleSection
                channels={summary.channels}
                canAdminister={summary.canAdminister}
                idRule={(kind) => ({ label: t(APPS[kind].userId), idOf: APPS[kind].idOf })}
              />
            </>
          )}
          {adding ? (
            <>
              <SectionTitle title={t(APPS[adding].link)} />
              <LinkApp
                kind={adding}
                onDone={(added) => {
                  setAdding(null)
                  if (added) put({ ...summary, channels: [...summary.channels, added] })
                }}
              />
            </>
          ) : summary.canAdminister ? (
            <>
              <SectionTitle
                title={t('Link a chat app')}
                help={t('Each one is an app or number of your own, kept on this host.')}
              />
              <ExtensionGrid label={t('Link a chat app')}>
                {/* One WhatsApp number waits for its code at a time; its card above has the code to scan. */}
                {CHANNEL_KINDS.filter(
                  (kind) => kind !== 'whatsapp' || !summary.channels.some((c) => c.kind === kind && !c.account),
                ).map((kind) => (
                  <ExtensionItem
                    key={kind}
                    name={kind}
                    title={APPS[kind].name}
                    subtitle={t(APPS[kind].about)}
                    onOpen={() => setAdding(kind)}
                    action={
                      <Button size="sm" variant="secondary" onClick={() => setAdding(kind)}>
                        {t('Link')}
                      </Button>
                    }
                  />
                ))}
              </ExtensionGrid>
            </>
          ) : (
            !summary.channels.length && (
              <SettingsEmpty>{t('Link chat apps in Ramu on the machine running this host.')}</SettingsEmpty>
            )
          )}
        </>
      )}
    </section>
  )
}

function LinkApp({ kind, onDone }: { kind: ChannelKind; onDone: (added: ChannelInfo | null) => void }) {
  const app = APPS[kind]
  const invoke = useSettingsInvoke()
  const [token, setToken] = useState('')
  const [appToken, setAppToken] = useState('')
  const [separate, setSeparate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const tokenId = useId()
  const appTokenId = useId()
  const separateId = useId()
  const page = app.page
  const ready =
    kind === 'whatsapp' ? separate : token.trim().length >= 8 && (kind !== 'slack' || appToken.trim().length >= 8)
  return (
    <form
      className="mb-3 flex flex-col gap-3 rounded-(--radius-m) bg-fill p-3"
      aria-label={t(app.link)}
      onSubmit={(event) => {
        event.preventDefault()
        if (busy || !ready) return
        setBusy(true)
        setError(null)
        const adding =
          kind === 'whatsapp'
            ? invoke('channels.add', kind)
            : kind === 'slack'
              ? invoke('channels.add', kind, token.trim(), appToken.trim())
              : invoke('channels.add', kind, token.trim())
        adding.then(
          (added) => onDone(added),
          (reason) => {
            setError(errorText(reason))
            setBusy(false)
          },
        )
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <p className="m-0 min-w-0 flex-1 basis-64 text-caption text-muted-foreground">{t(app.setup)}</p>
        {page && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void openOnThisComputer('app.openExternal', page.url)}
          >
            {t(page.label)}
            <ExternalLink data-icon="inline-end" />
          </Button>
        )}
      </div>
      {kind === 'slack' && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="flex items-center justify-between gap-2 text-caption">
            {t('App manifest')}
            <Button type="button" variant="ghost" size="sm" onClick={() => void copyText(SLACK_MANIFEST)}>
              {t('Copy')}
            </Button>
          </span>
          <pre className="m-0 max-h-32 overflow-auto rounded-(--radius-s) bg-background p-2 font-mono text-caption select-all">
            {SLACK_MANIFEST}
          </pre>
        </div>
      )}
      {kind === 'whatsapp' ? (
        <div className="flex flex-col gap-2 text-caption">
          <p role="note" className="m-0 text-destructive">
            {t(
              'WhatsApp’s terms do not allow linking an automated device, and WhatsApp can ban the number. Use a separate number, never your own.',
            )}
          </p>
          <span className="flex items-center gap-2">
            <Checkbox
              id={separateId}
              checked={separate}
              disabled={busy}
              onCheckedChange={(checked) => setSeparate(checked === true)}
            />
            <label htmlFor={separateId}>{t('I will link a separate number, not my own')}</label>
          </span>
        </div>
      ) : (
        <>
          {kind === 'slack' && (
            <TokenField
              id={appTokenId}
              label={t('App-level token (xapp-…)')}
              value={appToken}
              disabled={busy}
              onChange={setAppToken}
              autoFocus
            />
          )}
          <TokenField
            id={tokenId}
            label={kind === 'slack' ? t('Bot token (xoxb-…)') : t('Bot token')}
            value={token}
            disabled={busy}
            onChange={setToken}
            autoFocus={kind !== 'slack'}
          />
        </>
      )}
      {error && (
        <p role="alert" className="m-0 text-caption text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="m-0 min-w-0 flex-1 basis-64 text-caption text-muted-foreground">{t(app.tokenCheck)}</p>
        <span className="flex items-center gap-2">
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => onDone(null)}>
            {t('Cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={busy || !ready}>
            {busy ? t('Checking…') : kind === 'whatsapp' ? t('Show the QR code') : t('Link')}
          </Button>
        </span>
      </div>
    </form>
  )
}

function TokenField({
  id,
  label,
  value,
  disabled,
  onChange,
  autoFocus,
}: {
  id: string
  label: string
  value: string
  disabled: boolean
  onChange: (value: string) => void
  autoFocus: boolean
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-caption">
        {label}
      </label>
      <Input
        id={id}
        className="w-full! flex-auto!"
        type="password"
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        placeholder={t('Paste the token')}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )
}

/** WhatsApp's device-link code, until the separate number scans it. */
function PairingQr({ code }: { code: string }) {
  const image = useQrImage(code, 400)
  return (
    <div className="flex flex-wrap items-center gap-3">
      {image ? (
        <img src={image} alt={t('WhatsApp link code')} width={200} height={200} className="rounded-(--radius-s)" />
      ) : (
        <div className="size-[200px] rounded-(--radius-s) bg-fill" aria-hidden />
      )}
      <p className="m-0 min-w-0 flex-1 basis-48">
        {t(
          'On the separate number’s phone, open WhatsApp → Settings → Linked devices → Link a device, and scan this code. It changes every little while until it is scanned.',
        )}
      </p>
    </div>
  )
}

function ChannelCard({
  channel,
  channels,
  canAdminister,
  onChange,
  onRemoved,
}: {
  channel: ChannelInfo
  /** Every linked app, so this one is named apart from another of the same kind. */
  channels: ChannelInfo[]
  canAdminister: boolean
  onChange: (next: ChannelInfo) => void
  onRemoved: (next: ChannelsSummary) => void
}) {
  const invoke = useSettingsInvoke()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [profile, setProfile] = useState<string | null>(null)
  const run = (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    work()
      .catch((reason: unknown) => setError(errorText(reason)))
      .finally(() => setBusy(false))
  }
  const change = (update: ChannelUpdate) =>
    run(async () => onChange(await invoke('channels.update', channel.id, update)))
  // Any of the owner's devices may mute, unlike the changes to who may talk.
  const mute = (muted: boolean) =>
    run(async () => onChange(await invoke('channels.notifications', channel.id, muted ? 'muted' : 'all')))
  const ignoredSenders = new Set(channel.ignored.map((entry) => entry.id)).size
  const ignoredCount = channel.ignored.reduce((sum, entry) => sum + entry.count, 0)
  const disabled = busy || !canAdminister
  const app = APPS[channel.kind]
  const waiting = channel.kind === 'whatsapp' && !channel.account
  const openApp = () => void openOnThisComputer('app.openExternal', channel.link)
  return (
    <SettingsCard
      title={
        <span className="flex min-w-0 items-center gap-2">
          <ExtensionIcon name={channel.kind} size={20} />
          <span className="truncate">{`${app.name} · ${channel.account || t('Number not linked yet')}`}</span>
        </span>
      }
      badges={
        channel.state === 'connected' ? (
          <Badge variant="secondary">{t('Connected')}</Badge>
        ) : channel.state === 'error' ? (
          <Badge variant="destructive">{t('Not connected')}</Badge>
        ) : (
          <Badge variant="outline">{t('Connecting…')}</Badge>
        )
      }
      meta={channel.owner ? t('Linked to {0}', { 0: channel.owner.name }) : t('Not linked to your account yet')}
      actions={
        canAdminister ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => run(async () => onRemoved(await invoke('channels.remove', channel.id)))}
          >
            {t('Unlink')}
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-2 pb-1 text-caption">
        {channel.error && (
          <p role="alert" className="m-0 text-destructive">
            {channel.error}
          </p>
        )}
        {channel.qr && canAdminister && <PairingQr code={channel.qr} />}
        {channel.linkCode && channel.account && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {t(app.send, { 0: channel.account })} <strong className="font-mono">{channel.linkCode}</strong>
            </span>
            {channel.link && (
              <Button variant="secondary" size="sm" onClick={openApp}>
                {t(app.openApp)}
                <ExternalLink data-icon="inline-end" />
              </Button>
            )}
          </div>
        )}
        {channel.owner && canAdminister && (
          <div className={SETTINGS_CARD_LINE}>
            <span>{t('Owner: {0}. Each of their conversations has its own thread.', { 0: channel.owner.name })}</span>
            <Button variant="ghost" size="sm" disabled={disabled} onClick={() => change({ owner: null })}>
              {t('Link another account')}
            </Button>
          </div>
        )}
        {/* A number still waiting for its code to be scanned has no one to allow yet: the code is the only step. */}
        {waiting ? null : (
          <>
            <span className="text-muted-foreground">
              {t('Can ask: {0}. Change who may ask in People below.', { 0: String(channel.canAsk.length) })}
            </span>
            <EntryList
              title={t('Groups')}
              help={t('Ramu answers there only when an allowed sender mentions it or replies to it.')}
              entries={channel.groups}
              disabled={disabled}
              onChange={(groups) => change({ groups })}
              below={(group: ChannelGroup) =>
                profile === group.id && (
                  <GroupProfile
                    group={group}
                    disabled={disabled}
                    onSave={(next) => {
                      setProfile(null)
                      change({
                        groups: channel.groups.map((entry) =>
                          entry.id === group.id ? { ...withoutProfile(entry), ...filled(next) } : entry,
                        ),
                      })
                    }}
                  />
                )
              }
              trailing={(group: ChannelGroup) => (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    aria-expanded={profile === group.id}
                    onClick={() => setProfile(profile === group.id ? null : group.id)}
                  >
                    {t('Profile')}
                  </Button>
                  {channel.notifications && (
                    <NotificationsChoice
                      label={t('Notifications in {0}', { 0: group.name })}
                      value={group.notifications ?? 'channel'}
                      disabled={disabled}
                      onChange={(value) =>
                        change({
                          groups: channel.groups.map((entry) => {
                            if (entry.id !== group.id) return entry
                            const { notifications: _notifications, ...rest } = entry
                            return value === 'channel' ? rest : { ...rest, notifications: value }
                          }),
                        })
                      }
                    />
                  )}
                  <ReactionsChoice
                    label={t('Reactions in {0}', { 0: group.name })}
                    value={group.reactions ?? 'channel'}
                    inherit
                    disabled={disabled}
                    onChange={(value) =>
                      change({
                        groups: channel.groups.map((entry) => {
                          if (entry.id !== group.id) return entry
                          const { reactions: _reactions, ...rest } = entry
                          return value === 'channel' ? rest : { ...rest, reactions: value }
                        }),
                      })
                    }
                  />
                </>
              )}
            />
            {channel.ignored.length > 0 && (
              <div className="flex flex-col gap-1">
                <span className="text-muted-foreground">
                  {t('Ignored this week: {0} from {1}', { 0: String(ignoredCount), 1: String(ignoredSenders) })}
                </span>
                {channel.ignored.map((entry) => (
                  <div key={`${entry.kind}:${entry.id}`} className={SETTINGS_CARD_LINE}>
                    <span className="min-w-0 truncate">
                      {entry.kind === 'group' ? t('Group {0}', { 0: entry.name }) : entry.name} · {entry.count}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={disabled}
                      onClick={() =>
                        change(
                          entry.kind === 'group'
                            ? { groups: [...channel.groups, { id: entry.id, name: entry.name }] }
                            : { canAsk: [...channel.canAsk, { id: entry.id, name: entry.name }] },
                        )
                      }
                    >
                      {t('Allow')}
                    </Button>
                  </div>
                ))}
              </div>
            )}
            <div className={SETTINGS_CARD_LINE}>
              <span>{t('Reactions')}</span>
              <ReactionsChoice
                label={t('Reactions')}
                value={channel.reactions}
                disabled={disabled}
                onChange={(value) => value !== 'channel' && change({ reactions: value })}
              />
            </div>
            {channel.notifications && (
              <div className="flex flex-col gap-1">
                <div className={SETTINGS_CARD_LINE}>
                  <span>{t('Mute notifications')}</span>
                  <Switch
                    aria-label={t('Mute notifications')}
                    checked={channel.notifications === 'muted'}
                    disabled={busy}
                    onCheckedChange={mute}
                  />
                </div>
                <span className="text-muted-foreground">
                  {t('Only a question waiting for you and a finished answer notify.')}{' '}
                  {t(CHANNEL_MUTE_NOTES[channel.kind])}
                </span>
              </div>
            )}
            <LimitLine channel={channel} disabled={disabled} onSave={(limitUsd) => change({ limitUsd })} />
            <ChannelTools channel={channel} channels={channels} canAdminister={canAdminister} />
          </>
        )}
        {error && (
          <p role="alert" className="m-0 text-destructive">
            {error}
          </p>
        )}
      </div>
    </SettingsCard>
  )
}

const REACTION_LABELS: Record<ChannelReactions, string> = {
  status: 'Status only',
  person: 'Like a person',
  off: 'Off',
}

/**
 * How Ramu reacts: **Status only** marks a message while its work runs, **Like a person** also answers an
 * acknowledgement with a reaction. A group can follow its channel's choice.
 */
function ReactionsChoice({
  label,
  value,
  inherit = false,
  disabled,
  onChange,
}: {
  label: string
  value: ChannelReactions | 'channel'
  inherit?: boolean
  disabled: boolean
  onChange: (value: ChannelReactions | 'channel') => void
}) {
  return (
    <Dropdown
      label={label}
      value={value}
      disabled={disabled}
      options={[
        ...(inherit ? [{ value: 'channel', label: t('As the channel') }] : []),
        ...CHANNEL_REACTIONS.map((option) => ({ value: option, label: t(REACTION_LABELS[option]) })),
      ]}
      onChange={(next) =>
        onChange(next === 'channel' ? 'channel' : (CHANNEL_REACTIONS.find((option) => option === next) ?? 'status'))
      }
    />
  )
}

/** A group's own notifications, or the channel's. */
function NotificationsChoice({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string
  value: ChannelNotifications | 'channel'
  disabled: boolean
  onChange: (value: ChannelNotifications | 'channel') => void
}) {
  return (
    <Dropdown
      label={label}
      value={value}
      disabled={disabled}
      options={[
        { value: 'channel', label: t('As the channel') },
        { value: 'muted', label: t('Muted') },
        { value: 'all', label: t('All notifications') },
      ]}
      onChange={(next) => onChange(CHANNEL_NOTIFICATIONS.find((option) => option === next) ?? 'channel')}
    />
  )
}

/** A group's profile without its parts, so emptied ones are left out rather than kept empty. */
function withoutProfile(group: ChannelGroup): ChannelGroup {
  const { about: _about, role: _role, tone: _tone, ...rest } = group
  return rest
}

function filled(profile: Pick<ChannelGroup, 'about' | 'role' | 'tone'>): Partial<ChannelGroup> {
  return Object.fromEntries(Object.entries(profile).filter(([, value]) => value))
}

/** Entries come from **Allow** on what was ignored; each has its controls beside it and, when open, more below. */
function EntryList<Entry extends ChannelEntry>({
  title,
  help,
  entries,
  disabled,
  onChange,
  trailing,
  below,
}: {
  title: string
  help: string
  entries: Entry[]
  disabled: boolean
  onChange: (entries: Entry[]) => void
  /** A control beside each entry, such as a group's own reactions. */
  trailing?: (entry: Entry) => ReactNode
  /** Shown under an entry, such as a group's profile while it is edited. */
  below?: (entry: Entry) => ReactNode
}) {
  return (
    <div className="flex flex-col gap-1">
      <span>
        <strong className="font-medium">{title}</strong>
        <span className="text-muted-foreground"> · {help}</span>
      </span>
      {entries.map((entry) => (
        <Fragment key={entry.id}>
          <div className={SETTINGS_CARD_LINE}>
            <span className="min-w-0 flex-1 truncate">{entry.name}</span>
            {trailing?.(entry)}
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={disabled}
              aria-label={t('Remove {0}', { 0: entry.name })}
              onClick={() => onChange(entries.filter((item) => item.id !== entry.id))}
            >
              <X />
            </Button>
          </div>
          {below?.(entry)}
        </Fragment>
      ))}
    </div>
  )
}

function LimitLine({
  channel,
  disabled,
  onSave,
}: {
  channel: ChannelInfo
  disabled: boolean
  onSave: (limitUsd: number) => void
}) {
  const [value, setValue] = useState(String(channel.limitUsd))
  useEffect(() => setValue(String(channel.limitUsd)), [channel.limitUsd])
  const parsed = Number(value)
  const valid = value.trim() !== '' && Number.isFinite(parsed) && parsed >= 0 && parsed <= 1000
  return (
    <form
      className={SETTINGS_CARD_LINE}
      onSubmit={(event) => {
        event.preventDefault()
        if (valid && parsed !== channel.limitUsd) onSave(parsed)
      }}
    >
      <span>
        {t('Monthly limit for Can ask')}
        <span className="text-muted-foreground">
          {' '}
          · {t('${0} used this month', { 0: channel.spentUsd.toFixed(2) })}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <Input
          aria-label={t('Monthly limit in US dollars')}
          inputMode="decimal"
          className="w-[90px]!"
          disabled={disabled}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button
          type="submit"
          variant="secondary"
          size="sm"
          disabled={disabled || !valid || parsed === channel.limitUsd}
        >
          {t('Save')}
        </Button>
      </span>
    </form>
  )
}
