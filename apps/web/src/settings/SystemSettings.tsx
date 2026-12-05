import { useEffect, useState } from 'react'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Dropdown } from '../Menu'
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
      <SettingsGroupTitle>{t('Background service')}</SettingsGroupTitle>
      <BackgroundControls onInstalled={() => onChange((current) => ({ ...current, keepAwake: true }))} />
      <KeepAwakeSettings {...toggleProps} supported={awakeSupported} />
      <SettingsRow setting="agentsAtOnce">
        <SettingsLabel
          title={t('Agents running at once')}
          help={t(
            'Past this, routine runs, threads Ramu starts and goal continuations wait for room, and start by themselves in order. Threads you start always start. They also wait while memory is low or the processor stays busy. Automatic follows this host’s memory.',
          )}
        />
        <Dropdown
          label={t('Agents running at once')}
          value={draft.agentsAtOnce === null ? 'auto' : String(draft.agentsAtOnce)}
          disabled={busy}
          options={[
            { value: 'auto', label: t('Automatic') },
            ...[1, 2, 3, 4, 6, 8, 12, 16].map((count) => ({ value: String(count), label: String(count) })),
          ]}
          onChange={(value) => onChange({ ...draft, agentsAtOnce: value === 'auto' ? null : Number(value) })}
        />
      </SettingsRow>
    </div>
  )
}
