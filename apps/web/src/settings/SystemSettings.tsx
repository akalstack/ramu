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
  const [automaticAgents, setAutomaticAgents] = useState<number | null>(null)
  const [automaticHeavy, setAutomaticHeavy] = useState<number | null>(null)
  useEffect(() => {
    void invoke('background.keepAwake')
      .then((status) => setAwakeSupported(status.supported))
      .catch(() => {})
    void invoke('resources.host')
      .then((host) => {
        setAutomaticAgents(host.automaticAgents ?? null)
        setAutomaticHeavy(host.automaticHeavyCommands ?? null)
      })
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
            'Past this, routine runs, goal continuations and threads an agent or a watcher starts on its own wait for room, and start by themselves in order; they also wait while memory is low or the processor stays busy. Threads you start always start; threads an agent starts because you just asked go first and wait only while memory is low. Chat app conversation threads do not count. Automatic follows this host’s memory.',
          )}
        />
        <Dropdown
          label={t('Agents running at once')}
          value={draft.agentsAtOnce === null ? 'auto' : String(draft.agentsAtOnce)}
          disabled={busy}
          options={[
            {
              value: 'auto',
              label:
                automaticAgents === null ? t('Automatic') : t('Automatic ({0} on this host)', { 0: automaticAgents }),
            },
            ...[1, 2, 3, 4, 6, 8, 12, 16].map((count) => ({ value: String(count), label: String(count) })),
          ]}
          onChange={(value) => onChange({ ...draft, agentsAtOnce: value === 'auto' ? null : Number(value) })}
        />
      </SettingsRow>
      <SettingsRow setting="heavyCommandsAtOnce">
        <SettingsLabel
          title={t('Heavy commands at once')}
          help={t(
            'Installs, full test suites and builds that agents start take turns past this, so the host stays responsive; the rest wait for room and run by themselves in order, and Start now runs them at once. A single test file, a typecheck or a dev server never waits. Commands you run yourself never wait. Automatic is a quarter of this host’s processor cores.',
          )}
        />
        <Dropdown
          label={t('Heavy commands at once')}
          value={draft.heavyCommandsAtOnce === null ? 'auto' : String(draft.heavyCommandsAtOnce)}
          disabled={busy}
          options={[
            {
              value: 'auto',
              label:
                automaticHeavy === null ? t('Automatic') : t('Automatic ({0} on this host)', { 0: automaticHeavy }),
            },
            ...[1, 2, 3, 4, 6, 8].map((count) => ({ value: String(count), label: String(count) })),
          ]}
          onChange={(value) => onChange({ ...draft, heavyCommandsAtOnce: value === 'auto' ? null : Number(value) })}
        />
      </SettingsRow>
    </div>
  )
}
