import { useContext } from 'react'
import { useQuery } from '@tanstack/react-query'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Input } from '@/components/desktop-input'
import { Switch } from '@/components/ui/switch'
import { COMPUTER_NOTICE_OPTIONS, DEFAULT_COMPUTER_NOTICES } from '@ramu/shared/chat/computerNotices'
import {
  NOTICE_EVENT_TEXT,
  NOTICE_EVENTS,
  NOTICE_SWITCH,
  REACH_ME_ON,
  reachMeOnOptions,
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

/** What this computer shows, kept on it whichever host is being changed. A browser page has none of this. */
function ThisComputer() {
  const saved = useComputerNotices()
  const [notices, setNotices] = useStagedValue('computerNotices', saved ?? DEFAULT_COMPUTER_NOTICES, setComputerNotices)
  if (!saved) return <SystemPermissionRow />
  const sound = notices.sound ? 'system' : 'none'
  return (
    <>
      <SettingsGroupTitle>{t('This computer')}</SettingsGroupTitle>
      <SystemPermissionRow />
      {NOTICE_EVENTS.map((event) => {
        const { title, help } = NOTICE_EVENT_TEXT[event]
        return (
          <SettingsRow key={event}>
            <SettingsLabel
              title={t(title)}
              // A run that could not start is told to the phone only; Routines lists it here.
              help={event === 'routines' ? t('Reminders and waits that ended.') : help && t(help)}
            />
            <Dropdown
              label={t(title)}
              value={notices.events[event]}
              options={COMPUTER_NOTICE_OPTIONS.map(({ value, label }) => ({ value, label: t(label) }))}
              onChange={(value) => {
                const how = COMPUTER_NOTICE_OPTIONS.find((option) => option.value === value)?.value
                if (how) setNotices({ ...notices, events: { ...notices.events, [event]: how } })
              }}
            />
          </SettingsRow>
        )
      })}
      <SettingsRow>
        <SettingsLabel title={t('Notification sound')} />
        <Dropdown
          label={t('Notification sound')}
          value={sound}
          options={[
            { value: 'system', label: t('System sound') },
            { value: 'none', label: t('No sound') },
          ]}
          onChange={(value) => setNotices({ ...notices, sound: value === 'system' })}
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
            onCheckedChange={(bounceDock) => setNotices({ ...notices, bounceDock })}
          />
        </SettingsRow>
      )}
    </>
  )
}

/**
 * Settings → You → Notifications, grouped by where a notification arrives: this computer, then the phone and linked chat
 * apps, then the quiet hours both keep. The events have the same names and order in each group.
 */
export function NotificationSettings({ draft, onChange, busy }: DraftProps) {
  const notifications = draft.notifications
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
      <ThisComputer />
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
      {NOTICE_EVENTS.map((event) => {
        const path = NOTICE_SWITCH[event]
        const { title, help } = NOTICE_EVENT_TEXT[event]
        return (
          <SettingsRow key={event} setting={`notifications.${path}`}>
            <SettingsLabel title={t(title)} help={help && t(help)} />
            <Switch
              aria-label={t(title)}
              checked={notifications[path]}
              disabled={busy}
              onCheckedChange={(on) => set({ [path]: on })}
            />
          </SettingsRow>
        )
      })}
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
