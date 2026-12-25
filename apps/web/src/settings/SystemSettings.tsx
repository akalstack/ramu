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
      <BackgroundControls onInstalled={() => onChange((current) => ({ ...current, keepAwake: true }))} />
      <KeepAwakeSettings {...toggleProps} supported={awakeSupported} />
      <SettingsRow setting="agentsAtOnce">
        <SettingsLabel
          title={t('Agents running at once')}
          help={t(
            'Limits how many agents run in the background. Threads you start, and threads picking up their own reports or finished commands, start right away, so more can run for a while. Automatic fits this computer’s memory and moves with how busy it is.',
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
                automaticAgents === null
                  ? t('Automatic')
                  : t('Automatic ({0} on this computer)', { 0: automaticAgents }),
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
            'Builds, installs, full test runs and whole-repository typechecks take turns so the computer stays responsive. Your own commands never wait.',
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
                automaticHeavy === null ? t('Automatic') : t('Automatic ({0} on this computer)', { 0: automaticHeavy }),
            },
            ...[1, 2, 3, 4, 6, 8].map((count) => ({ value: String(count), label: String(count) })),
          ]}
          onChange={(value) => onChange({ ...draft, heavyCommandsAtOnce: value === 'auto' ? null : Number(value) })}
        />
      </SettingsRow>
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
