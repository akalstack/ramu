import { defaultWorkModel } from '@ramu/shared/providers/workModel'
import { Input } from '@/components/desktop-input'
import { ModelChoice } from './ModelChoice'
import { isGeneratedModelSet } from '@ramu/shared/providers/modelDefaults'
import { providerName } from '@ramu/shared/providers/providers'
import { SettingsField, SettingTitleHosts } from './SettingsScope'
import type { useSettingsScope } from './SettingsScope'
import { Button } from '@/components/desktop-button'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Plus, RotateCcw, Trash2 } from '@/icons'
import type { Dispatch, SetStateAction } from 'react'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable'
import type { ModelPreferences, ModelStep } from '@ramu/shared/types'
import { t } from '../i18n'
import { Dropdown } from '../Menu'
import { modelStepName } from '../models/ModelSets'
import { isDefaultStep, listedSteps } from '@ramu/shared/providers/presetOrder'
import { GHOST_BUTTON_CLASS, GHOST_ICON_BUTTON_CLASS, MAX_MODEL_SETS, MAX_SET_STEPS } from './constants'
import { ModelStepCard } from './ModelStepCard'

export function ModelSetsEditor({
  draft,
  setDraft,
  selected,
  setSelected,
  catalogs,
  busy,
  onRestore,
  onRefresh,
}: {
  draft: ModelPreferences
  setDraft: Dispatch<SetStateAction<ModelPreferences>>
  selected: string
  setSelected: (id: string) => void
  catalogs: ReturnType<typeof useSettingsScope>['catalogs']
  busy: boolean
  onRestore: () => void
  onRefresh: () => void
}) {
  const set = draft.sets.find((entry) => entry.id === selected) ?? draft.sets[0]!
  const automatic = isGeneratedModelSet(set)
  const models = catalogs.flatMap((catalog) => catalog.models)
  const updateSteps = (steps: ModelStep[]) =>
    setDraft((current) => {
      if (automatic) return current
      const next = {
        ...current,
        sets: current.sets.map((entry) => (entry.id === set.id ? { ...entry, steps } : entry)),
      }
      if (next.defaultSetId === set.id && !steps.some((step) => step.id === next.defaultStepId))
        next.defaultStepId = steps[0]!.id
      return next
    })
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const dropStep = (event: DragEndEvent) => {
    const from = set.steps.findIndex((step) => step.id === event.active.id),
      to = set.steps.findIndex((step) => step.id === event.over?.id)
    if (from >= 0 && to >= 0 && from !== to) updateSteps(arrayMove(set.steps, from, to))
  }
  const move = (index: number, delta: number) => {
    const steps = [...set.steps]
    const moved = steps.splice(index, 1)[0]!
    steps.splice(index + delta, 0, moved)
    updateSteps(steps)
  }
  return (
    <SettingsField path="$models">
      <div className="model-settings mt-2 [&_label]:flex [&_label]:flex-col [&_label]:gap-[5px] [&_label]:text-muted-foreground [&_label]:text-caption [&_label]:min-w-0 [&_.dropdown-trigger]:w-full [&_.dropdown-trigger]:text-foreground flex flex-col gap-4">
        <div>
          <SettingsGroupTitle>
            {t('Thread selection bar')}
            <SettingTitleHosts path="$models" />
          </SettingsGroupTitle>
          {(draft.defaultBarMode ?? 'model') === 'effort' ? (
            // Where the bar picks a model then its effort, new threads start on a model chosen the same way.
            <SettingsRow>
              <SettingsLabel
                title={t('Default model')}
                help={t('The model, effort and login a new thread starts on.')}
              />
              <ModelChoice
                label={t('Default model')}
                onlyModels
                value={defaultWorkModel(draft)}
                onChange={(choice) => {
                  if (choice && !('use' in choice)) setDraft({ ...draft, defaultModel: choice })
                }}
              />
            </SettingsRow>
          ) : (
            <>
              <SettingsRow>
                <SettingsLabel title={t('Default preset')} help={t('Used for new threads that have no choice yet.')} />
                <Dropdown
                  label={t('Default preset')}
                  value={draft.defaultSetId}
                  options={draft.sets.map((entry) => ({
                    value: entry.id,
                    label: entry.name || t('Unnamed preset'),
                  }))}
                  onChange={(id) => {
                    const entry = draft.sets.find((entry) => entry.id === id)!
                    const { defaultModel: _chosen, ...rest } = draft
                    setDraft({ ...rest, defaultSetId: id, defaultStepId: entry.steps[0]!.id })
                  }}
                  disabled={busy}
                />
              </SettingsRow>
              <SettingsRow>
                <SettingsLabel
                  title={t('Default model')}
                  help={t('The model in that preset a new thread starts on.')}
                />
                <Dropdown
                  label={t('Default model')}
                  value={draft.defaultStepId}
                  options={listedSteps(draft.sets.find((entry) => entry.id === draft.defaultSetId)!).map((step) => ({
                    value: step.id,
                    label: modelStepName(step, catalogs),
                  }))}
                  onChange={(id) => {
                    // Choosing a preset's model makes it the default again.
                    const { defaultModel: _chosen, ...rest } = draft
                    setDraft({ ...rest, defaultStepId: id })
                  }}
                  disabled={busy}
                />
              </SettingsRow>
            </>
          )}
          <SettingsRow>
            <SettingsLabel
              title={t('Model picker style')}
              help={`${t('Whether choosing a model starts from your presets or from every model. The effort is always under the list.')} ${t(
                'Applies to desktop and to phones without their own setting.',
              )}`}
            />
            <Dropdown
              label={t('Model picker style')}
              value={draft.defaultBarMode ?? 'model'}
              options={[
                { value: 'model', label: t('Presets') },
                { value: 'effort', label: t('Model, then effort') },
              ]}
              onChange={(mode) => setDraft({ ...draft, defaultBarMode: mode === 'effort' ? 'effort' : 'model' })}
              disabled={busy}
            />
          </SettingsRow>
          <SettingsRow>
            <SettingsLabel
              title={t('Phones and tablets')}
              help={t(
                'Applies to phones and tablets that use this computer. A phone with its own choice keeps it. Clear it on the phone to follow this one.',
              )}
            />
            <Dropdown
              label={t('Model picker style on phones and tablets')}
              value={draft.mobileBarMode ?? 'inherit'}
              options={[
                { value: 'inherit', label: t('Same as all devices') },
                { value: 'model', label: t('Presets') },
                { value: 'effort', label: t('Model, then effort') },
              ]}
              onChange={(mode) =>
                setDraft({
                  ...draft,
                  mobileBarMode: mode === 'inherit' ? undefined : mode === 'effort' ? 'effort' : 'model',
                })
              }
              disabled={busy}
            />
          </SettingsRow>
        </div>
        <div className="flex flex-col gap-3">
          <SettingsGroupTitle>{t('Model presets')}</SettingsGroupTitle>
          <p className="m-0 text-caption text-muted-foreground">
            {t('Create model and effort presets for the thread selection bar.')}
          </p>
          <div className="settings-set-toolbar [&_>_.dropdown-trigger]:flex-1 [&_>_.dropdown-trigger]:min-w-0 flex items-center gap-2">
            <Dropdown
              settingNavigation
              label={t('Edit model preset')}
              value={set.id}
              options={draft.sets.map((entry) => ({ value: entry.id, label: entry.name || t('Unnamed preset') }))}
              onChange={setSelected}
              disabled={busy}
            />
            <Button
              variant="ghost"
              className={GHOST_BUTTON_CLASS}
              disabled={busy || draft.sets.length >= MAX_MODEL_SETS}
              title={
                draft.sets.length >= MAX_MODEL_SETS
                  ? t('Up to {0} presets. Remove one to add another.', { 0: MAX_MODEL_SETS })
                  : undefined
              }
              onClick={() => {
                const id = crypto.randomUUID()
                const steps = [{ ...set.steps[0]!, id: crypto.randomUUID() }]
                setDraft({ ...draft, sets: [...draft.sets, { id, name: t('New preset'), steps }] })
                setSelected(id)
              }}
            >
              <Plus size={13} />
              {t('Add preset')}
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              className={GHOST_ICON_BUTTON_CLASS}
              title={
                automatic
                  ? t('The automatic preset follows your providers and cannot be removed.')
                  : draft.sets.length < 2
                    ? t('Add another preset before removing this one.')
                    : t('Remove preset')
              }
              aria-label={t('Remove model preset')}
              disabled={busy || automatic || draft.sets.length < 2}
              onClick={() => {
                const sets = draft.sets.filter((entry) => entry.id !== set.id)
                const fallback = sets[0]!
                setDraft({
                  ...draft,
                  sets,
                  defaultSetId: draft.defaultSetId === set.id ? fallback.id : draft.defaultSetId,
                  defaultStepId: draft.defaultSetId === set.id ? fallback.steps[0]!.id : draft.defaultStepId,
                })
                setSelected(fallback.id)
              }}
            >
              <Trash2 size={13} />
            </Button>
          </div>
          {automatic ? (
            <>
              <p className="text-muted-foreground text-caption">
                {t(
                  'Default updates automatically from active providers. Add a custom preset to edit model and effort choices.',
                )}
              </p>
              <ol className="settings-steps flex flex-col gap-2" aria-label={t('Models in the automatic preset')}>
                {listedSteps(set).map((step, index) => (
                  <li key={step.id} className="flex items-center gap-2 rounded-(--radius-s) bg-fill p-2.5">
                    <span className="text-muted-foreground text-caption">{index + 1}</span>
                    <span className="min-w-0 flex-1">{modelStepName(step, catalogs)}</span>
                    {isDefaultStep(draft, set.id, step.id) && (
                      <span className="text-muted-foreground text-caption">{t('Default')} ·</span>
                    )}
                    <span className="text-muted-foreground text-caption">{providerName(step.provider)}</span>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <>
              <label className="settings-set-name">
                {t('Preset name')}
                <Input
                  value={set.name}
                  maxLength={80}
                  disabled={busy}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      sets: draft.sets.map((entry) =>
                        entry.id === set.id ? { ...entry, name: event.target.value } : entry,
                      ),
                    })
                  }
                />
              </label>
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={dropStep}>
                <SortableContext items={set.steps.map((step) => step.id)} strategy={verticalListSortingStrategy}>
                  <div className="settings-steps flex flex-col gap-2">
                    {set.steps.map((step, index) => (
                      <ModelStepCard
                        key={step.id}
                        step={step}
                        index={index}
                        count={set.steps.length}
                        models={models}
                        catalogs={catalogs}
                        busy={busy}
                        onMove={(delta) => move(index, delta)}
                        onRemove={() => updateSteps(set.steps.filter((entry) => entry.id !== step.id))}
                        onUpdate={(next) =>
                          updateSteps(set.steps.map((entry) => (entry.id === next.id ? next : entry)))
                        }
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
              <div className="settings-set-footer [&_>_span]:ml-auto flex items-center gap-2">
                <Button
                  variant="ghost"
                  className={GHOST_BUTTON_CLASS}
                  disabled={busy || set.steps.length >= MAX_SET_STEPS}
                  onClick={() => updateSteps([...set.steps, { ...set.steps.at(-1)!, id: crypto.randomUUID() }])}
                >
                  <Plus size={13} />
                  {t('Add model')}
                </Button>
                <span className="muted text-muted-foreground small text-caption">
                  {t('{0} of {1} models', { 0: set.steps.length, 1: MAX_SET_STEPS })}
                </span>
              </div>
            </>
          )}
        </div>
        <div className="settings-maintenance flex items-center gap-2 pt-3 justify-between">
          <Button variant="ghost" className={GHOST_BUTTON_CLASS} disabled={busy} onClick={onRestore}>
            <RotateCcw size={13} />
            {t('Restore model presets')}
          </Button>
          <Button variant="ghost" className={GHOST_BUTTON_CLASS} disabled={busy} onClick={onRefresh}>
            {t('Refresh available models')}
          </Button>
        </div>
      </div>
    </SettingsField>
  )
}
