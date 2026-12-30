import { upkeepChoice } from '@ramu/shared/providers/workModel'
import { openToolSettings } from '../connectors/openToolSettings'
import { VIEW_ONLY_WRITE_NOTICE } from '../composer/viewerAccess'
import { SettingsScopeContext, useSettingsInvoke } from './SettingsScope'
import { useContext, useState } from 'react'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Button } from '@/components/desktop-button'
import { Switch } from '@/components/ui/switch'
import { Dropdown } from '../Menu'
import { t } from '../i18n'
import { notifyError } from '../chat/Notifications'
import { errorText } from '../lib/errors'
import { WorkModelNote } from './WorkModels'
import type { IntelligencePreferences } from '@ramu/shared/types'

type Props = { value: IntelligencePreferences; onChange: (value: IntelligencePreferences) => void }

export function EfficiencySettings({ value, onChange }: Props) {
  return (
    <>
      <SettingsRow setting="intelligence.toolSearch">
        <SettingsLabel
          title={t('Load tools on demand')}
          help={t(
            'Adds Ramu’s extra tools only when the agent needs them. Saves tokens on Antigravity and Grok Build.',
          )}
        />
        <Switch
          aria-label={t('Load tools on demand')}
          checked={value.toolSearch}
          onCheckedChange={(toolSearch) => onChange({ ...value, toolSearch })}
        />
      </SettingsRow>
    </>
  )
}

/** The Memory page says which model its background work runs on, while cleanup is on. */
export function MaintenanceModelSettings({
  value,
  cleanup,
  onOpenModels,
}: Pick<Props, 'value'> & { cleanup: boolean; onOpenModels: () => void }) {
  if (!cleanup) return null
  return (
    <div className="settings-form flex flex-col gap-0 mt-6">
      <WorkModelNote title="Background model" value={value.maintenanceModel} onOpen={onOpenModels} />
      <WorkModelNote title="Upkeep model" value={upkeepChoice(value)} onOpen={onOpenModels} />
    </div>
  )
}

/**
 * How Ramu learns: recall, whether agents save skills while they work, and one way to clean up memory now. What waits for
 * the person is in Needs you and under the turn it was learned in; the skills themselves are in Customize → Skills.
 */
export function LearningSettings({ value, onChange, memory }: Props & { memory: boolean }) {
  const invoke = useSettingsInvoke()
  const scope = useContext(SettingsScopeContext)
  const viewOnly = scope?.targets?.some((target) => target.viewOnly) ?? false
  const [busy, setBusy] = useState(false)
  return (
    <div className="settings-form [&_p]:m-[0_0_8px] [&_>_p.muted]:m-[12px_0] [&_>_p.muted]:leading-[1.55] flex flex-col gap-0 mt-6">
      <SettingsGroupTitle>{t('Learning & skills')}</SettingsGroupTitle>
      {viewOnly && <p role="status">{t(VIEW_ONLY_WRITE_NOTICE)}</p>}
      <SettingsRow setting="intelligence.crossThreadRecall">
        <SettingsLabel
          title={t('Recall past conversations')}
          help={t(
            'Let agents search earlier threads across providers. Turning this off keeps your history and same-thread recall.',
          )}
        />
        <Switch
          aria-label={t('Recall past conversations')}
          checked={value.crossThreadRecall}
          onCheckedChange={(crossThreadRecall) => onChange({ ...value, crossThreadRecall })}
        />
      </SettingsRow>
      <SettingsRow setting="intelligence.learning">
        <SettingsLabel
          title={t('Skill learning')}
          help={t('Agents save steps that worked as reusable skills, and fix a skill when a step is wrong.')}
        />
        <Dropdown
          label={t('Skill learning')}
          value={value.learning}
          options={[
            { value: 'off', label: t('Off') },
            { value: 'review', label: t('Ask me first') },
            { value: 'auto', label: t('Save automatically') },
          ]}
          onChange={(learning) => onChange({ ...value, learning: learning as IntelligencePreferences['learning'] })}
        />
      </SettingsRow>
      <div className="mt-3 mb-1 flex flex-wrap items-center gap-3">
        <Button
          disabled={viewOnly || busy || !memory}
          title={viewOnly ? t(VIEW_ONLY_WRITE_NOTICE) : !memory ? t('Turn on shared memory first.') : undefined}
          variant="secondary"
          onClick={() => {
            setBusy(true)
            void invoke('memory.dream')
              .catch((e) => notifyError(errorText(e), 'Memory'))
              .finally(() => setBusy(false))
          }}
        >
          {busy ? t('Tidying up…') : t('Tidy up now')}
        </Button>
        <span className="text-caption text-muted-foreground">
          {t('Clean up memory now, instead of waiting for idle time.')}
        </span>
      </div>
      <div className="mt-5 flex items-center justify-between gap-3 rounded-(--radius-m) bg-fill px-3 py-2.5">
        <span className="text-control text-muted-foreground">
          {t('Skills Ramu learned, with their history, are in Skills.')}
        </span>
        <Button size="sm" variant="secondary" onClick={() => openToolSettings('skills', undefined, scope?.primaryId)}>
          {t('Open Skills')}
        </Button>
      </div>
    </div>
  )
}
