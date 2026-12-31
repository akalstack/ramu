import { useState, type ReactNode } from 'react'
import { isDefaultStep, listedSteps } from '@ramu/shared/providers/presetOrder'
import { Alert, View } from 'react-native'
import { limitChoiceOf, limitChoiceSwitches } from '@ramu/shared/chat/limitPolicy'
import { hasModels, modelListNotice } from '@ramu/shared/providers/hostCatalogs'
import { isGeneratedModelSet, recommendedSets } from '@ramu/shared/providers/modelDefaults'
import { isModelListed } from '@ramu/shared/providers/modelVisibility'
import { effortName, modelStepLabel, providerName } from '@ramu/shared/providers/providers'
import { defaultOrder, fallbackRowStates, noFallbackOf } from '@ramu/shared/providers/routing'
import { fallbackRowLine, isDuplicateRow, noFallbackText, withFreeLogin } from '@ramu/shared/providers/fallbackRows'
import { rowsNameLogins } from '@ramu/shared/settingsCompatibility'
import type {
  AgentProvider,
  FallbackStep,
  ModelPreferences,
  ProviderCatalog,
  ReasoningEffort,
  SwitchThreshold,
} from '@ramu/shared/types'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Plus, RotateCcw, Trash2 } from '../icons'
import { control, font, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useFollowing } from '../runtime/useFollowing'
import { useStore } from '../runtime/store'
import { correlationId } from '../runtime/correlationId'
import type { useHostSettings } from '../runtime/useHostSettings'
import {
  MAX_FALLBACKS,
  MAX_MODEL_SETS,
  MAX_SET_NAME,
  MAX_SET_STEPS,
  addModelSet,
  addSetStep,
  chooseDefaultSet,
  chooseDefaultStep,
  fallbackStepFor,
  moveItem,
  nextFallback,
  removeModelSet,
  removeSetStep,
  renameModelSet,
  setStepFor,
  withSetSteps,
  type PickedModel,
} from '../runtime/modelSets'
import { useAccountLabel } from '../runtime/accountNames'
import { useAccountLogins } from '../runtime/useAccountLogins'
import { useAccountUsage } from '../runtime/useAccountUsage'
import { resetTime } from './LimitMoves'
import { LoginRows } from './LoginPicker'
import { ChoiceRow, Hint, RowLabel } from './SettingRows'
import { SettingHighlight } from './SettingHighlight'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Card, Divider, IconButton, Row, SectionLabel, Sheet, T, TextField } from './ui'

type Host = ReturnType<typeof useHostSettings>
type Step = Pick<FallbackStep, 'provider' | 'model' | 'effort' | 'serviceTier'>

/**
 * Settings → Models on the phone, below the host's plain rows: the fallback order, ranked best first with Move up and
 * Move down, and the model sets the thread selection bar offers, each opened on a sheet to rename it and edit its steps.
 * Every change saves at once through the host's settings, as the desktop's editors save them.
 */
export function ModelSetSettings({ host, locked }: { host: Host; locked: boolean }) {
  const store = useStore()
  if (host.state.status !== 'ready') return null
  const known = new Set(host.state.settings.map((setting) => setting.path))
  const catalogs = store.catalogs[host.computerId] ?? []
  const missing = hasModels(catalogs) ? null : modelListNotice(store.modelLists?.[host.computerId]?.state ?? 'loading')
  const visible = store.appPreferences[host.computerId]?.visibleModels
  const models: PickedModel[] = catalogs.flatMap((catalog) =>
    catalog.models
      .filter((model) => !model.isLegacy && isModelListed(visible, { provider: catalog.provider, id: model.id }))
      .map((model) => ({ ...model, provider: catalog.provider })),
  )
  return (
    <>
      {known.has('fallback.order') ? (
        <FallbackOrder missing={missing} host={host} locked={locked} catalogs={catalogs} models={models} />
      ) : null}
      {known.has('$models') ? (
        <ModelSets missing={missing} host={host} locked={locked} catalogs={catalogs} models={models} />
      ) : null}
    </>
  )
}

/** Models ranked best first: threads use the highest one with room. */
function FallbackOrder({
  host,
  locked,
  missing,
  catalogs,
  models,
}: {
  host: Host
  locked: boolean
  /** Why the host's models are not there to choose from; null once they are. */
  missing: string | null
  catalogs: ProviderCatalog[]
  models: PickedModel[]
}) {
  const say = useSay()
  const [editing, setEditing] = useState<string | null>(null)
  const chain = (host.read('fallback.order') as FallbackStep[] | undefined) ?? defaultOrder(catalogs)
  // Only "Switch to another model" uses the order.
  const off = !limitChoiceSwitches(
    limitChoiceOf({
      defaultAutoFallback: host.read('defaultAutoFallback') === true,
      fallback: { autoResume: host.read('fallback.autoResume') as boolean | undefined },
    }),
  )
  const disabled = locked || off
  const save = (order: FallbackStep[]) => host.set('fallback.order', order)
  const step = chain.find((entry) => entry.id === editing)
  const store = useStore()
  const computerId = host.computerId
  const config = store.appPreferences[computerId]?.providerBinaries
  // A host from before rows named a login would drop the choice, so it is not offered there.
  const accounts = rowsNameLogins(
    host.state.status === 'ready' ? host.state.settings.find((s) => s.path === 'fallback.order')?.schema : undefined,
  )
  const logins = useAccountLogins([computerId])[computerId] ?? {}
  const usage = useAccountUsage(computerId)
  const label = useAccountLabel(computerId, 'picker')
  // The checks a switch makes at a limit, on what the computer last said of its logins and usage.
  const states = catalogs.length
    ? fallbackRowStates(chain, {
        usage,
        logins,
        configuration: config,
        catalogs,
        switchAt: (host.read('fallback.switchAt') as SwitchThreshold | undefined) ?? null,
      })
    : null
  // A login's kind is not known until the computer has said.
  const settled = Object.keys(logins).length > 0 || !chain.some((entry) => entry.accountId)
  const none = states && settled && !disabled ? noFallbackOf(states) : null
  const detailOf = (entry: FallbackStep, index: number) => {
    const row = states?.[index]
    const login =
      entry.accountId && row?.state !== 'off'
        ? label(entry.provider, entry.accountId, logins[entry.provider]?.[entry.accountId])
        : null
    // The row has one line, so it says only that it is skipped; its sheet says why.
    const line = row && fallbackRowLine(row, row.state === 'limited' && row.until ? resetTime(row.until) : null)
    return [providerName(entry.provider), login, line && say(line.text, line.values)].filter(Boolean).join(' · ')
  }
  const replace = (next: FallbackStep) => {
    const free = withFreeLogin(chain, next, config)
    if (free) save(chain.map((entry) => (entry.id === free.id ? free : entry)))
    else Alert.alert(say('Model'), say('This model is already listed with every login.'))
  }
  const added = nextFallback(chain, models, 'next', config)
  const add = () => {
    if (added) save([...chain, { ...added, id: correlationId() }])
  }
  return (
    <SettingHighlight title="Fallback order">
      <SectionLabel>{say('Fallback order')}</SectionLabel>
      <Hint>
        {say(
          'Put your best model first. Threads use the highest model with room, move down when it runs out, and move back up once a higher one has room again.',
        )}
      </Hint>
      {none ? (
        <View style={{ paddingHorizontal: space.l, paddingTop: space.s, gap: space.s, alignItems: 'flex-start' }}>
          <T size={font.caption} tone="need">
            {`${say(noFallbackText(none))} ${say('A thread at its limit waits for the reset.')}`}
          </T>
          {added ? <Button kind="secondary" size="sm" title={say('Add a model')} onPress={add} /> : null}
        </View>
      ) : null}
      <Card style={{ marginHorizontal: space.l, marginTop: space.s }}>
        {chain.map((entry, index) => (
          <View key={entry.id}>
            {index ? <Divider inset={space.l} /> : null}
            <OrderedRow
              index={index}
              count={chain.length}
              label={modelStepLabel(entry, catalogs)}
              detail={detailOf(entry, index)}
              disabled={disabled}
              labels={{
                open: say('Model {0}', { 0: index + 1 }),
                up: say('Move fallback {0} up', { 0: index + 1 }),
                down: say('Move fallback {0} down', { 0: index + 1 }),
                remove: say('Remove fallback {0}', { 0: index + 1 }),
              }}
              canRemove
              onOpen={() => setEditing(entry.id)}
              onMove={(delta) => save(moveItem(chain, index, delta))}
              onRemove={() => save(chain.filter((other) => other.id !== entry.id))}
            />
          </View>
        ))}
        {chain.length ? <Divider inset={space.l} /> : null}
        <AddRow
          title={say('Add fallback')}
          help={
            chain.length >= MAX_FALLBACKS
              ? say('Up to {0} fallbacks. Remove one to add another.', { 0: MAX_FALLBACKS })
              : undefined
          }
          disabled={disabled || !added}
          onPress={add}
        />
      </Card>
      {!none && chain.length < 2 ? (
        <Hint>{say('Add at least two models. With one, the thread waits at the limit.')}</Hint>
      ) : null}
      <Sheet
        open={!!step}
        onClose={() => setEditing(null)}
        title={step ? say('Model {0}', { 0: chain.indexOf(step) + 1 }) : undefined}
      >
        {step ? (
          <StepChoices
            missing={missing}
            step={step}
            catalogs={catalogs}
            models={models}
            withSpeed
            onChange={(model, effort, serviceTier) =>
              replace({ ...fallbackStepFor(model, step.id, { ...step, serviceTier }), effort })
            }
          >
            {accounts ? (
              <LoginRows
                computerId={computerId}
                provider={step.provider}
                model={step.model}
                accountId={step.accountId}
                onChange={(accountId) => {
                  const { accountId: _account, ...unnamed } = step
                  replace(accountId ? { ...unnamed, accountId } : unnamed)
                }}
                taken={(accountId) => isDuplicateRow(chain, { ...step, accountId })}
                disabled={disabled}
              />
            ) : null}
          </StepChoices>
        ) : null}
      </Sheet>
    </SettingHighlight>
  )
}

/** The model sets: the default set and step new threads start on, then each set, opened on its own sheet. */
function ModelSets({
  host,
  locked,
  missing,
  catalogs,
  models,
}: {
  host: Host
  locked: boolean
  /** Why the host's models are not there to choose from; null once they are. */
  missing: string | null
  catalogs: ProviderCatalog[]
  models: PickedModel[]
}) {
  const say = useSay()
  const { c } = useTheme()
  const [open, setOpen] = useState<string | null>(null)
  // A host that has never saved model sets uses the recommended ones; the first change stores them.
  const saved = host.read('$models') as ModelPreferences | null | undefined
  const value = saved ?? recommendedSets(catalogs)
  const save = (next: ModelPreferences) => {
    if (next !== value) host.set('$models', next)
  }
  const defaultSet = value.sets.find((set) => set.id === value.defaultSetId) ?? value.sets[0]
  const bySteps = (host.read('$models.defaultBarMode') ?? value.defaultBarMode ?? 'model') !== 'effort'
  const set = value.sets.find((entry) => entry.id === open)
  // A stand-in made without the host's own models must not be stored as its sets.
  if (!saved && missing) return <Hint>{say(missing)}</Hint>
  // A set removed elsewhere closes its sheet for good, so restoring it does not open the sheet by itself.
  if (open && !set) setOpen(null)
  return (
    <SettingHighlight title="Model sets">
      {bySteps && defaultSet ? (
        <>
          <SectionLabel>{say('Thread selection bar')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            <ChoiceRow
              title={say('Default set')}
              help={say('Used for new threads that have no choice yet.')}
              value={value.defaultSetId}
              options={value.sets.map((entry) => ({ value: entry.id, label: entry.name || say('Unnamed set') }))}
              disabled={locked}
              onChange={(id) => save(chooseDefaultSet(value, String(id)))}
            />
            <Divider inset={space.l} />
            <ChoiceRow
              title={say('Default step')}
              help={say('The step a new thread starts on.')}
              value={value.defaultStepId}
              options={listedSteps(defaultSet).map((step) => ({
                value: step.id,
                label: modelStepLabel(step, catalogs),
              }))}
              disabled={locked}
              onChange={(id) => save(chooseDefaultStep(value, String(id)))}
            />
          </Card>
        </>
      ) : null}
      <SectionLabel>{say('Model sets')}</SectionLabel>
      <Hint>{say('Create model and effort presets for the thread selection bar.')}</Hint>
      <Card style={{ marginHorizontal: space.l, marginTop: space.s }}>
        {value.sets.map((entry, index) => (
          <View key={entry.id}>
            {index ? <Divider inset={space.l} /> : null}
            <Row
              accessibilityLabel={`${entry.name || say('Unnamed set')}, ${say('{0} steps', { 0: entry.steps.length })}`}
              style={{ paddingVertical: space.m }}
              onPress={() => setOpen(entry.id)}
            >
              <RowLabel
                title={entry.name || say('Unnamed set')}
                help={
                  isGeneratedModelSet(entry)
                    ? say('Updates automatically from active providers')
                    : say('{0} steps', { 0: entry.steps.length })
                }
              />
              <ChevronRight size={16} color={c.text2} />
            </Row>
          </View>
        ))}
        <Divider inset={space.l} />
        <AddRow
          title={say('Add set')}
          help={
            value.sets.length >= MAX_MODEL_SETS
              ? say('Up to {0} sets. Remove one to add another.', { 0: MAX_MODEL_SETS })
              : undefined
          }
          disabled={locked || value.sets.length >= MAX_MODEL_SETS}
          onPress={() => {
            const id = correlationId()
            const next = addModelSet(
              value,
              defaultSet?.id ?? '',
              { set: id, step: correlationId() },
              say('New set').slice(0, MAX_SET_NAME),
            )
            save(next)
            if (next !== value) setOpen(id)
          }}
        />
      </Card>
      <Card style={{ marginHorizontal: space.l, marginTop: space.l }}>
        <Row
          accessibilityRole="button"
          disabled={locked}
          style={{ paddingVertical: space.m, opacity: locked ? control.disabledOpacity : 1 }}
          onPress={() => {
            if (missing) return Alert.alert(say('Restore model sets'), say(missing))
            Alert.alert(
              say('Reset {0} to defaults?', { 0: say('Model sets') }),
              say('Your model sets are replaced by the ones Ramu recommends for your providers.'),
              [
                { text: say('Cancel'), style: 'cancel' },
                { text: say('Reset'), style: 'destructive', onPress: () => save(recommendedSets(catalogs)) },
              ],
            )
          }}
        >
          <RowLabel title={say('Restore model sets')} />
          <RotateCcw size={16} color={c.text2} />
        </Row>
      </Card>
      <Sheet open={!!set} onClose={() => setOpen(null)} title={set?.name || say('Unnamed set')}>
        {set ? (
          <SetEditor
            missing={missing}
            key={set.id}
            value={value}
            setId={set.id}
            computerId={host.computerId}
            catalogs={catalogs}
            models={models}
            locked={locked}
            save={save}
            onRemoved={() => setOpen(null)}
          />
        ) : null}
      </Sheet>
    </SettingHighlight>
  )
}

/** One set on its sheet: its name and steps, or, for the automatic set, the steps it follows. */
function SetEditor({
  value,
  setId,
  computerId,
  missing,
  catalogs,
  models,
  locked,
  save,
  onRemoved,
}: {
  value: ModelPreferences
  setId: string
  computerId: string
  /** Why the host's models are not there to choose from; null once they are. */
  missing: string | null
  catalogs: ProviderCatalog[]
  models: PickedModel[]
  locked: boolean
  save: (next: ModelPreferences) => void
  onRemoved: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const set = value.sets.find((entry) => entry.id === setId)!
  const automatic = isGeneratedModelSet(set)
  const [name, setName] = useFollowing(set.name)
  const [editing, setEditing] = useState<string | null>(null)
  const step = set.steps.find((entry) => entry.id === editing)
  const replaceStep = (next: (typeof set.steps)[number]) =>
    save(
      withSetSteps(
        value,
        setId,
        set.steps.map((entry) => (entry.id === next.id ? next : entry)),
      ),
    )
  const rename = () => {
    const next = renameModelSet(value, setId, name)
    if (next && name.trim() !== set.name) save(next)
    else setName(set.name)
  }
  if (step)
    return (
      <>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.s }}>
          <IconButton icon={ChevronLeft} label={say('Back')} onPress={() => setEditing(null)} />
          <T weight="600" style={{ flex: 1 }}>
            {say('Step {0}', { 0: set.steps.indexOf(step) + 1 })}
          </T>
        </View>
        <StepChoices
          missing={missing}
          step={step}
          catalogs={catalogs}
          models={models}
          onChange={(model, effort) => replaceStep(setStepFor(model, step, catalogs, effort))}
        >
          <LoginRows
            computerId={computerId}
            provider={step.provider}
            model={step.model}
            accountId={step.accountId}
            onChange={(accountId) => {
              const { accountId: _account, ...unnamed } = step
              replaceStep(accountId ? { ...unnamed, accountId } : unnamed)
            }}
            disabled={locked}
          />
        </StepChoices>
      </>
    )
  if (automatic)
    return (
      <SheetGroup
        footer={say(
          'Default updates automatically from active providers. Add a custom set to edit model and effort choices.',
        )}
      >
        {listedSteps(set).map((entry, index) => (
          <SheetOption
            key={entry.id}
            title={`${index + 1}. ${modelStepLabel(entry, catalogs)}`}
            help={[isDefaultStep(value, set.id, entry.id) && say('Default'), providerName(entry.provider)]
              .filter(Boolean)
              .join(' · ')}
          />
        ))}
      </SheetGroup>
    )
  return (
    <View style={{ gap: space.m }}>
      <View style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
        <TextField
          label={say('Set name')}
          value={name}
          maxLength={MAX_SET_NAME}
          disabled={locked}
          returnKeyType="done"
          onChangeText={setName}
          onBlur={rename}
          onSubmitEditing={rename}
          error={name.trim() ? null : say('Name the set.')}
        />
      </View>
      <Card style={{ marginHorizontal: space.l }}>
        {set.steps.map((entry, index) => (
          <View key={entry.id}>
            {index ? <Divider inset={space.l} /> : null}
            <OrderedRow
              index={index}
              count={set.steps.length}
              label={modelStepLabel(entry, catalogs)}
              detail={providerName(entry.provider)}
              disabled={locked}
              labels={{
                open: say('Step {0} model', { 0: index + 1 }),
                up: say('Move step {0} up', { 0: index + 1 }),
                down: say('Move step {0} down', { 0: index + 1 }),
                remove: say('Remove step {0}', { 0: index + 1 }),
              }}
              canRemove={set.steps.length > 1}
              onOpen={() => setEditing(entry.id)}
              onMove={(delta) => save(withSetSteps(value, setId, moveItem(set.steps, index, delta)))}
              onRemove={() => save(removeSetStep(value, setId, entry.id))}
            />
          </View>
        ))}
        <Divider inset={space.l} />
        <AddRow
          title={say('Add step')}
          help={say('{0} steps · up to {1}', { 0: set.steps.length, 1: MAX_SET_STEPS })}
          disabled={locked || set.steps.length >= MAX_SET_STEPS}
          onPress={() => save(addSetStep(value, setId, correlationId()))}
        />
      </Card>
      <Card style={{ marginHorizontal: space.l }}>
        <Row
          accessibilityRole="button"
          disabled={locked || value.sets.length < 2}
          style={{ paddingVertical: space.m, opacity: locked || value.sets.length < 2 ? control.disabledOpacity : 1 }}
          onPress={() =>
            Alert.alert(say('Remove model set'), set.name, [
              { text: say('Cancel'), style: 'cancel' },
              {
                text: say('Remove'),
                style: 'destructive',
                onPress: () => {
                  save(removeModelSet(value, setId))
                  onRemoved()
                },
              },
            ])
          }
        >
          <RowLabel
            title={say('Remove set')}
            help={value.sets.length < 2 ? say('Add another set before removing this one.') : undefined}
          />
          <Trash2 size={16} color={c.bad} />
        </Row>
      </Card>
    </View>
  )
}

/**
 * A numbered entry of an ordered list: the row opens it, and Move up, Move down and Remove sit beside the row rather than
 * inside it, so each is its own target for touch and VoiceOver.
 */
function OrderedRow({
  index,
  count,
  label,
  detail,
  disabled,
  labels,
  canRemove,
  onOpen,
  onMove,
  onRemove,
}: {
  index: number
  count: number
  label: string
  detail: string
  disabled: boolean
  labels: { open: string; up: string; down: string; remove: string }
  canRemove: boolean
  onOpen: () => void
  onMove: (delta: number) => void
  onRemove: () => void
}) {
  return (
    <Row
      accessibilityLabel={`${labels.open}, ${label}`}
      disabled={disabled}
      style={{ paddingVertical: space.m, opacity: disabled ? control.disabledOpacity : 1 }}
      action={
        <>
          <IconButton icon={ArrowUp} label={labels.up} disabled={disabled || index === 0} onPress={() => onMove(-1)} />
          <IconButton
            icon={ArrowDown}
            label={labels.down}
            disabled={disabled || index === count - 1}
            onPress={() => onMove(1)}
          />
          <IconButton icon={Trash2} label={labels.remove} disabled={disabled || !canRemove} onPress={onRemove} />
        </>
      }
      onPress={onOpen}
    >
      <T size={font.caption} tone="text2" style={{ width: 18, textAlign: 'center' }}>
        {index + 1}
      </T>
      <View style={{ flex: 1, gap: 2 }}>
        <T numberOfLines={2}>{label}</T>
        <T size={font.caption} tone="text2" numberOfLines={1}>
          {detail}
        </T>
      </View>
    </Row>
  )
}

function AddRow({
  title,
  help,
  disabled,
  onPress,
}: {
  title: string
  help?: string
  disabled: boolean
  onPress: () => void
}) {
  const { c } = useTheme()
  return (
    <Row
      accessibilityRole="button"
      accessibilityHint={help}
      disabled={disabled}
      style={{ paddingVertical: space.m, opacity: disabled ? control.disabledOpacity : 1 }}
      onPress={onPress}
    >
      <Plus size={16} color={c.accent} />
      <View style={{ flex: 1, gap: 2 }}>
        <T tone="accent">{title}</T>
        {help ? (
          <T size={font.caption} tone="text2">
            {help}
          </T>
        ) : null}
      </View>
    </Row>
  )
}

/**
 * A step's model, effort and (for a fallback on a model with a fast tier) speed, as choices on the sheet it is open in.
 * Choosing the model lists every model kept visible, grouped by provider, one level down in the same sheet.
 */
function StepChoices({
  step,
  missing,
  catalogs,
  models,
  withSpeed,
  onChange,
  children,
}: {
  /** More choices below the model's own, hidden while the model itself is being chosen. */
  children?: ReactNode
  step: Step
  /** Why the host's models are not there to choose from; null once they are. */
  missing: string | null
  catalogs: ProviderCatalog[]
  models: PickedModel[]
  withSpeed?: boolean
  onChange: (model: PickedModel, effort: ReasoningEffort | null, serviceTier: 'standard' | 'fast') => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const [choosing, setChoosing] = useState(false)
  const all = catalogs.flatMap((catalog) => catalog.models.map((model) => ({ ...model, provider: catalog.provider })))
  const model =
    all.find(
      (entry) => entry.provider === step.provider && (entry.id === step.model || (!step.model && entry.isDefault)),
    ) ?? null
  const tier = step.serviceTier ?? 'standard'
  const fast = !!model?.serviceTiers?.some((entry) => entry === 'fast' || entry === 'priority')
  if (choosing || !model) {
    const providers = [...new Set(models.map((entry) => entry.provider))] as AgentProvider[]
    return (
      <>
        {providers.map((provider) => (
          <SheetGroup key={provider} title={providerName(provider)}>
            {models
              .filter((entry) => entry.provider === provider)
              .map((entry) => (
                <SheetOption
                  key={entry.id}
                  title={modelStepLabel({ provider, model: entry.id, effort: null }, catalogs)}
                  selected={entry.provider === step.provider && entry.id === step.model}
                  onPress={() => {
                    setChoosing(false)
                    const effort =
                      step.effort && entry.efforts.includes(step.effort) ? step.effort : entry.defaultEffort
                    onChange(entry, effort, tier)
                  }}
                />
              ))}
          </SheetGroup>
        ))}
        {!providers.length ? <Hint>{say(missing ?? 'No matching models')}</Hint> : null}
      </>
    )
  }
  return (
    <>
      <SheetGroup>
        <SheetOption
          title={say('Model')}
          help={modelStepLabel({ provider: step.provider, model: step.model, effort: null }, catalogs)}
          trailing={<ChevronRight size={16} color={c.text2} />}
          onPress={() => setChoosing(true)}
        />
      </SheetGroup>
      {model.efforts.length ? (
        <SheetGroup title={say('Effort')}>
          {model.efforts.map((effort) => (
            <SheetOption
              key={effort}
              title={say(effortName(effort))}
              selected={(step.effort ?? model.defaultEffort) === effort}
              onPress={() => onChange(model, effort, tier)}
            />
          ))}
        </SheetGroup>
      ) : null}
      {withSpeed && fast ? (
        <SheetGroup title={say('Speed')}>
          {(['standard', 'fast'] as const).map((entry) => (
            <SheetOption
              key={entry}
              title={say(entry === 'fast' ? 'Fast' : 'Standard')}
              selected={tier === entry}
              onPress={() => onChange(model, step.effort, entry)}
            />
          ))}
        </SheetGroup>
      ) : null}
      {children}
    </>
  )
}
