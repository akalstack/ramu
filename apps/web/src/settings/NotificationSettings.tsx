import { useContext } from 'react'
import { useQuery } from '@tanstack/react-query'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Input } from '@/components/desktop-input'
import { Switch } from '@/components/ui/switch'
import {
  REACH_ME_ON,
  reachMeOnOptions,
  type NotificationPreferences,
  type ReachMeOn,
} from '@ramu/shared/chat/noticeRouting'
import { t } from '../i18n'
import { Dropdown } from '../Menu'
import { SETTINGS_FORM_CLASS } from './constants'
import type { DraftProps } from './ToggleRow'
import { SettingsScopeContext, useSettingsInvoke } from './SettingsScope'
import { SystemNotificationButton, systemNotificationHelp, useSystemNotifications } from './systemNotifications'

/** Whether this computer shows notifications at all. It is about this device, whichever host is being changed. */
function ThisComputerRow() {
  const notifications = useSystemNotifications()
  if (!notifications.status) return null
  return (
    <SettingsRow>
      <SettingsLabel title={t('Notifications on this computer')} help={t(systemNotificationHelp(notifications))} />
      <SystemNotificationButton notifications={notifications} />
    </SettingsRow>
  )
}

/**
 * Settings → You → Notifications: where notices reach the person when away, when they stay quiet, and whether a
 * finished thread notifies too. Questions, approvals and failures always do, so there is no switch for the whole page.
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
      <ThisComputerRow />
      <SettingsRow setting="notifications.reachMeOn">
        <SettingsLabel
          title={t('Reach me on')}
          help={t(
            'Where a notice goes when you are not using Ramu on the desktop or phone: the phone, or your direct messages on a linked channel. Work you ask for in a channel is answered there.',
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
      <SettingsRow setting="notifications.notifyFinished">
        <SettingsLabel
          title={t('Also notify me when threads finish')}
          help={t(
            'A finished thread always shows its unread dot. Turn this on to also get a notification, a push to your phone or a direct message. Questions, approvals and failures always notify.',
          )}
        />
        <Switch
          aria-label={t('Also notify me when threads finish')}
          checked={notifications.notifyFinished}
          disabled={busy}
          onCheckedChange={(notifyFinished) => set({ notifyFinished })}
        />
      </SettingsRow>
    </div>
  )
}
