import { Fragment, useContext, useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  CAN_ASK_RIGHTS,
  CHAT_APPS,
  GROUP_RIGHTS,
  IGNORED_RIGHTS,
  OWNER_RIGHTS,
  REACTION_LABELS,
  REACTIONS_HELP,
  unlinkQuestion,
  whoCanWrite,
} from '@ramu/shared/chatAppSetup'
import { chatAppName } from '@ramu/shared/chatAppTools'
import {
  CHANNEL_APP_NAMES,
  CHANNEL_MUTE_NOTES,
  CHANNEL_NOTIFICATIONS,
  CHANNEL_REACTIONS,
  type ChannelGroup,
  type ChannelInfo,
  type ChannelNotifications,
  type ChannelReactions,
  type ChannelsSummary,
  type ChannelUpdate,
} from '@ramu/shared/types'
import { ConfirmFooter } from '@/components/confirm-footer'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/dialog'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Switch } from '@/components/ui/switch'
import { Dropdown } from '../Menu'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { SettingsScopeContext, useSettingsInvoke } from '../settings/SettingsScope'
import type { DraftProps } from '../settings/ToggleRow'
import { AddPerson, GroupProfile, GroupRepositories, openChannelPerson, peopleKey } from './ChannelPeople'
import { SignInAgain, TestMessage } from './ChannelSetup'
import { ChannelTools } from './ChannelTools'

/**
 * One linked chat app's settings, by what a person asks about it: who can write to it and with what rights, where
 * messages go, what it may do and how it replies. Its connection and the rare ones come last.
 */
export function ChannelSettings({
  channel,
  channels,
  canAdminister,
  draft,
  onChange,
  onRemoved,
  onLinkAnother,
}: {
  channel: ChannelInfo
  /** Every linked app, so this one is named apart from another of the same kind. */
  channels: ChannelInfo[]
  canAdminister: boolean
  draft?: DraftProps
  onChange: (next: ChannelInfo) => void
  onRemoved: (next: ChannelsSummary) => void
  onLinkAnother: () => void
}) {
  const invoke = useSettingsInvoke()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState<'unlink' | 'owner' | null>(null)
  const [newToken, setNewToken] = useState(false)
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
  const disabled = busy || !canAdminister
  const app = CHANNEL_APP_NAMES[channel.kind]
  const signInAgain = canAdminister && (channel.needsToken || !!channel.qr)
  const unlink = unlinkQuestion(channel)
  return (
    <>
      {error && (
        <p role="alert" className="m-0 mb-3 text-caption text-destructive">
          {error}
        </p>
      )}
      {(signInAgain || (newToken && canAdminister)) && (
        <SignInAgain
          channel={channel}
          onChange={(next) => {
            setNewToken(false)
            onChange(next)
          }}
          onCancel={signInAgain ? undefined : () => setNewToken(false)}
        />
      )}
      <WhoCanWrite channel={channel} disabled={disabled} canAdminister={canAdminister} onUpdate={change}>
        {channel.owner && canAdminister && (
          <Button variant="ghost" size="sm" disabled={disabled} onClick={() => setAsking('owner')}>
            {t('Change account')}
          </Button>
        )}
      </WhoCanWrite>
      <SettingsGroupTitle>{t('Where messages go')}</SettingsGroupTitle>
      {draft && channel.owner && <ReachMeHere channel={channel} {...draft} />}
      {channel.notifications && (
        <SettingsRow>
          <SettingsLabel
            title={t('Mute notifications')}
            help={`${t('Only a question waiting for you and a finished answer notify.')} ${t(CHANNEL_MUTE_NOTES[channel.kind])}`}
          />
          <Switch
            aria-label={t('Mute notifications')}
            checked={channel.notifications === 'muted'}
            disabled={busy}
            onCheckedChange={mute}
          />
        </SettingsRow>
      )}
      <SettingsGroupTitle>{t('What it may do')}</SettingsGroupTitle>
      <div className="mb-4 rounded-(--radius-m) bg-fill px-4 py-3 text-caption">
        <ChannelTools channel={channel} channels={channels} canAdminister={canAdminister} />
      </div>
      <SettingsGroupTitle>{t('How it replies')}</SettingsGroupTitle>
      <SettingsRow>
        <SettingsLabel title={t('Reactions')} help={t(REACTIONS_HELP)} />
        <ReactionsChoice
          label={t('Reactions')}
          value={channel.reactions}
          disabled={disabled}
          onChange={(value) => value !== 'channel' && change({ reactions: value })}
        />
      </SettingsRow>
      <SettingsGroupTitle>{t('Connection')}</SettingsGroupTitle>
      {channel.owner && (
        <SettingsRow>
          <SettingsLabel title={t('Test')} help={t('Ramu writes to your direct messages.')} />
          <TestMessage channel={channel} />
        </SettingsRow>
      )}
      {canAdminister && (
        <SettingsRow>
          <SettingsLabel title={t('Unlink')} help={t('Your conversations stay in Ramu.')} />
          <Button variant="destructive" size="sm" disabled={busy} onClick={() => setAsking('unlink')}>
            {t('Unlink…')}
          </Button>
        </SettingsRow>
      )}
      {canAdminister && (
        <details className="mb-4">
          <summary className="mb-2.5 cursor-default text-caption font-medium text-muted-foreground">
            {t('Advanced')}
          </summary>
          <SpendingLimit channel={channel} disabled={disabled} onSave={(limitUsd) => change({ limitUsd })} />
          {channel.kind !== 'whatsapp' && !signInAgain && (
            <SettingsRow>
              <SettingsLabel title={t('New token')} help={t('People, groups and the limit stay as they are.')} />
              <Button variant="secondary" size="sm" disabled={busy || newToken} onClick={() => setNewToken(true)}>
                {t('Replace…')}
              </Button>
            </SettingsRow>
          )}
          <SettingsRow>
            <SettingsLabel
              title={t('Another {0} account', { 0: app })}
              help={t('With its own people, groups and conversations.')}
            />
            <Button variant="secondary" size="sm" onClick={onLinkAnother}>
              {t('Set up')}
            </Button>
          </SettingsRow>
        </details>
      )}
      <Ask
        open={asking === 'unlink'}
        title={t(unlink.title, unlink.values)}
        body={t(unlink.body, unlink.values)}
        label={t('Unlink')}
        onClose={() => setAsking(null)}
        onConfirm={() => run(async () => onRemoved(await invoke('channels.remove', channel.id)))}
      />
      <Ask
        open={asking === 'owner'}
        title={t('Change the account Ramu takes as you?')}
        body={t(
          '{0} can no longer write to {1} as you. Ramu then shows a code to send from your other account, and answers you there once you did.',
          { 0: channel.owner?.name ?? '', 1: chatAppName(channel, channels) },
        )}
        label={t('Change account')}
        onClose={() => setAsking(null)}
        onConfirm={() => change({ owner: null })}
      />
    </>
  )
}

function Ask({
  open,
  title,
  body,
  label,
  onClose,
  onConfirm,
}: {
  open: boolean
  title: string
  body: string
  label: string
  onClose: () => void
  onConfirm: () => void
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        <ConfirmFooter
          label={label}
          destructive
          onConfirm={() => {
            onClose()
            onConfirm()
          }}
        />
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Strangers can write to a number many times a day, so only the first few show at once. */
const IGNORED_SHOWN = 4

/** Everyone who reaches the agent here and with what rights: you, the people you allowed, groups, and who was ignored. */
function WhoCanWrite({
  channel,
  disabled,
  canAdminister,
  onUpdate,
  children,
}: {
  channel: ChannelInfo
  disabled: boolean
  canAdminister: boolean
  onUpdate: (update: ChannelUpdate) => void
  /** What can be done with the owner's row. */
  children?: ReactNode
}) {
  const invoke = useSettingsInvoke()
  const host = useContext(SettingsScopeContext)?.primaryId ?? ''
  const people = useQuery({ queryKey: peopleKey(host), queryFn: () => invoke('channels.people') })
  const [editing, setEditing] = useState<string | null>(null)
  const [allIgnored, setAllIgnored] = useState(false)
  const ignored = allIgnored ? channel.ignored : channel.ignored.slice(0, IGNORED_SHOWN)
  const who = whoCanWrite(channel)
  const personOf = (id: string) =>
    people.data?.people?.find((person) =>
      person.accounts.some((account) => account.channelId === channel.id && account.id === id),
    )
  return (
    <>
      <SettingsGroupTitle>{t('Who can write to it')}</SettingsGroupTitle>
      <p className="m-0 mb-2.5">{t(who.text, who.values)}</p>
      {channel.owner && (
        <SettingsRow>
          <SettingsLabel title={t('You ({0})', { 0: channel.owner.name })} help={t(OWNER_RIGHTS)} />
          {children}
        </SettingsRow>
      )}
      {channel.canAsk.map((entry) => {
        const person = personOf(entry.id)
        return (
          <SettingsRow key={entry.id}>
            <SettingsLabel
              title={person?.called ?? entry.name}
              help={t(person?.servers ? 'Can ask and use tools' : CAN_ASK_RIGHTS)}
            />
            <span className="flex flex-none items-center gap-1.5">
              {person && (
                <Button variant="ghost" size="sm" onClick={() => openChannelPerson(person.id, host || undefined)}>
                  {t('Edit')}
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                disabled={disabled}
                aria-label={t('Remove {0}', { 0: person?.called ?? entry.name })}
                onClick={() => onUpdate({ canAsk: channel.canAsk.filter((other) => other.id !== entry.id) })}
              >
                {t('Remove')}
              </Button>
            </span>
          </SettingsRow>
        )
      })}
      {channel.groups.map((group) => (
        <Fragment key={group.id}>
          <SettingsRow>
            <SettingsLabel title={t('Group {0}', { 0: group.name })} help={t(GROUP_RIGHTS)} />
            <span className="flex flex-none items-center gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                disabled={disabled}
                aria-expanded={editing === group.id}
                onClick={() => setEditing(editing === group.id ? null : group.id)}
              >
                {editing === group.id ? t('Close') : t('Edit')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={disabled}
                aria-label={t('Remove {0}', { 0: group.name })}
                onClick={() => onUpdate({ groups: channel.groups.filter((other) => other.id !== group.id) })}
              >
                {t('Remove')}
              </Button>
            </span>
          </SettingsRow>
          {editing === group.id && (
            <GroupEditor
              channel={channel}
              group={group}
              disabled={disabled}
              onSave={(next) =>
                onUpdate({ groups: channel.groups.map((entry) => (entry.id === group.id ? next : entry)) })
              }
            />
          )}
        </Fragment>
      ))}
      {ignored.map((entry) => (
        <SettingsRow key={`${entry.kind}:${entry.id}`}>
          <SettingsLabel
            title={
              entry.kind === 'group'
                ? t('Group {0} (not allowed)', { 0: entry.name })
                : t('{0} (not allowed)', { 0: entry.name })
            }
            help={t(IGNORED_RIGHTS, { 0: String(entry.count) })}
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={disabled}
            title={t(entry.kind === 'group' ? GROUP_RIGHTS : CAN_ASK_RIGHTS)}
            aria-label={t('Allow {0}', { 0: entry.name })}
            onClick={() =>
              onUpdate(
                entry.kind === 'group'
                  ? { groups: [...channel.groups, { id: entry.id, name: entry.name }] }
                  : { canAsk: [...channel.canAsk, { id: entry.id, name: entry.name }] },
              )
            }
          >
            {t('Allow')}
          </Button>
        </SettingsRow>
      ))}
      {ignored.length < channel.ignored.length && (
        <Button variant="ghost" size="sm" className="mb-3 self-start" onClick={() => setAllIgnored(true)}>
          {t('Show all {0} not allowed', { 0: String(channel.ignored.length) })}
        </Button>
      )}
      {canAdminister && (
        <div className="mb-4 flex flex-col gap-2">
          <AddPerson channels={[channel]} />
          <p className="m-0 text-caption text-muted-foreground">
            {t('To allow a group, add {0} to it and mention it there. The group then shows here with Allow.', {
              0: channel.account,
            })}{' '}
            {CHAT_APPS[channel.kind].groups && t(CHAT_APPS[channel.kind].groups!)}
          </p>
        </div>
      )}
    </>
  )
}

/** What a group is to Ramu, and where it differs from the app's own notifications and reactions. */
function GroupEditor({
  channel,
  group,
  disabled,
  onSave,
}: {
  channel: ChannelInfo
  group: ChannelGroup
  disabled: boolean
  onSave: (group: ChannelGroup) => void
}) {
  return (
    <SettingsRow className="settings-stack text-caption">
      <GroupProfile
        group={group}
        disabled={disabled}
        onSave={(next) => onSave({ ...withoutProfile(group), ...filled(next) })}
      />
      {channel.notifications && (
        <div className="flex items-center justify-between gap-3">
          <span>{t('Notifications')}</span>
          <NotificationsChoice
            label={t('Notifications in {0}', { 0: group.name })}
            value={group.notifications ?? 'channel'}
            disabled={disabled}
            onChange={(value) => {
              const { notifications: _notifications, ...rest } = group
              onSave(value === 'channel' ? rest : { ...rest, notifications: value })
            }}
          />
        </div>
      )}
      <div className="flex items-center justify-between gap-3">
        <span>{t('Reactions')}</span>
        <ReactionsChoice
          label={t('Reactions in {0}', { 0: group.name })}
          value={group.reactions ?? 'channel'}
          inherit
          disabled={disabled}
          onChange={(value) => {
            const { reactions: _reactions, ...rest } = group
            onSave(value === 'channel' ? rest : { ...rest, reactions: value })
          }}
        />
      </div>
      <GroupRepositories channelId={channel.id} group={group} disabled={disabled} />
    </SettingsRow>
  )
}

/** Whether Ramu's notices come to these direct messages while you are away: Reach me on in Notifications, seen from here. */
function ReachMeHere({ channel, draft, onChange, busy }: DraftProps & { channel: ChannelInfo }) {
  const here = `channel:${channel.id}` as const
  const title = t('Reach me here when I am away')
  return (
    <SettingsRow>
      <SettingsLabel
        title={title}
        help={t('Notices about your threads come to your direct messages here instead of your phone.')}
      />
      <Switch
        aria-label={title}
        checked={draft.notifications.reachMeOn === here}
        disabled={busy}
        onCheckedChange={(on) =>
          onChange({ ...draft, notifications: { ...draft.notifications, reachMeOn: on ? here : 'phone' } })
        }
      />
    </SettingsRow>
  )
}

function ReactionsChoice({
  label,
  value,
  inherit = false,
  disabled,
  onChange,
}: {
  label: string
  value: ChannelReactions | 'channel'
  /** A group can follow its channel's choice. */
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

/** The most the people you allowed may use in a month. */
function SpendingLimit({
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
    <SettingsRow>
      <SettingsLabel
        title={t('Monthly limit for people you allowed')}
        help={t('${0} used this month. Your own messages do not count.', { 0: channel.spentUsd.toFixed(2) })}
      />
      <form
        className="flex flex-none items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (valid && parsed !== channel.limitUsd) onSave(parsed)
        }}
      >
        <span aria-hidden>$</span>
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
      </form>
    </SettingsRow>
  )
}
