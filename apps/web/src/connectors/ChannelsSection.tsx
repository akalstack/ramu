import { useContext, useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { administerRefusal } from '@ramu/shared/devicePermissions'
import { CHAT_APP_ACTION, chatAppLines, chatAppState } from '@ramu/shared/chatAppSetup'
import { chatAppName } from '@ramu/shared/chatAppTools'
import {
  CHANNEL_APP_NAMES,
  CHANNEL_KINDS,
  type ChannelInfo,
  type ChannelKind,
  type ChannelsSummary,
} from '@ramu/shared/types'
import { cn } from 'cn'
import { ArrowLeft } from '@/icons'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { SettingsGroupTitle, SettingsRow } from '@/components/settings-row'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { SettingsEmpty } from '../settings/cards'
import { SettingsScopeContext, useSettingsEvents, useSettingsInvoke } from '../settings/SettingsScope'
import { ToggleRow, type DraftProps } from '../settings/ToggleRow'
import { onOpenChannelPerson, PeopleSection } from './ChannelPeople'
import { ChannelSettings } from './ChannelSettings'
import { ChannelSetup } from './ChannelSetup'
import { ExtensionIcon } from './parts'

/** The app shown instead of the list: one being set up (its channel once Ramu is signed in to it) or a linked one. */
type Shown = { setUp: ChannelKind; id: string | null } | { open: string } | null

/**
 * Settings → Hosts and devices → Chat apps: Projects in Ramu, then every chat app with how it stands and the one thing
 * to do about it, then People. An app opens in the same place, set up step by step or with its settings.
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
  const [shown, setShown] = useState<Shown>(null)
  const [error, setError] = useState<string | null>(null)
  // A person's entry is on the list page, wherever it was asked for from.
  useEffect(() => onOpenChannelPerson(() => setShown(null)), [])
  const summary = channels.data
  const put = (next: ChannelsSummary) => queries.setQueryData(key, next)
  const putChannel = (next: ChannelInfo) =>
    summary &&
    put({
      ...summary,
      channels: summary.channels.some((entry) => entry.id === next.id)
        ? summary.channels.map((entry) => (entry.id === next.id ? next : entry))
        : [...summary.channels, next],
    })
  const find = (id: string | null) => summary?.channels.find((entry) => entry.id === id) ?? null
  const settingUp = shown && 'setUp' in shown ? shown : null
  const opened = shown && 'open' in shown ? find(shown.open) : null
  const act = (channel: ChannelInfo | null, kind: ChannelKind) => {
    const { action } = chatAppState(channel)
    setError(null)
    if (!channel) return setShown({ setUp: kind, id: null })
    if (action === 'finish') return setShown({ setUp: kind, id: channel.id })
    if (action === 'retry')
      return void invoke('channels.retry', channel.id).then(putChannel, (reason: unknown) =>
        setError(errorText(reason)),
      )
    setShown({ open: channel.id })
  }
  if (summary && (settingUp || opened)) {
    const kind = settingUp?.setUp ?? opened!.kind
    const channel = settingUp ? find(settingUp.id) : opened
    const state = channel && !settingUp ? chatAppState(channel) : null
    return (
      <section className="@container flex flex-col" aria-label={CHANNEL_APP_NAMES[kind]}>
        <div className="mb-3 flex items-center gap-2">
          <Button variant="ghost" size="sm" autoFocus={!settingUp} onClick={() => setShown(null)}>
            <ArrowLeft size={13} />
            {t('Chat apps')}
          </Button>
        </div>
        <div className="mb-4 flex min-w-0 items-center gap-3">
          <ExtensionIcon name={kind} size={32} />
          <span className="min-w-0">
            <strong className="block truncate font-medium">
              {channel ? chatAppName(channel, summary.channels) : CHANNEL_APP_NAMES[kind]}
            </strong>
            {state && <StateLine channel={channel} />}
          </span>
        </div>
        {settingUp ? (
          <ChannelSetup
            key={kind}
            kind={kind}
            channel={channel}
            onLinked={(added) => {
              putChannel(added)
              setShown({ setUp: kind, id: added.id })
            }}
            onFinish={() => setShown(channel && { open: channel.id })}
          />
        ) : null}
        {/* People and groups allowed before the owner's account was unlinked still show and can be removed. */}
        {channel && (!settingUp || (!channel.owner && channel.canAsk.length + channel.groups.length > 0)) && (
          <ChannelSettings
            key={channel.id}
            channel={channel}
            channels={summary.channels}
            canAdminister={summary.canAdminister}
            draft={draft}
            onChange={(next) => {
              putChannel(next)
              if (!next.owner && next.linkCode) setShown({ setUp: next.kind, id: next.id })
            }}
            onRemoved={(next) => {
              put(next)
              setShown(null)
            }}
            onLinkAnother={() => setShown({ setUp: channel.kind, id: null })}
          />
        )}
        {settingUp && channel && !channel.owner && channel.canAsk.length + channel.groups.length === 0 && (
          <StopSettingUp
            onStop={() =>
              invoke('channels.remove', channel.id).then((next) => {
                put(next)
                setShown(null)
              })
            }
          />
        )}
      </section>
    )
  }
  return (
    <section className="@container flex flex-col" aria-label={t('Chat apps')}>
      {draft && (
        <ToggleRow
          {...draft}
          setting="inAppChat"
          title="Projects in Ramu"
          description="Talk to Ramu inside the app to get work done across your repositories: it picks repositories, starts threads and tells you how they went. Your projects are listed first under Projects. Turning it off archives them."
        />
      )}
      {(channels.error || error) && (
        <p role="alert" className="m-0 mb-3 text-caption text-destructive">
          {error ?? errorText(channels.error)}
        </p>
      )}
      {!summary ? (
        !channels.error && <LoadingLine label={t('Loading chat apps…')} />
      ) : (
        <>
          <SettingsGroupTitle>{t('Linked chat apps')}</SettingsGroupTitle>
          {CHANNEL_KINDS.flatMap((kind) => {
            const linked = summary.channels.filter((channel) => channel.kind === kind)
            return (linked.length ? linked : [null]).map((channel) => (
              <AppRow
                key={channel?.id ?? kind}
                kind={kind}
                channel={channel}
                name={channel ? chatAppName(channel, summary.channels) : CHANNEL_APP_NAMES[kind]}
                canAdminister={summary.canAdminister}
                onAct={() => act(channel, kind)}
                onOpen={channel?.account && channel.owner ? () => setShown({ open: channel.id }) : undefined}
              />
            ))
          })}
          {!summary.canAdminister && <SettingsEmpty>{t(administerRefusal(summary.administerBlock))}</SettingsEmpty>}
          {summary.channels.length > 0 && (
            <PeopleSection channels={summary.channels} canAdminister={summary.canAdminister} />
          )}
        </>
      )}
    </section>
  )
}

/** How an app stands, with its own words for what went wrong under it. */
function StateLine({ channel }: { channel: ChannelInfo | null }) {
  const state = chatAppState(channel)
  return (
    <>
      <span
        className={cn('block text-caption', state.tone === 'bad' ? 'text-destructive' : 'text-muted-foreground')}
        role={state.tone === 'bad' ? 'alert' : undefined}
      >
        {t(state.text, state.values)}
        {state.detail && `. ${t(state.detail)}`}
      </span>
    </>
  )
}

/** One chat app: how it stands, who can write to it, and the one thing to do about it. */
function AppRow({
  kind,
  channel,
  name,
  canAdminister,
  onAct,
  onOpen,
}: {
  kind: ChannelKind
  channel: ChannelInfo | null
  name: string
  canAdminister: boolean
  onAct: () => void
  /** Its settings, beside an action that is something else. */
  onOpen?: () => void
}) {
  const { action } = chatAppState(channel)
  // The line after how it stands, or the only one of an app nobody linked.
  const about = chatAppLines(channel, kind, canAdminister)[channel ? 1 : 0]
  // Setting one up, or signing it in again, changes who the host talks to, so only the host itself does that.
  const allowed = canAdminister || action === 'open' || action === 'retry'
  return (
    <SettingsRow>
      <span className="flex min-w-0 items-center gap-3">
        <ExtensionIcon name={kind} size={28} />
        <span className="min-w-0">
          <strong>{name}</strong>
          {channel && <StateLine channel={channel} />}
          {about && <span className="block text-caption text-muted-foreground">{t(about.text, about.values)}</span>}
        </span>
      </span>
      <span className="flex flex-none items-center gap-1.5">
        {onOpen && action !== 'open' && action !== 'sign-in' && (
          <Button variant="ghost" size="sm" aria-label={t('Open {0}', { 0: name })} onClick={onOpen}>
            {t('Open')}
          </Button>
        )}
        {allowed && (
          <Button
            variant={action === 'open' ? 'ghost' : 'secondary'}
            size="sm"
            aria-label={`${t(CHAT_APP_ACTION[action])}: ${name}`}
            onClick={onAct}
          >
            {t(CHAT_APP_ACTION[action])}
          </Button>
        )}
      </span>
    </SettingsRow>
  )
}

/** Leaves a set-up nobody finished: Ramu signs out of the app and forgets its token. */
function StopSettingUp({ onStop }: { onStop: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="ghost"
        size="sm"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          onStop().catch((reason: unknown) => {
            setError(errorText(reason))
            setBusy(false)
          })
        }}
      >
        {t('Stop setting up and unlink')}
      </Button>
      {error && (
        <span role="alert" className="text-caption text-destructive">
          {error}
        </span>
      )}
    </div>
  )
}
