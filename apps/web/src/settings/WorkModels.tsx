import { upkeepChoice } from '@ramu/shared/providers/workModel'
import { ChevronRight } from '@/icons'
import type { AppPreferences } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { SettingsAdvanced, SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { t } from '../i18n'
import { type DraftSetter } from './constants'
import { ModelChoice, useModelChoiceName, type ModelChoiceValue } from './ModelChoice'
import { ToggleRow } from './ToggleRow'

/** The Models group these settings live in; other pages jump to it by this title. */
export const WORK_MODELS_TITLE = 'Models for Ramu’s own work'

/**
 * Settings › Models: the models Ramu's own work runs on. Each is chosen here once; the pages of the features that use
 * one say which model that is and lead back here, so the same choice is never offered in two places.
 */
export function WorkModelSettings({ draft, onChange }: { draft: AppPreferences; onChange: DraftSetter }) {
  return (
    <div className="settings-form flex flex-col gap-0 mt-8">
      <SettingsGroupTitle>{t('Threads agents start')}</SettingsGroupTitle>
      <ToggleRow
        draft={draft}
        onChange={onChange}
        busy={false}
        setting="modelPerTask"
        title="Pick a model for each thread's task"
        description="Threads an agent starts without naming a model run on one sized to their task: the strongest for design, security and debugging, a mid-tier model for routine changes, a small one for renames, docs and lookups. The start card says which."
      />
      <ToggleRow
        draft={draft}
        onChange={onChange}
        busy={false}
        setting="balanceProviders"
        title="Balance across providers"
        description="That model may come from another signed-in provider whose plan has clearly more room before its window resets, so one plan does not run out while others sit unused. A thread stays on its provider once started."
      />
      <SettingsGroupTitle>{t(WORK_MODELS_TITLE)}</SettingsGroupTitle>
      <SettingsRow setting="intelligence.maintenanceModel">
        <SettingsLabel
          title={t('Background model')}
          help={t(
            'Names threads, writes commit messages, pull requests, branch names, learning reviews and suggestions, and answers side questions. Same as thread uses that thread’s model and account.',
          )}
        />
        <ModelChoice
          label={t('Background model')}
          value={draft.intelligence.maintenanceModel}
          // One choice for every task a thread hands off; Advanced keeps a different one for a single task.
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
      <SettingsRow setting="intelligence.upkeepModel">
        <SettingsLabel
          title={t('Upkeep model')}
          help={t(
            'Cleans up memories, reviews tools and drafts themes, outside any thread. Default model is your model set’s default step and its login.',
          )}
        />
        <ModelChoice
          label={t('Upkeep model')}
          withoutThread
          value={upkeepChoice(draft.intelligence)}
          onChange={(upkeepModel) => onChange({ ...draft, intelligence: { ...draft.intelligence, upkeepModel } })}
        />
      </SettingsRow>
      <SettingsAdvanced>
        <SettingsRow setting="commitModel">
          <SettingsLabel
            title={t('Writing model')}
            help={t(
              'Writes commit messages and pull request titles and descriptions. Same as thread uses the thread’s model and account.',
            )}
          />
          <ModelChoice
            label={t('Writing model')}
            value={draft.commitModel}
            onChange={(commitModel) => onChange({ ...draft, commitModel })}
          />
        </SettingsRow>
        <SettingsRow setting="titleModel">
          <SettingsLabel
            title={t('Title model')}
            help={t(
              'Names threads. Same as thread uses the thread’s model and account; choose another to keep titles off a busy login.',
            )}
          />
          <ModelChoice
            label={t('Title model')}
            value={draft.titleModel}
            onChange={(titleModel) => onChange({ ...draft, titleModel })}
          />
        </SettingsRow>
        <SettingsRow setting="asideModel">
          <SettingsLabel
            title={t('Aside model')}
            help={t('Answers side questions about a thread. Same as thread uses the model chosen in that thread.')}
          />
          <ModelChoice
            label={t('Aside model')}
            value={draft.asideModel}
            onChange={(asideModel) => onChange({ ...draft, asideModel })}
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
  title: 'Background model' | 'Upkeep model' | 'Writing model'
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
