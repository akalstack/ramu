import { useContext, useEffect, useId, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, X } from '@/icons'
import {
  CHANNEL_KINDS,
  type ChannelEntry,
  type ChannelInfo,
  type ChannelKind,
  type ChannelsSummary,
  type ChannelUpdate,
} from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { Badge } from '@/components/ui/badge'
import { Dropdown } from '../Menu'
import { t, useLanguage } from '../i18n'
import { invoke as openOnThisComputer } from '../ipc'
import { errorText } from '../lib/errors'
import { SettingsScopeContext, useSettingsEvents, useSettingsInvoke } from '../settings/SettingsScope'
import {
  SETTINGS_CARD_LINE,
  SettingsCard,
  SettingsCardList,
  SettingsEmpty,
  SettingsSectionHead,
} from '../settings/cards'

/** What each app needs to link: where its bot is made, what to do there, and what its user IDs are called. */
const APPS: Record<
  ChannelKind,
  { name: string; link: string; setup: string; open: string; tokenCheck: string; userId: string; send: string }
> = {
  telegram: {
    name: 'Telegram',
    link: 'Link Telegram',
    setup:
      'In Telegram, message @BotFather, send /newbot and paste the token it gives you. To use it in groups, send /setprivacy and turn privacy off, so it can read the recent messages when it is called.',
    open: 'Open @BotFather',
    tokenCheck:
      'The token goes straight to the host’s credential store, is checked with Telegram, and is never shown again.',
    userId: 'Telegram user ID',
    send: 'Send this code to {0} from your own Telegram account:',
  },
  discord: {
    name: 'Discord',
    link: 'Link Discord',
    setup:
      'In the Discord Developer Portal, make an application, open Bot, turn on Message Content Intent, then reset the token and paste it here. Add the bot to a server you are in, so you can message it.',
    open: 'Open the Developer Portal',
    tokenCheck:
      'The token goes straight to the host’s credential store, is checked with Discord, and is never shown again.',
    userId: 'Discord user ID',
    send: 'Send this code to {0} in a direct message from your own Discord account:',
  },
}
const SETUP_PAGES: Record<ChannelKind, string> = {
  telegram: 'https://t.me/BotFather',
  discord: 'https://discord.com/developers/applications',
}

/**
 * Settings → Connectors → Channels: chat apps linked to this host's Ramu chat, each with who may talk there (the
 * owner, Can ask senders and groups), what it ignored, its reactions and its monthly limit.
 */
export function ChannelsSection() {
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
    <section className="flex flex-col" aria-label={t('Channels')}>
      <SettingsSectionHead
        title={t('Channels')}
        help={t('Talk to Ramu’s chat on this host from a chat app. Ramu acts only for people on each channel’s list.')}
        action={
          summary?.canAdminister && !adding ? (
            <span className="flex flex-none items-center gap-2">
              {CHANNEL_KINDS.map((kind) => (
                <Button key={kind} variant="secondary" size="sm" onClick={() => setAdding(kind)}>
                  {t(APPS[kind].link)}
                </Button>
              ))}
            </span>
          ) : undefined
        }
      />
      {channels.error && (
        <p role="alert" className="m-0 mb-3 text-caption text-destructive">
          {errorText(channels.error)}
        </p>
      )}
      {adding && (
        <LinkApp
          kind={adding}
          onDone={(added) => {
            setAdding(null)
            if (added && summary) put({ ...summary, channels: [...summary.channels, added] })
          }}
        />
      )}
      <SettingsCardList>
        {summary?.channels.map((channel) => (
          <ChannelCard
            key={channel.id}
            channel={channel}
            canAdminister={summary.canAdminister}
            onChange={(next) =>
              put({ ...summary, channels: summary.channels.map((c) => (c.id === next.id ? next : c)) })
            }
            onRemoved={put}
          />
        ))}
        {summary && !summary.channels.length && !adding && (
          <SettingsEmpty>
            {summary.canAdminister
              ? t('No chat apps linked. Link a Telegram or Discord bot to reach Ramu from there.')
              : t('Link chat apps in Ramu on the machine running this host.')}
          </SettingsEmpty>
        )}
      </SettingsCardList>
    </section>
  )
}

function LinkApp({ kind, onDone }: { kind: ChannelKind; onDone: (added: ChannelInfo | null) => void }) {
  const app = APPS[kind]
  const invoke = useSettingsInvoke()
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const tokenId = useId()
  return (
    <form
      className="mb-3 flex flex-col gap-3 rounded-(--radius-m) bg-fill p-3"
      aria-label={t(app.link)}
      onSubmit={(event) => {
        event.preventDefault()
        if (busy || token.trim().length < 8) return
        setBusy(true)
        setError(null)
        invoke('channels.add', kind, token.trim()).then(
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
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void openOnThisComputer('app.openExternal', SETUP_PAGES[kind])}
        >
          {t(app.open)}
          <ExternalLink data-icon="inline-end" />
        </Button>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <label htmlFor={tokenId} className="text-caption">
          {t('Bot token')}
        </label>
        <Input
          id={tokenId}
          className="w-full! flex-auto!"
          type="password"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          placeholder={t('Paste the token')}
          disabled={busy}
          value={token}
          onChange={(event) => setToken(event.target.value)}
        />
      </div>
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
          <Button type="submit" size="sm" disabled={busy || token.trim().length < 8}>
            {busy ? t('Checking…') : t('Link')}
          </Button>
        </span>
      </div>
    </form>
  )
}

function ChannelCard({
  channel,
  canAdminister,
  onChange,
  onRemoved,
}: {
  channel: ChannelInfo
  canAdminister: boolean
  onChange: (next: ChannelInfo) => void
  onRemoved: (next: ChannelsSummary) => void
}) {
  const invoke = useSettingsInvoke()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    work()
      .catch((reason: unknown) => setError(errorText(reason)))
      .finally(() => setBusy(false))
  }
  const change = (update: ChannelUpdate) =>
    run(async () => onChange(await invoke('channels.update', channel.id, update)))
  const ignoredSenders = new Set(channel.ignored.map((entry) => entry.id)).size
  const ignoredCount = channel.ignored.reduce((sum, entry) => sum + entry.count, 0)
  const disabled = busy || !canAdminister
  const app = APPS[channel.kind]
  const openApp = () => void openOnThisComputer('app.openExternal', channel.link)
  return (
    <SettingsCard
      title={`${app.name} · ${channel.account}`}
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
        {channel.linkCode && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {t(app.send, { 0: channel.account })} <strong className="font-mono">{channel.linkCode}</strong>
            </span>
            <Button variant="secondary" size="sm" onClick={openApp}>
              {channel.kind === 'discord' ? t('Add to a server') : t('Open in Telegram')}
              <ExternalLink data-icon="inline-end" />
            </Button>
          </div>
        )}
        {channel.owner && canAdminister && (
          <div className={SETTINGS_CARD_LINE}>
            <span>{t('Owner: {0}. Their messages go to Ramu’s chat.', { 0: channel.owner.name })}</span>
            <Button variant="ghost" size="sm" disabled={disabled} onClick={() => change({ owner: null })}>
              {t('Link another account')}
            </Button>
          </div>
        )}
        <EntryList
          title={t('Can ask')}
          help={t('Their questions are answered; their requests run read-only, and changes wait for you.')}
          entries={channel.canAsk}
          disabled={disabled}
          onChange={(canAsk) => change({ canAsk })}
          addLabel={t(app.userId)}
        />
        <EntryList
          title={t('Groups')}
          help={t('Ramu answers there only when an allowed sender mentions it or replies to it.')}
          entries={channel.groups}
          disabled={disabled}
          onChange={(groups) => change({ groups })}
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
          <Dropdown
            label={t('Reactions')}
            value={channel.reactions}
            disabled={disabled}
            options={[
              { value: 'status', label: t('Status only') },
              { value: 'off', label: t('Off') },
            ]}
            onChange={(value) => change({ reactions: value === 'off' ? 'off' : 'status' })}
          />
        </div>
        <LimitLine channel={channel} disabled={disabled} onSave={(limitUsd) => change({ limitUsd })} />
        {error && (
          <p role="alert" className="m-0 text-destructive">
            {error}
          </p>
        )}
      </div>
    </SettingsCard>
  )
}

function EntryList({
  title,
  help,
  entries,
  disabled,
  onChange,
  addLabel,
}: {
  title: string
  help: string
  entries: ChannelEntry[]
  disabled: boolean
  onChange: (entries: ChannelEntry[]) => void
  /** Offers adding one by its ID; without it, entries come from **Allow** on what was ignored. */
  addLabel?: string
}) {
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const idField = useId()
  return (
    <div className="flex flex-col gap-1">
      <span>
        <strong className="font-medium">{title}</strong>
        <span className="text-muted-foreground"> · {help}</span>
      </span>
      {entries.map((entry) => (
        <div key={entry.id} className={SETTINGS_CARD_LINE}>
          <span className="min-w-0 truncate">{entry.name}</span>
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
      ))}
      {addLabel && !disabled && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (!/^\d{1,20}$/.test(id.trim())) return
            onChange([...entries, { id: id.trim(), name: name.trim() || id.trim() }])
            setId('')
            setName('')
          }}
        >
          <label htmlFor={idField} className="sr-only">
            {addLabel}
          </label>
          <Input
            id={idField}
            inputMode="numeric"
            placeholder={addLabel}
            value={id}
            onChange={(event) => setId(event.target.value)}
          />
          <Input
            aria-label={t('Name')}
            placeholder={t('Name')}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Button type="submit" variant="secondary" size="sm" disabled={!/^\d{1,20}$/.test(id.trim())}>
            {t('Add')}
          </Button>
        </form>
      )}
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
