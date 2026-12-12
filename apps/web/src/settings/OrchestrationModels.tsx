import { useMemo, useState } from 'react'
import { isModelListed } from '@ramu/shared/providers/modelVisibility'
import { modelLabel, modelSearchText } from '@ramu/shared/providers/modelLabel'
import { providerName } from '@ramu/shared/providers/providers'
import { matchesWords } from '@ramu/shared/search/matchWords'
import { MODEL_TIER_NOTES, cheaperModelsOnly, modelSize, orchestrationKey } from '@ramu/shared/startedThreads'
import type { AppPreferences, StartedThreadRules } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { t } from '../i18n'
import { useModelSets } from '../models/ModelSets'
import { SearchInput } from '../SearchInput'
import { usePaged } from './cards'

/**
 * Models Ramu may pick: which of the models listed in Providers Ramu may pick by itself for the threads agents start.
 * It only narrows Providers' list, so a model hidden there never shows here; a model an agent or the person names is
 * not filtered by it.
 */
export function OrchestrationModels({
  draft,
  rules,
  set,
}: {
  draft: AppPreferences
  rules: StartedThreadRules
  set: (patch: Partial<StartedThreadRules>) => void
}) {
  const { catalogs } = useModelSets()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const models = useMemo(
    () =>
      catalogs
        .filter((catalog) => !catalog.error)
        .flatMap((catalog) => catalog.models)
        .filter((model) => !model.isLegacy && isModelListed(draft.visibleModels, model)),
    [catalogs, draft.visibleModels],
  )
  const excluded = new Set(rules.excludedModels)
  const count = models.filter((model) => !excluded.has(orchestrationKey(model))).length
  const matches = useMemo(() => models.filter((model) => matchesWords(modelSearchText(model), query)), [models, query])
  const paged = usePaged(matches, 60, query)
  if (!models.length) return null
  const toggle = (key: string, on: boolean) =>
    set({ excludedModels: on ? rules.excludedModels.filter((entry) => entry !== key) : [...rules.excludedModels, key] })
  const summary = t('{0} of {1} models Ramu may pick', { 0: count, 1: models.length })
  return (
    <>
      <SettingsRow setting="startedThreads.excludedModels">
        <SettingsLabel
          title={t('Models Ramu may pick')}
          help={`${summary}. ${t('Ramu picks only from these when an agent starts a thread without naming a model.')}`}
        />
        <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>
          {t('Choose models')}
        </Button>
      </SettingsRow>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[calc(100vh-48px)] flex-col">
          <DialogHeader>
            <DialogTitle>{t('Models Ramu may pick')}</DialogTitle>
            <DialogDescription>
              {t(
                'When an agent starts a thread without naming a model, Ramu sizes one to the task from the checked models only. Models you turn off in Providers never appear here. A model an agent or you name is still used.',
              )}
            </DialogDescription>
          </DialogHeader>
          <SearchInput
            aria-label={t('Search models')}
            placeholder={t('Search models…')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => setQuery('')}
          />
          <div className="flex items-center gap-2">
            <span className="flex-1 text-caption text-muted-foreground" role="status">
              {summary}
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={() => set({ excludedModels: [] })}>
              {t('All')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => set({ excludedModels: cheaperModelsOnly(models) })}
            >
              {t('Only cheaper models')}
            </Button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
            {paged.shown.map((model, index) => {
              const key = orchestrationKey(model)
              const first = index === 0 || paged.shown[index - 1]!.provider !== model.provider
              return (
                <div key={key} className="flex flex-col">
                  {first && (
                    <span className="px-2 pt-2 pb-1 text-caption font-medium text-muted-foreground">
                      {providerName(model.provider)}
                    </span>
                  )}
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-(--radius-s) p-[6px_8px] hover:bg-hover">
                    <Checkbox checked={!excluded.has(key)} onCheckedChange={(on) => toggle(key, on === true)} />
                    <span className="min-w-0 flex-1 truncate text-control">{modelLabel(model).name}</span>
                    <span className="shrink-0 text-caption text-muted-foreground">
                      {t(MODEL_TIER_NOTES[modelSize(model)])}
                    </span>
                  </label>
                </div>
              )
            })}
            {!matches.length && (
              <p className="m-0 p-3 text-center text-caption text-muted-foreground">{t('No matching models')}</p>
            )}
            {paged.more}
          </div>
          <div className="flex justify-end">
            <Button type="button" onClick={() => setOpen(false)}>
              {t('Done')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
