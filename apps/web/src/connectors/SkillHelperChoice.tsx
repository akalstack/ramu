import { useEffect, useState } from 'react'
import type { AgentModel, ReasoningEffort, SkillHelper } from '@ramu/shared/types'
import { effortName } from '@ramu/shared/providers/providers'
import { findModelByHandle, modelHandle } from '@ramu/shared/chat/modelChoice'
import { skillHelperEfforts, skillHelperLabel } from '@ramu/shared/chat/skillHelper'
import { Combobox } from '@/components/combobox'
import { Checkbox } from '@/components/desktop-checkbox'
import { Dropdown } from '../Menu'
import { modelOption } from '../models/modelOptions'
import { useHost } from '../workspace/HostProvider'
import { t, useLanguage } from '../i18n'

const INHERIT = ''

/** This host's current models, for picking the one a skill runs on as a helper. */
export function useHostModels(): AgentModel[] {
  const { invoke } = useHost()
  const [models, setModels] = useState<AgentModel[]>([])
  useEffect(() => {
    let alive = true
    invoke('agent.catalog').then(
      (catalogs) => {
        if (alive)
          setModels(
            catalogs
              .filter((catalog) => !catalog.error)
              .flatMap((catalog) => catalog.models.filter((model) => !model.isLegacy)),
          )
      },
      () => {},
    )
    return () => {
      alive = false
    }
  }, [invoke])
  return models
}

/** Only how a skill runs as a helper, without the rest of the skill. */
export const helperFields = ({ model, effort, readOnly }: SkillHelper): SkillHelper => ({
  ...(model ? { model } : {}),
  ...(effort ? { effort } : {}),
  ...(readOnly ? { readOnly } : {}),
})

/** What a skill's row says about how it runs as a helper: its model and effort, and whether it only reads. */
export function skillHelperSummary(helper: SkillHelper, models: readonly AgentModel[]): string {
  return [skillHelperLabel(helper, models, t), helper.readOnly ? t('Read-only helper') : ''].filter(Boolean).join(' · ')
}

/**
 * How a skill runs when a message names it with @ and its name: a model and effort, each following the asking thread
 * when left on Inherit, and whether the helper only reads. Each change saves at once, as the skill's other choices do.
 */
export function SkillHelperChoice({
  value,
  models,
  disabled,
  onChange,
}: {
  value: SkillHelper
  models: readonly AgentModel[]
  disabled?: boolean
  onChange: (value: SkillHelper) => void
}) {
  useLanguage()
  const chosen = value.model ? findModelByHandle(models, value.model) : undefined
  const efforts = skillHelperEfforts(value.model, models)
  const without = <K extends keyof SkillHelper>(key: K): SkillHelper => {
    const { [key]: _dropped, ...rest } = value
    return rest
  }
  return (
    <fieldset
      className="m-0 flex min-w-0 flex-col gap-2.5 rounded-(--radius-s) border-0 bg-fill px-3 py-2.5"
      disabled={disabled}
    >
      <legend className="sr-only">{t('As a helper')}</legend>
      <span className="flex flex-col gap-0.5">
        <span className="text-control text-foreground">{t('As a helper')}</span>
        <span className="text-caption text-muted-foreground">
          {t('Writing @ and this skill’s name runs it as a helper. Inherit follows the thread that asks.')}
        </span>
      </span>
      <div className="flex min-w-0 items-center justify-between gap-3">
        <span className="text-control text-foreground">{t('Model')}</span>
        <Combobox
          label={t('Model')}
          value={chosen ? modelHandle(chosen) : (value.model ?? INHERIT)}
          disabled={disabled}
          searchPlaceholder={t('Search models')}
          emptyText={t('No matching models')}
          className="max-w-[60%] min-w-40"
          options={[
            { value: INHERIT, label: t('Inherit') },
            ...(value.model && !chosen ? [{ value: value.model, label: value.model }] : []),
            ...models.map((model) => modelOption(model, modelHandle(model))),
          ]}
          onChange={(model) => {
            const rest = without('model')
            const next = model === INHERIT ? rest : { ...rest, model }
            // An effort the new model doesn't take goes back to following the thread.
            onChange(
              next.effort && !skillHelperEfforts(next.model, models).includes(next.effort)
                ? (({ effort: _effort, ...kept }) => kept)(next)
                : next,
            )
          }}
        />
      </div>
      <div className="flex min-w-0 items-center justify-between gap-3">
        <span className="text-control text-foreground">{t('Effort')}</span>
        <Dropdown
          label={t('Effort')}
          value={value.effort ?? INHERIT}
          disabled={disabled}
          className="max-w-[60%] min-w-40 !bg-background"
          options={[
            { value: INHERIT, label: t('Inherit') },
            ...efforts.map((effort) => ({ value: effort, label: t(effortName(effort)) })),
          ]}
          onChange={(effort) =>
            onChange(effort === INHERIT ? without('effort') : { ...value, effort: effort as ReasoningEffort })
          }
        />
      </div>
      <label className="flex items-start gap-2 text-control">
        <Checkbox
          checked={!!value.readOnly}
          disabled={disabled}
          onCheckedChange={(checked) => onChange(checked === true ? { ...value, readOnly: true } : without('readOnly'))}
        />
        <span className="flex flex-col gap-0.5">
          {t('Only reads')}
          <span className="text-caption text-muted-foreground">
            {t('The helper reads the thread’s checkout and changes nothing.')}
          </span>
        </span>
      </label>
    </fieldset>
  )
}
