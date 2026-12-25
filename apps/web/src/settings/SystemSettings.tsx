import { useEffect, useState } from 'react'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Dropdown } from '../Menu'
import { REPORTS_TOGETHER_CHOICES } from '@ramu/shared/reportGathering'
import { SUBAGENT_CHOICES, type SubagentMode } from '@ramu/shared/subagents'
import type { AppPreferences } from '@ramu/shared/types'
import { BackgroundControls } from './BackgroundControls'
import { t } from '../i18n'
import { SETTINGS_FORM_CLASS, type DraftSetter } from './constants'
import { KeepAwakeSettings } from './KeepAwakeSettings'
import { useSettingsInvoke } from './SettingsScope'

export function SystemSettings({
  draft,
  onChange,
  busy,
}: {
  draft: AppPreferences
  onChange: DraftSetter
  busy: boolean
}) {
  const invoke = useSettingsInvoke()
  const toggleProps = { draft, onChange, busy }
  const [awakeSupported, setAwakeSupported] = useState(true)
  useEffect(() => {
    void invoke('background.keepAwake')
      .then((status) => setAwakeSupported(status.supported))
      .catch(() => {})
  }, [invoke])
  return (
    <div className={SETTINGS_FORM_CLASS}>
      <BackgroundControls onInstalled={() => onChange((current) => ({ ...current, keepAwake: true }))} />
      <KeepAwakeSettings {...toggleProps} supported={awakeSupported} />
      <SettingsRow setting="subagents">
        <SettingsLabel
          title={t('Subagents')}
          help={t(
            'Whether agents may split work with subagents. Automatic lets the provider decide, one at a time while memory or your plan runs low. Changes reach a working thread with its next message.',
          )}
        />
        <Dropdown
          label={t('Subagents')}
          value={draft.subagents}
          disabled={busy}
          options={SUBAGENT_CHOICES.map(({ value, label }) => ({ value, label: t(label) }))}
          onChange={(value) => onChange({ ...draft, subagents: value as SubagentMode })}
        />
      </SettingsRow>
      <SettingsRow setting="reportsTogetherSeconds">
        <SettingsLabel
          title={t('Gather thread reports')}
          help={t(
            'Reports from finished threads wait this long for each other, so the thread that started them is woken once with all of them. A thread that needs you reports at once.',
          )}
        />
        <Dropdown
          label={t('Gather thread reports')}
          value={String(draft.reportsTogetherSeconds)}
          disabled={busy}
          options={REPORTS_TOGETHER_CHOICES.map(({ value, label }) => ({ value: String(value), label: t(label) }))}
          onChange={(value) => onChange({ ...draft, reportsTogetherSeconds: Number(value) })}
        />
      </SettingsRow>
    </div>
  )
}
