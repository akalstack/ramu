import { useContext, type ReactNode } from 'react'
import { cn } from 'cn'
import { useQuery } from '@tanstack/react-query'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Input } from '@/components/desktop-input'
import { Switch } from '@/components/ui/switch'
import {
  COMPUTER_NOTICE_OPTIONS,
  DEFAULT_COMPUTER_NOTICES,
  type ComputerNotices,
} from '@ramu/shared/chat/computerNotices'
import {
  NOTICE_EVENT_TEXT,
  NOTICE_EVENTS,
  NOTICE_SWITCH,
  REACH_ME_ON,
  noticeSwitches,
  reachMeOnOptions,
  showsArtifactChoice,
  switchesFor,
  type NotificationPreferences,
  type ReachMeOn,
} from '@ramu/shared/chat/noticeRouting'
import { setComputerNotices, useComputerNotices } from '../chat/computerNotices'
import { t } from '../i18n'
import { Dropdown } from '../Menu'
import { SETTINGS_FORM_CLASS } from './constants'
import type { DraftProps } from './ToggleRow'
import { useStagedValue } from './stagedChanges'
import { SettingsScopeContext, useSettingsInvoke } from './SettingsScope'
import { SystemNotificationButton, systemNotificationHelp, useSystemNotifications } from './systemNotifications'

/** Whether this computer shows notifications at all. */
function SystemPermissionRow() {
  const notifications = useSystemNotifications()
  if (!notifications.status) return null
  return (
    <SettingsRow>
      <SettingsLabel
        title={t('Notifications on this computer')}
        help={t(systemNotificationHelp(notifications, 'A banner shows while you are in another app.'))}
      />
      <SystemNotificationButton notifications={notifications} />
    </SettingsRow>
  )
}

/** One of an event's two controls. In a narrow page each stands under the event's name with a name of its own. */
function Place({ name, wide, children }: { name: string; wide: string; children: ReactNode }) {
  return (
    <span className={cn('flex items-center justify-end gap-2 @max-[600px]/notices:w-full', wide)}>
      <span className="mr-auto hidden text-caption text-muted-foreground @max-[600px]/notices:inline">{name}</span>
      {children}
    </span>
  )
}
const COMPUTER_COLUMN = 'w-[150px]'
const PHONE_COLUMN = 'w-[130px]'

/**
 * Every event once, with what this computer shows (kept on it, whichever host is being changed) beside the switch for
 * the phone and chat apps (kept on the hosts). A browser page keeps no choices of its own, so it shows only the second.
 */
function Events({
  computer,
  onComputer,
  notifications,
  onPhone,
  busy,
}: {
  computer: ComputerNotices | null
  onComputer: (next: ComputerNotices) => void
  notifications: NotificationPreferences
  onPhone: (next: Partial<NotificationPreferences>) => void
  busy: boolean
}) {
  const invoke = useSettingsInvoke()
  const hostKey = useContext(SettingsScopeContext)?.primaryId ?? ''
  const artifacts = useQuery({ queryKey: ['artifact-grants', hostKey], queryFn: () => invoke('artifacts.list') })
  const switches = noticeSwitches(notifications)
  const changed =
    !switches.notifyArtifacts || (!!computer && computer.events.artifacts !== DEFAULT_COMPUTER_NOTICES.events.artifacts)
  const events = NOTICE_EVENTS.filter((event) => event !== 'artifacts' || showsArtifactChoice(artifacts.data, changed))
  const here = t('This computer')
  const phone = t('Phone and chat apps')
  return (
    <div className="@container/notices">
      <SettingsGroupTitle>{t('What notifies you')}</SettingsGroupTitle>
      {computer && (
        <>
          <p className="m-0 mb-2 text-caption text-muted-foreground">
            {t(
              'The choice for this computer is kept on it and covers every host. The switch for the phone and chat apps is kept on your hosts.',
            )}
          </p>
          <div
            aria-hidden="true"
            className="flex justify-end gap-6 px-4 pb-1.5 text-right text-caption text-muted-foreground @max-[600px]/notices:hidden"
          >
            <span className={COMPUTER_COLUMN}>{here}</span>
            <span className={PHONE_COLUMN}>{phone}</span>
          </div>
        </>
      )}
      {events.map((event) => {
        const path = NOTICE_SWITCH[event]
        const { title, help } = NOTICE_EVENT_TEXT[event]
        const toggle = (
          <Switch
            aria-label={computer ? t('{0}: phone and chat apps', { 0: t(title) }) : t(title)}
            checked={switches[path]}
            disabled={busy}
            onCheckedChange={(on) => onPhone(switchesFor(event, on))}
          />
        )
        return (
          <SettingsRow
            key={event}
            setting={`notifications.${path}`}
            className={
              computer
                ? '@max-[600px]/notices:flex-col @max-[600px]/notices:items-stretch @max-[600px]/notices:gap-2'
                : ''
            }
          >
            <SettingsLabel title={t(title)} help={help && t(help)} />
            {computer ? (
              <span className="flex flex-none items-center gap-6 @max-[600px]/notices:flex-col @max-[600px]/notices:gap-2">
                <Place name={here} wide={COMPUTER_COLUMN}>
                  <Dropdown
                    label={t('{0}: this computer', { 0: t(title) })}
                    value={computer.events[event]}
                    options={COMPUTER_NOTICE_OPTIONS.map(({ value, label }) => ({ value, label: t(label) }))}
                    onChange={(value) => {
                      const how = COMPUTER_NOTICE_OPTIONS.find((option) => option.value === value)?.value
                      if (how) onComputer({ ...computer, events: { ...computer.events, [event]: how } })
                    }}
                  />
                </Place>
                <Place name={phone} wide={PHONE_COLUMN}>
                  {toggle}
                </Place>
              </span>
            ) : (
              toggle
            )}
          </SettingsRow>
        )
      })}
    </div>
  )
}

/** The rest of what this computer keeps: whether it shows notifications at all, their sound and the Dock. */
function ThisComputer({
  notices,
  onChange,
}: {
  notices: ComputerNotices | null
  onChange: (next: ComputerNotices) => void
}) {
  if (!notices) return <SystemPermissionRow />
  return (
    <>
      <SettingsGroupTitle>{t('This computer')}</SettingsGroupTitle>
      <SystemPermissionRow />
      <SettingsRow>
        <SettingsLabel title={t('Notification sound')} />
        <Dropdown
          label={t('Notification sound')}
          value={notices.sound ? 'system' : 'none'}
          options={[
            { value: 'system', label: t('System sound') },
            { value: 'none', label: t('No sound') },
          ]}
          onChange={(value) => onChange({ ...notices, sound: value === 'system' })}
        />
      </SettingsRow>
      {navigator.platform.startsWith('Mac') && (
        <SettingsRow>
          <SettingsLabel
            title={t('Bounce the Dock icon when Ramu needs you')}
            help={t('Once, with a banner for an approval, a question, failed work or a device asking for access.')}
          />
          <Switch
            aria-label={t('Bounce the Dock icon when Ramu needs you')}
            checked={notices.bounceDock}
            onCheckedChange={(bounceDock) => onChange({ ...notices, bounceDock })}
          />
        </SettingsRow>
      )}
    </>
  )
}

/**
 * Settings → You → Notifications: what notifies the person and where, then what belongs to this computer, to the phone
 * and linked chat apps, and the quiet hours all of them keep.
 */
export function NotificationSettings({ draft, onChange, busy }: DraftProps) {
  const notifications = draft.notifications
  const saved = useComputerNotices()
  const [notices, setNotices] = useStagedValue('computerNotices', saved ?? DEFAULT_COMPUTER_NOTICES, setComputerNotices)
  const computer = saved && notices
  const invoke = useSettingsInvoke()
  const hostKey = useContext(SettingsScopeContext)?.primaryId ?? ''
  // The same read as Settings → Chat apps: a channel whose owner linked their account can carry notices.
  const channels = useQuery({ queryKey: ['channels', hostKey], queryFn: () => invoke('channels.list') })
  const reachOptions = reachMeOnOptions(channels.data?.channels ?? []).map((option) => ({
    value: option.value,
    label: t(option.label, option.values),
  }))
  // A channel unlinked since it was chosen: notices go to the phone, and the setting says so.
  const reachMeOn = reachOptions.some((option) => option.value === notifications.reachMeOn)
    ? notifications.reachMeOn
    : 'phone'
  const set = (next: Partial<NotificationPreferences>) =>
    onChange({ ...draft, notifications: { ...notifications, ...next } })
  const setQuiet = (next: Partial<NotificationPreferences['quietHours']>) =>
    set({ quietHours: { ...notifications.quietHours, ...next } })
  return (
    <div className={SETTINGS_FORM_CLASS}>
      <Events computer={computer} onComputer={setNotices} notifications={notifications} onPhone={set} busy={busy} />
      <ThisComputer notices={computer} onChange={setNotices} />
      <SettingsGroupTitle>{t('Phone and chat apps')}</SettingsGroupTitle>
      <SettingsRow setting="notifications.reachMeOn">
        <SettingsLabel
          title={t('Reach me on')}
          help={t(
            'Where a notice goes when you are not using Ramu on the desktop or phone: the phone, or your direct messages on a linked channel. Work you ask for in a channel is answered there. A notice names its thread or project, also on the phone’s lock screen; it passes through Expo and Apple or Google, or the channel’s service.',
          )}
        />
        <Dropdown
          label={t('Reach me on')}
          value={reachMeOn}
          options={reachOptions}
          disabled={busy}
          onChange={(value) => REACH_ME_ON.test(value) && set({ reachMeOn: value as ReachMeOn })}
        />
      </SettingsRow>
      <SettingsGroupTitle>{t('Everywhere')}</SettingsGroupTitle>
      <SettingsRow setting="notifications.quietHours.enabled">
        <SettingsLabel
          title={t('Quiet hours')}
          help={t(
            'Hold notifications from the start time to the end time. A reminder you set for a time inside them still arrives on time.',
          )}
        />
        {/* One row for the whole range: the times show while quiet hours are on, beside the switch. */}
        <span className="flex flex-none items-center gap-2">
          {notifications.quietHours.enabled && (
            <span role="group" aria-label={t('Quiet hours')} className="flex items-center gap-1.5">
              <Input
                type="time"
                className="w-[112px]!"
                aria-label={t('Quiet hours start')}
                value={notifications.quietHours.start}
                disabled={busy}
                onChange={(event) => event.target.value && setQuiet({ start: event.target.value })}
              />
              <span aria-hidden="true" className="text-muted-foreground">
                –
              </span>
              <Input
                type="time"
                className="w-[112px]!"
                aria-label={t('Quiet hours end')}
                value={notifications.quietHours.end}
                disabled={busy}
                onChange={(event) => event.target.value && setQuiet({ end: event.target.value })}
              />
            </span>
          )}
          <Switch
            aria-label={t('Quiet hours')}
            checked={notifications.quietHours.enabled}
            disabled={busy}
            onCheckedChange={(enabled) => setQuiet({ enabled })}
          />
        </span>
      </SettingsRow>
      <p className="m-0 text-caption text-muted-foreground">
        {t('A device asking to pair always notifies you, and so does a new one that was added.')}
      </p>
    </div>
  )
}
