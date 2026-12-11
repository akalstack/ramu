import { ContentSkeleton } from '@/components/content-skeleton'
import { useContext, useEffect, useId, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CHANNEL_APP_NAMES,
  type ChannelAccess,
  type ChannelGroup,
  type ChannelInfo,
  type ChannelKind,
  type ChannelPeople,
  type ChannelPerson,
  type ChannelPersonUpdate,
} from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Input, Textarea } from '@/components/desktop-input'
import { Badge } from '@/components/ui/badge'
import { Dropdown } from '../Menu'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { SettingsScopeContext, useSettingsEvents, useSettingsInvoke } from '../settings/SettingsScope'
import { SETTINGS_CARD_LINE, SettingsCard, SettingsCardList, SettingsEmpty } from '../settings/cards'
import { Quiet, SectionTitle } from './parts'
import { scrollMotion } from '../workspace/panelMotion'

/** The entry to open once Chat apps shows, asked for from a message card or Needs you before Settings opened. */
let requested: string | null = null
const OPEN_PERSON = 'ramu:channel-person'

/** The entry asked for before People showed, once: outside any component, so the React Compiler leaves the read as written. */
function takeRequested(): string | null {
  try {
    return requested
  } finally {
    requested = null
  }
}

/** Opens Settings → Hosts and devices → Chats at one person's entry in People. */
export function openChannelPerson(personId: string, host?: string) {
  requested = personId
  window.dispatchEvent(
    new CustomEvent('ramu:settings', { detail: { section: 'chat-apps', ...(host ? { host } : {}) } }),
  )
  window.dispatchEvent(new CustomEvent(OPEN_PERSON, { detail: personId }))
}

const ACCESS_LABELS: Record<ChannelAccess, string> = {
  owner: 'Owner',
  'can-ask': 'Can ask',
  none: 'No access',
}

/** How a sender's id is read in each app, which Chat apps owns with the rest of each app's copy. */
export type AccountIdRule = (kind: ChannelKind) => { label: string; idOf: (typed: string) => string | null }

const peopleKey = (host: string) => ['channel-people', host]

/**
 * People: one entry per person across the host's chat apps, used in direct messages and groups alike. Each says what
 * Ramu calls them, the owner's private note, how to talk to them, what they said about themselves, their linked
 * accounts and their access.
 */
export function PeopleSection({
  channels,
  canAdminister,
  idRule,
}: {
  channels: ChannelInfo[]
  canAdminister: boolean
  idRule: AccountIdRule
}) {
  useLanguage()
  const invoke = useSettingsInvoke()
  const on = useSettingsEvents()
  const host = useContext(SettingsScopeContext)?.primaryId ?? ''
  const queries = useQueryClient()
  const people = useQuery({ queryKey: peopleKey(host), queryFn: () => invoke('channels.people') })
  const refetch = people.refetch
  useEffect(() => on('channels:changed', () => void refetch()), [on, refetch])
  const [open, setOpen] = useState<string | null>(takeRequested)
  useEffect(() => {
    const show = (event: Event) => {
      requested = null
      setOpen((event as CustomEvent<string>).detail)
    }
    window.addEventListener(OPEN_PERSON, show)
    return () => window.removeEventListener(OPEN_PERSON, show)
  }, [])
  const put = (next: ChannelPeople) => queries.setQueryData(peopleKey(host), next)
  if (!canAdminister) return null
  const list = people.data?.people ?? []
  return (
    <>
      <SectionTitle
        title={t('People')}
        count={list.length || undefined}
        help={t(
          'One entry per person, on every chat app and in groups. Ramu fills it in when someone introduces themselves.',
        )}
      />
      {people.error ? (
        <Quiet alert>{errorText(people.error)}</Quiet>
      ) : !people.data ? (
        <ContentSkeleton rows={3} label={t('Loading people…')} />
      ) : list.length ? (
        <SettingsCardList>
          {list.map((person) => (
            <PersonCard
              key={person.id}
              person={person}
              others={list.filter((other) => other.id !== person.id)}
              open={open === person.id}
              onOpen={(value) => setOpen(value ? person.id : null)}
              onChange={put}
            />
          ))}
        </SettingsCardList>
      ) : (
        <SettingsEmpty>{t('People Ramu talks to show here, with the owner first.')}</SettingsEmpty>
      )}
      {channels.some((channel) => channel.account) && (
        <AddPerson channels={channels.filter((channel) => channel.account)} idRule={idRule} onAdded={put} />
      )}
    </>
  )
}

function accountsLine(person: ChannelPerson): string {
  return person.accounts.map((account) => `${CHANNEL_APP_NAMES[account.kind]} · ${account.name}`).join(', ')
}

function PersonCard({
  person,
  others,
  open,
  onOpen,
  onChange,
}: {
  person: ChannelPerson
  others: ChannelPerson[]
  open: boolean
  onOpen: (open: boolean) => void
  onChange: (next: ChannelPeople) => void
}) {
  const invoke = useSettingsInvoke()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const anchor = `channel-person-${person.id}`
  useEffect(() => {
    if (open) document.getElementById(anchor)?.scrollIntoView({ block: 'nearest', behavior: scrollMotion() })
  }, [open, anchor])
  const run = (work: () => Promise<ChannelPeople>) => {
    setBusy(true)
    setError(null)
    work()
      .then(onChange, (reason: unknown) => setError(errorText(reason)))
      .finally(() => setBusy(false))
  }
  const update = (change: ChannelPersonUpdate) => run(() => invoke('channels.person.update', person.id, change))
  return (
    <SettingsCard
      id={anchor}
      title={person.called}
      badges={
        <Badge variant={person.access === 'none' ? 'outline' : 'secondary'}>{t(ACCESS_LABELS[person.access])}</Badge>
      }
      meta={accountsLine(person)}
      actions={
        <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => onOpen(!open)}>
          {open ? t('Close') : t('Edit')}
        </Button>
      }
    >
      {open && (
        <PersonEditor
          person={person}
          others={others}
          busy={busy}
          onSave={update}
          onLink={(fromId) => run(() => invoke('channels.person.link', person.id, fromId))}
          onUnlink={(channelId, id) => run(() => invoke('channels.person.unlink', person.id, channelId, id))}
          onRemove={() => run(() => invoke('channels.person.remove', person.id))}
        />
      )}
      {error && (
        <p role="alert" className="m-0 pb-1 text-caption text-destructive">
          {error}
        </p>
      )}
    </SettingsCard>
  )
}

function PersonEditor({
  person,
  others,
  busy,
  onSave,
  onLink,
  onUnlink,
  onRemove,
}: {
  person: ChannelPerson
  others: ChannelPerson[]
  busy: boolean
  onSave: (change: ChannelPersonUpdate) => void
  onLink: (fromId: string) => void
  onUnlink: (channelId: string, id: string) => void
  onRemove: () => void
}) {
  const [called, setCalled] = useState(person.called)
  const [about, setAbout] = useState(person.about)
  const [tone, setTone] = useState(person.tone)
  useEffect(() => {
    setCalled(person.called)
    setAbout(person.about)
    setTone(person.tone)
  }, [person.called, person.about, person.tone])
  const calledId = useId()
  const aboutId = useId()
  const toneId = useId()
  const changed = called.trim() !== person.called || about.trim() !== person.about || tone.trim() !== person.tone
  return (
    <form
      className="flex flex-col gap-3 pt-1 pb-2 text-caption"
      onSubmit={(event) => {
        event.preventDefault()
        if (changed && called.trim()) onSave({ called: called.trim(), about: about.trim(), tone: tone.trim() })
      }}
    >
      <Field id={calledId} label={t('Called')} help={t('What Ramu calls them, such as “Pak Andi” or “Kak Sarah”.')}>
        <Input
          id={calledId}
          className="w-full! flex-auto!"
          maxLength={60}
          value={called}
          disabled={busy}
          onChange={(event) => setCalled(event.target.value)}
        />
      </Field>
      <Field
        id={aboutId}
        label={t('About them')}
        help={t('Private. Ramu acts on it and never repeats it, and it never goes to a group.')}
      >
        <Textarea
          id={aboutId}
          rows={3}
          maxLength={2000}
          value={about}
          disabled={busy}
          onChange={(event) => setAbout(event.target.value)}
        />
      </Field>
      <Field id={toneId} label={t('How to talk to them')} help={t('Language and tone. Empty matches how they write.')}>
        <Input
          id={toneId}
          className="w-full! flex-auto!"
          maxLength={200}
          placeholder={t('Match how they write')}
          value={tone}
          disabled={busy}
          onChange={(event) => setTone(event.target.value)}
        />
      </Field>
      {person.said && (
        <div className="flex flex-col gap-1">
          <span className="flex items-center justify-between gap-2">
            <span>
              <strong className="font-medium">{t('They said')}</strong>
              <span className="text-muted-foreground">
                {' '}
                · {t('Their own words from an introduction. It never changes their access.')}
              </span>
            </span>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => onSave({ said: '' })}>
              {t('Clear')}
            </Button>
          </span>
          <p className="m-0 rounded-(--radius-s) bg-fill px-2 py-1.5">{person.said}</p>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <strong className="font-medium">{t('Their accounts')}</strong>
        {person.accounts.map((account) => (
          <div key={`${account.channelId}:${account.id}`} className={SETTINGS_CARD_LINE}>
            <span className="min-w-0 flex-1 truncate">
              {CHANNEL_APP_NAMES[account.kind]} · {account.name}
              <span className="text-muted-foreground"> · {account.id}</span>
            </span>
            {person.accounts.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => onUnlink(account.channelId, account.id)}
              >
                {t('Separate')}
              </Button>
            )}
          </div>
        ))}
        {others.length > 0 && (
          <div className={SETTINGS_CARD_LINE}>
            <span className="text-muted-foreground">{t('The same person on another app')}</span>
            <Dropdown
              label={t('Link an account')}
              value=""
              placeholder={t('Link an account…')}
              disabled={busy}
              options={others.map((other) => ({
                value: other.id,
                label: `${other.called} (${accountsLine(other)})`,
              }))}
              onChange={onLink}
            />
          </div>
        )}
      </div>
      <div className={SETTINGS_CARD_LINE}>
        <span>
          {t('Access')}
          {person.access === 'owner' && (
            <span className="text-muted-foreground"> · {t('Change the owner by linking another account.')}</span>
          )}
        </span>
        <Dropdown
          label={t('Access')}
          value={person.access}
          disabled={busy || person.access === 'owner'}
          options={[
            ...(person.access === 'owner' ? [{ value: 'owner', label: t('Owner') }] : []),
            { value: 'can-ask', label: t('Can ask') },
            { value: 'none', label: t('No access') },
          ]}
          onChange={(value) => (value === 'can-ask' || value === 'none') && onSave({ access: value })}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {person.access === 'owner' ? (
          <span />
        ) : (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onRemove}>
            {t('Remove')}
          </Button>
        )}
        <Button type="submit" size="sm" disabled={busy || !changed || !called.trim()}>
          {t('Save')}
        </Button>
      </div>
    </form>
  )
}

function Field({ id, label, help, children }: { id: string; label: string; help: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id}>
        <strong className="font-medium">{label}</strong>
        <span className="text-muted-foreground"> · {help}</span>
      </label>
      {children}
    </div>
  )
}

/** Adds someone by their id in one app, with Can ask access; others are added with **Allow** once they wrote. */
function AddPerson({
  channels,
  idRule,
  onAdded,
}: {
  channels: ChannelInfo[]
  idRule: AccountIdRule
  onAdded: (next: ChannelPeople) => void
}) {
  const invoke = useSettingsInvoke()
  const [channelId, setChannelId] = useState(channels[0]!.id)
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const idField = useId()
  const channel = channels.find((entry) => entry.id === channelId) ?? channels[0]!
  const rule = idRule(channel.kind)
  const typed = rule.idOf(id)
  return (
    <form
      className="mt-2 flex flex-wrap items-center gap-2 text-caption"
      aria-label={t('Add someone who can ask')}
      onSubmit={(event) => {
        event.preventDefault()
        if (!typed) return
        setError(null)
        invoke('channels.person.add', channel.id, typed, name.trim()).then(
          (next) => {
            onAdded(next)
            setId('')
            setName('')
          },
          (reason: unknown) => setError(errorText(reason)),
        )
      }}
    >
      <span className="text-muted-foreground">{t('Add someone who can ask')}</span>
      {channels.length > 1 && (
        <Dropdown
          label={t('Chat app')}
          value={channel.id}
          options={channels.map((entry) => ({
            value: entry.id,
            label: `${CHANNEL_APP_NAMES[entry.kind]} · ${entry.account}`,
          }))}
          onChange={setChannelId}
        />
      )}
      <label htmlFor={idField} className="sr-only">
        {rule.label}
      </label>
      <Input id={idField} placeholder={rule.label} value={id} onChange={(event) => setId(event.target.value)} />
      <Input
        aria-label={t('Name')}
        placeholder={t('Name')}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Button type="submit" variant="secondary" size="sm" disabled={!typed}>
        {t('Add')}
      </Button>
      {error && (
        <p role="alert" className="m-0 w-full text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}

/** A group's profile: what the group is, Ramu's role there and how to talk there, saved together. */
export function GroupProfile({
  group,
  disabled,
  onSave,
}: {
  group: ChannelGroup
  disabled: boolean
  onSave: (profile: Pick<ChannelGroup, 'about' | 'role' | 'tone'>) => void
}) {
  const [about, setAbout] = useState(group.about ?? '')
  const [role, setRole] = useState(group.role ?? '')
  const [tone, setTone] = useState(group.tone ?? '')
  const aboutId = useId()
  const roleId = useId()
  const toneId = useId()
  const changed =
    about.trim() !== (group.about ?? '') || role.trim() !== (group.role ?? '') || tone.trim() !== (group.tone ?? '')
  return (
    <form
      className="mb-1 flex flex-col gap-2 rounded-(--radius-s) bg-fill p-2"
      aria-label={t('Profile of {0}', { 0: group.name })}
      onSubmit={(event) => {
        event.preventDefault()
        if (changed) onSave({ about: about.trim(), role: role.trim(), tone: tone.trim() })
      }}
    >
      <Field id={aboutId} label={t('What the group is')} help={t('Such as “Billing team standup”.')}>
        <Input
          id={aboutId}
          className="w-full! flex-auto!"
          maxLength={500}
          value={about}
          disabled={disabled}
          onChange={(event) => setAbout(event.target.value)}
        />
      </Field>
      <Field
        id={roleId}
        label={t('Ramu’s role there')}
        help={t('Such as “helps with deploy questions, otherwise quiet”.')}
      >
        <Input
          id={roleId}
          className="w-full! flex-auto!"
          maxLength={500}
          value={role}
          disabled={disabled}
          onChange={(event) => setRole(event.target.value)}
        />
      </Field>
      <Field id={toneId} label={t('Language and tone')} help={t('Empty matches the group’s language.')}>
        <Input
          id={toneId}
          className="w-full! flex-auto!"
          maxLength={500}
          placeholder={t('Match how they write')}
          value={tone}
          disabled={disabled}
          onChange={(event) => setTone(event.target.value)}
        />
      </Field>
      <span className="flex justify-end">
        <Button type="submit" size="sm" disabled={disabled || !changed}>
          {t('Save')}
        </Button>
      </span>
    </form>
  )
}
