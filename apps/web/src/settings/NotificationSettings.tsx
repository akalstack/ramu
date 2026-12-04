import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { t } from '../i18n'
import { Dropdown } from '../Menu'
import { SETTINGS_FORM_CLASS } from './constants'
import { ToggleRow, type DraftProps } from './ToggleRow'

/** The times offered for the morning brief; one set elsewhere (by an agent or in settings.json) is offered too. */
const BRIEF_TIMES = ['06:00', '07:00', '08:00', '09:00', '10:00']

export function NotificationSettings({ draft, onChange, busy }: DraftProps) {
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
    </div>
  )
}
