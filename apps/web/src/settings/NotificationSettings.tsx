import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Input } from '@/components/desktop-input'
import { Switch } from '@/components/ui/switch'
import { NOTICE_KINDS, type NoticeKind, type NotificationPreferences } from '@ramu/shared/chat/noticeRouting'
import { t } from '../i18n'
import { Dropdown } from '../Menu'
import { SETTINGS_FORM_CLASS } from './constants'
import { ToggleRow, type DraftProps } from './ToggleRow'

const KIND_LABELS: Record<NoticeKind, string> = {
  input: 'Approvals and questions',
  failed: 'Threads that failed',
  done: 'Threads that finished',
  scheduled: 'Scheduled runs',
  incident: 'Live app down',
  check: 'Failing checks on your pull requests',
  review: 'Reviews waiting on you',
  artifacts: 'Artifact notifications',
}

/** The times offered for the morning brief; one set elsewhere (by an agent or in settings.json) is offered too. */
const BRIEF_TIMES = ['06:00', '07:00', '08:00', '09:00', '10:00']

/** Settings → You → Notifications: the brief, where notices reach the person when away, and when they stay quiet. */
export function NotificationSettings({ draft, onChange, busy }: DraftProps) {
  const notifications = draft.notifications
  const set = (next: Partial<NotificationPreferences>) =>
    onChange({ ...draft, notifications: { ...notifications, ...next } })
  const setQuiet = (next: Partial<NotificationPreferences['quietHours']>) =>
    set({ quietHours: { ...notifications.quietHours, ...next } })
  const times =
    BRIEF_TIMES.includes(draft.morningBrief) || draft.morningBrief === 'off'
      ? BRIEF_TIMES
      : [...BRIEF_TIMES, draft.morningBrief].sort()
  return (
    <div className={SETTINGS_FORM_CLASS}>
      <ToggleRow
        draft={draft}
        onChange={onChange}
        busy={busy}
        setting="notifyAgentDone"
        title="Agent notifications"
        description="Notify when an agent finishes, needs input, or fails."
      />
      <SettingsRow setting="morningBrief">
        <SettingsLabel
          title={t('Morning brief')}
          help={t(
            'What finished, what waits on you, what is running and today’s routines, once a day at this time on the host.',
          )}
        />
        <Dropdown
          label={t('Morning brief')}
          value={draft.morningBrief}
          disabled={busy}
          options={[{ value: 'off', label: t('Off') }, ...times.map((time) => ({ value: time, label: time }))]}
          onChange={(value) => onChange({ ...draft, morningBrief: value })}
        />
      </SettingsRow>
      <SettingsRow setting="notifications.reachMeOn">
        <SettingsLabel
          title={t('Reach me on')}
          help={t('Where a notice goes when you are not using Ramu on the desktop or phone.')}
        />
        <Dropdown
          label={t('Reach me on')}
          value={notifications.reachMeOn}
          options={[{ value: 'phone', label: t('Phone') }]}
          disabled={busy}
          onChange={() => set({ reachMeOn: 'phone' })}
        />
      </SettingsRow>
      <SettingsRow setting="notifications.quietHours.enabled">
        <SettingsLabel
          title={t('Quiet hours')}
          help={t(
            'Hold notifications until quiet hours end. A reminder you set for a time inside them still arrives on time.',
          )}
        />
        <Switch
          aria-label={t('Quiet hours')}
          checked={notifications.quietHours.enabled}
          disabled={busy}
          onCheckedChange={(enabled) => setQuiet({ enabled })}
        />
      </SettingsRow>
      {notifications.quietHours.enabled && (
        <>
          <SettingsRow setting="notifications.quietHours.start">
            <SettingsLabel title={t('Quiet hours start')} />
            <Input
              type="time"
              aria-label={t('Quiet hours start')}
              value={notifications.quietHours.start}
              disabled={busy}
              onChange={(event) => event.target.value && setQuiet({ start: event.target.value })}
            />
          </SettingsRow>
          <SettingsRow setting="notifications.quietHours.end">
            <SettingsLabel title={t('Quiet hours end')} />
            <Input
              type="time"
              aria-label={t('Quiet hours end')}
              value={notifications.quietHours.end}
              disabled={busy}
              onChange={(event) => event.target.value && setQuiet({ end: event.target.value })}
            />
          </SettingsRow>
        </>
      )}
      <SettingsRow setting="notifications.secondTry">
        <SettingsLabel
          title={t('Second try for approvals and questions')}
          help={t(
            'An approval or question unanswered for an hour is sent once more to your phone, then waits in Needs you.',
          )}
        />
        <Switch
          aria-label={t('Second try for approvals and questions')}
          checked={notifications.secondTry}
          disabled={busy}
          onCheckedChange={(secondTry) => set({ secondTry })}
        />
      </SettingsRow>
      <SettingsRow setting="notifications.muted" className="settings-stack">
        <SettingsLabel
          title={t('Muted notifications')}
          help={t('Kinds you asked not to be told about. They still show in Ramu.')}
        />
        {NOTICE_KINDS.map((kind) => (
          <label key={kind} className="flex items-center justify-between gap-4">
            <span>{t(KIND_LABELS[kind])}</span>
            <Switch
              aria-label={t(KIND_LABELS[kind])}
              checked={!notifications.muted.includes(kind)}
              disabled={busy}
              onCheckedChange={(on) =>
                set({
                  muted: on
                    ? notifications.muted.filter((entry) => entry !== kind)
                    : NOTICE_KINDS.filter((entry) => entry === kind || notifications.muted.includes(entry)),
                })
              }
            />
          </label>
        ))}
      </SettingsRow>
    </div>
  )
}
