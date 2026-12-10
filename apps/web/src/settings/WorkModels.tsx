import { upkeepChoice } from '@ramu/shared/providers/workModel'
import { ChevronRight } from '@/icons'
import type { AppPreferences } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { SettingsAdvanced, SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { t } from '../i18n'
import { type DraftSetter } from './constants'
import { ModelChoice, useModelChoiceName, type ModelChoiceValue } from './ModelChoice'

/** The Models group these settings live in; other pages jump to it by this title. */
export const WORK_MODELS_TITLE = 'Models for Ramu’s own work'

/**
 * Settings › Models: the models Ramu's own work runs on. Each is chosen here once; the pages of the features that use
 * one say which model that is and lead back here, so the same choice is never offered in two places.
 */
export function WorkModelSettings({ draft, onChange }: { draft: AppPreferences; onChange: DraftSetter }) {
  return (
    <div className="settings-form flex flex-col gap-0 mt-8">
      <SettingsGroupTitle>{t(WORK_MODELS_TITLE)}</SettingsGroupTitle>
      <SettingsRow setting="intelligence.maintenanceModel">
        <SettingsLabel
          title={t('Background model')}
          help={t(
            'Names threads and writes commits, pull requests and branch names. Same as thread uses that thread’s model.',
          )}
        />
        <ModelChoice
          label={t('Background model')}
          value={draft.intelligence.maintenanceModel}
          // One choice for every task a thread hands off. The writing, title and aside models each keep their own
          // stored value for agents and older hosts, and follow this choice.
          onChange={(maintenanceModel) =>
            onChange({
              ...draft,
              intelligence: { ...draft.intelligence, maintenanceModel },
              commitModel: maintenanceModel,
              titleModel: maintenanceModel,
              asideModel: maintenanceModel,
            })
          }
        />
      </SettingsRow>
      <SettingsAdvanced>
        <SettingsRow setting="intelligence.upkeepModel">
          <SettingsLabel
            title={t('Upkeep model')}
            help={t('Tidies memory and reviews skills between threads. Default: your default model.')}
          />
          <ModelChoice
            label={t('Upkeep model')}
            withoutThread
            value={upkeepChoice(draft.intelligence)}
            onChange={(upkeepModel) => onChange({ ...draft, intelligence: { ...draft.intelligence, upkeepModel } })}
          />
        </SettingsRow>
      </SettingsAdvanced>
    </div>
  )
}

/** On a feature's own page: the model it runs on, opening Settings › Models where that model is chosen. */
export function WorkModelNote({
  title,
  value,
  onOpen,
}: {
  title: 'Background model' | 'Upkeep model'
  value: ModelChoiceValue
  onOpen: () => void
}) {
  const name = useModelChoiceName(value)
  return (
    <SettingsRow>
      <SettingsLabel title={t(title)} help={t('Chosen once in Models, for every feature that uses it.')} />
      <Button variant="ghost" size="sm" className="flex-none" onClick={onOpen}>
        <span className="max-w-[200px] truncate">{name}</span>
        <ChevronRight size={13} aria-hidden="true" />
      </Button>
    </SettingsRow>
  )
}
