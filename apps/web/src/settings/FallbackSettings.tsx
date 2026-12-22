import { DragHandle } from '@/components/drag-handle'
import { SettingsField, SettingsScopeContext, SettingTitleHosts, useSettingsInvoke } from './SettingsScope'
import { useSettingsField } from './settingsField'
import { notifyError } from '../chat/Notifications'
import { rowsNameLogins } from '@ramu/shared/settingsCompatibility'
import {
  MAX_FALLBACKS,
  fallbackRowLine,
  isDuplicateRow,
  nextFallbackRow,
  noFallbackText,
  withFreeLogin,
} from '@ramu/shared/providers/fallbackRows'
import { LoginPicker } from '../models/LoginPicker'
import { SettingsGroupTitle, SettingsRow, SettingsTitle } from '@/components/settings-row'
import { limitChoiceOf, limitChoiceSwitches } from '@ramu/shared/chat/limitPolicy'
import { isModelListed } from '@ramu/shared/providers/modelVisibility'
import { t, useLanguage } from '../i18n'
import { Button } from '@/components/desktop-button'
import { Switch } from '@/components/ui/switch'
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from '@/icons'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useContext, useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import type {
  AdvisorPreferences,
  PullRequestReviewPreferences,
  AgentModel,
  AgentProvider,
  AppPreferences,
  FallbackStep,
  SwitchThreshold,
  UsageReading,
} from '@ramu/shared/types'
import { useAppSettings } from './AppSettings'
import { Dropdown } from '../Menu'
import { effortDisplayName, useModelSets } from '../models/ModelSets'
import { missingModelOption, modelOption } from '../models/modelOptions'
import { Combobox } from '@/components/combobox'
import { useModelLimits } from './modelLimits'
import { limitLines, usageTone, useAccountLogins, useAccountUsage, useUsage } from './Usage'
import { usageLeftPercent } from '@ramu/shared/usage/presentation'
import { defaultOrder, fallbackRowStates, noFallbackOf, type FallbackRowState } from '@ramu/shared/providers/routing'
import { resumeTime } from '../models/limitCopy'
import { useHost } from '../workspace/HostProvider'

const newId = () => crypto.randomUUID()

function stepFor(model: AgentModel, previous?: FallbackStep | null): FallbackStep {
  return {
    id: previous?.id ?? newId(),
    // Another provider's login is not this one's.
    ...(previous?.accountId && previous.provider === model.provider ? { accountId: previous.accountId } : {}),
    provider: model.provider,
    model: model.id,
    effort: previous?.effort && model.efforts.includes(previous.effort) ? previous.effort : model.defaultEffort,
    serviceTier: model.serviceTiers?.some((tier) => tier === 'fast' || tier === 'priority')
      ? (previous?.serviceTier ?? 'standard')
      : 'standard',
  }
}

function UsageHint({ provider, model, usage }: { provider: AgentProvider; model: string; usage: UsageReading[] }) {
  useLanguage()
  const own = usage.filter((reading) => reading.provider === provider)
  const peak = useModelLimits().model(own, provider, model)
  // One width for every row, reading or not, so "Limited" does not narrow its row's pickers beside a "64%".
  return (
    <span
      className={`fallback-usage [&.warn]:text-need [&.bad]:text-bad w-16 flex-none truncate text-right text-caption tabular-nums text-muted-foreground ${peak ? usageTone(peak) : ''}`}
      title={peak ? limitLines(own) : undefined}
    >
      {peak ? (peak.status === 'limited' ? t('Limited') : `${usageLeftPercent(peak) ?? 0}%`) : ''}
    </span>
  )
}

/** Model, effort and (for Codex) speed for one step, built from the installed providers' catalogues. */
function StepPicker({
  label,
  step,
  onChange,
  disabled,
}: {
  label: string
  step: FallbackStep | null
  onChange: (step: FallbackStep) => void
  disabled?: boolean
}) {
  useLanguage()
  const { catalogs } = useModelSets()
  const models = catalogs.flatMap((catalog) => catalog.models)
  const model = step
    ? models.find(
        (entry) => entry.provider === step.provider && (entry.id === step.model || (!step.model && entry.isDefault)),
      )
    : undefined
  // No step yet leaves the picker empty, showing its placeholder.
  const key = step ? `${step.provider}:${step.model}` : ''
  const { visibleModels } = useAppSettings().preferences
  const options = models
    .filter((entry) => isModelListed(visibleModels, entry) || `${entry.provider}:${entry.id}` === key)
    .map((entry) => modelOption(entry, `${entry.provider}:${entry.id}`))
  if (step && !options.some((option) => option.value === key))
    options.unshift(missingModelOption(step.provider, step.model, key))
  const fast = !!model?.serviceTiers?.some((tier) => tier === 'fast' || tier === 'priority')
  return (
    <div
      className={`fallback-step-picker [&.with-tier]:[grid-template-columns:minmax(0,_1.6fr)_minmax(0,_1fr)_minmax(0,_0.8fr)] [&_.dropdown-trigger]:w-full [&_.dropdown-trigger]:min-w-0 grid [grid-template-columns:minmax(0,_1.6fr)_minmax(0,_1fr)] gap-2 min-w-0${step && fast ? ' with-tier' : ''}`}
    >
      <Combobox
        label={t('{0} model', { '0': label })}
        searchPlaceholder={t('Search models')}
        emptyText={t('No matching models')}
        value={key}
        options={options}
        disabled={disabled}
        onChange={(value) => {
          const entry = models.find((m) => `${m.provider}:${m.id}` === value)
          if (entry) onChange(stepFor(entry, step))
        }}
      />
      {step && !!model?.efforts.length && (
        <Dropdown
          label={t('{0} effort', { '0': label })}
          value={step.effort ?? model?.defaultEffort ?? ''}
          disabled={disabled || !model?.efforts.length}
          options={[
            ...(model?.efforts ?? []).map((effort) => ({
              value: effort,
              label: effortDisplayName(effort, step.provider),
            })),
          ]}
          onChange={(effort) => onChange({ ...step, effort: model?.efforts.find((entry) => entry === effort) ?? null })}
        />
      )}
      {step && fast && (
        <Dropdown
          label={t('{0} speed', { '0': label })}
          value={step.serviceTier ?? 'standard'}
          disabled={disabled}
          options={[
            { value: 'standard', label: t('Standard') },
            { value: 'fast', label: t('Fast') },
          ]}
          onChange={(tier) => onChange({ ...step, serviceTier: tier === 'fast' ? 'fast' : 'standard' })}
        />
      )}
    </div>
  )
}

/** One draggable row of an order list; the grip is the drag handle. */
function SortableRow({
  id,
  index,
  disabled,
  children,
}: {
  id: string
  index: number
  disabled?: boolean
  children: ReactNode
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  })
  return (
    <div
      ref={setNodeRef}
      className="fallback-row [&_.fallback-step-picker]:flex-1 flex items-center gap-2 relative"
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        opacity: isDragging ? 0.6 : undefined,
        zIndex: isDragging ? 1 : undefined,
      }}
    >
      <DragHandle
        ref={setActivatorNodeRef}
        aria-label={t('Drag fallback {0} to reorder', { '0': index + 1 })}
        title={t('Drag to reorder')}
        disabled={disabled}
        {...attributes}
        {...listeners}
      />
      {children}
    </div>
  )
}

/** Which login a step runs on. */
function StepLogin({
  label,
  step,
  onChange,
  ...props
}: {
  label: string
  step: FallbackStep
  onChange: (step: FallbackStep) => void
} & Pick<ComponentProps<typeof LoginPicker>, 'taken' | 'disabled'>) {
  const { accountId, ...unnamed } = step
  return (
    <LoginPicker
      {...props}
      label={label}
      provider={step.provider}
      model={step.model}
      accountId={accountId}
      onChange={(id) => onChange(id ? { ...unnamed, accountId: id } : unnamed)}
    />
  )
}

/** What a row can do now. A login that is off or never taken says so under its picker, with what to do (`explained`). */
function RowState({ row, explained }: { row: FallbackRowState | undefined; explained: boolean }) {
  useLanguage()
  if (!row || (explained && (row.state === 'subscription' || row.state === 'off'))) return null
  const line = fallbackRowLine(row, row.state === 'limited' && row.until ? resumeTime(row.until) : null)
  return (
    <span className={`text-caption ${row.state === 'ready' ? 'text-muted-foreground' : 'text-need'}`} data-row-state="">
      {t(line.text, line.values)}
    </span>
  )
}

/** Models ranked best first: chats use the highest one with room. */
function OrderEditor({
  title,
  setting,
  chain,
  onChange,
  onCopy,
  disabled,
  switchAt,
}: {
  switchAt: SwitchThreshold
  title: string
  /** The setting this order is, so its title shows where it stands on each host. */
  setting: string
  chain: FallbackStep[]
  onChange: (chain: FallbackStep[]) => void
  onCopy?: () => void
  disabled?: boolean
}) {
  useLanguage()
  const usage = useUsage()
  const { catalogs } = useModelSets()
  const config = useAppSettings().preferences.providerBinaries
  const field = useSettingsField()
  // A host from before rows named a login would drop the choice, so it is not offered there.
  const accounts = !field || rowsNameLogins(field.schema)
  const readings = useAccountUsage()
  const logins = useAccountLogins()
  const { id: hostId } = useHost()
  const scope = useContext(SettingsScopeContext)
  // Usage and logins are read from the window's own host, so rows edited on another one say nothing about theirs.
  const states =
    catalogs.length && (!scope || scope.primaryId === hostId)
      ? fallbackRowStates(chain, {
          usage: readings.length ? readings : usage,
          logins,
          configuration: config,
          catalogs,
          switchAt,
        })
      : null
  // A login's kind is not known until the host has said.
  const settled = Object.keys(logins).length > 0 || !chain.some((step) => step.accountId)
  const none = states && settled && !disabled ? noFallbackOf(states) : null
  const replace = (next: FallbackStep) => {
    const free = withFreeLogin(chain, next, config)
    if (free) onChange(chain.map((entry) => (entry.id === free.id ? free : entry)))
    else notifyError(t('This model is already listed with every login.'), 'Fallback order')
  }
  const move = (index: number, delta: number) => {
    const next = [...chain]
    const [moved] = next.splice(index, 1)
    next.splice(index + delta, 0, moved!)
    onChange(next)
  }
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const drop = (event: DragEndEvent) => {
    const from = chain.findIndex((step) => step.id === event.active.id),
      to = chain.findIndex((step) => step.id === event.over?.id)
    if (from >= 0 && to >= 0 && from !== to) onChange(arrayMove(chain, from, to))
  }
  const models = catalogs.flatMap((catalog) => catalog.models)
  const nextRow = nextFallbackRow(
    chain,
    models.map((model) => stepFor(model)),
    config,
  )
  const add = () => {
    if (nextRow) onChange([...chain, { ...nextRow, id: newId() }])
  }
  return (
    <section className="fallback-chain [&_+_.fallback-chain]:mt-2 mb-6 flex flex-col gap-1.5 p-[10px_12px] [border:1px_solid_transparent] rounded-(--radius-m) bg-fill">
      <header className="fallback-chain-heading [&_strong]:text-foreground flex items-center gap-[7px] min-h-[26px] text-muted-foreground text-control">
        <strong>{title}</strong>
        <SettingTitleHosts path={setting} />
        <span className="grow flex-1 min-w-0 text-left" />
        {onCopy && (
          <Button
            variant="ghost"
            size="sm"
            className="ghost bg-transparent border-transparent hover:bg-hover aria-expanded:bg-hover small"
            disabled={disabled}
            onClick={onCopy}
          >
            <Copy size={12} />
            {t('Copy default model list')}
          </Button>
        )}
      </header>
      {none && (
        <div role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-need">
          <span className="min-w-0 flex-1">
            {t(noFallbackText(none))} {t('A thread at its limit waits for the reset.')}
          </span>
          {nextRow && (
            <Button variant="secondary" size="xs" onClick={add}>
              {t('Add a model')}
            </Button>
          )}
        </div>
      )}
      {!none && chain.length < 2 && (
        <p className="muted text-muted-foreground small text-caption fallback-empty m-0">
          {t('Add at least two models. With one, the thread waits at the limit.')}
        </p>
      )}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop}>
        <SortableContext items={chain.map((step) => step.id)} strategy={verticalListSortingStrategy}>
          {chain.map((step, index) => (
            <SortableRow key={step.id} id={step.id} index={index} disabled={disabled || chain.length < 2}>
              <span className="settings-step-number w-[18px] flex-none text-muted-foreground text-caption text-center">
                {index + 1}
              </span>
              <div className="flex flex-1 flex-col gap-1.5 min-w-0">
                <StepPicker
                  label={t('Model {0}', { '0': index + 1 })}
                  step={step}
                  disabled={disabled}
                  onChange={replace}
                />
                {accounts && (
                  <StepLogin
                    label={t('Model {0} login', { '0': index + 1 })}
                    step={step}
                    taken={(accountId) => isDuplicateRow(chain, { ...step, accountId })}
                    disabled={disabled}
                    onChange={replace}
                  />
                )}
                <RowState row={states?.[index]} explained={accounts} />
              </div>
              <UsageHint
                provider={step.provider}
                model={step.model}
                usage={step.accountId ? readings.filter((r) => (r.accountId ?? 'default') === step.accountId) : usage}
              />
              <span className="settings-step-actions flex gap-0.5">
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="ghost bg-transparent border-transparent hover:bg-hover aria-expanded:bg-hover icon size-(--action-size) flex-none justify-center small-icon"
                  aria-label={t('Move fallback {0} up', { '0': index + 1 })}
                  title={t('Move up')}
                  disabled={disabled || index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp size={13} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="ghost bg-transparent border-transparent hover:bg-hover aria-expanded:bg-hover icon size-(--action-size) flex-none justify-center small-icon"
                  aria-label={t('Move fallback {0} down', { '0': index + 1 })}
                  title={t('Move down')}
                  disabled={disabled || index === chain.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown size={13} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="ghost bg-transparent border-transparent hover:bg-hover aria-expanded:bg-hover icon size-(--action-size) flex-none justify-center small-icon"
                  aria-label={t('Remove fallback {0}', { '0': index + 1 })}
                  title={t('Remove')}
                  disabled={disabled}
                  onClick={() => onChange(chain.filter((entry) => entry.id !== step.id))}
                >
                  <Trash2 size={13} />
                </Button>
              </span>
            </SortableRow>
          ))}
        </SortableContext>
      </DndContext>
      <Button
        variant="ghost"
        size="sm"
        className="ghost bg-transparent border-transparent hover:bg-hover aria-expanded:bg-hover small fallback-add mt-1 -ml-2 self-start gap-1.5"
        disabled={disabled || !nextRow}
        title={
          chain.length >= MAX_FALLBACKS
            ? t('Up to {0} fallbacks. Remove one to add another.', { 0: MAX_FALLBACKS })
            : undefined
        }
        onClick={add}
      >
        <Plus size={13} />
        {t('Add fallback')}
      </Button>
    </section>
  )
}

const THRESHOLDS: { value: string; label: string }[] = [
  { value: '80', label: 'At 80%' },
  { value: '90', label: 'At 90%' },
  { value: '95', label: 'At 95%' },
  { value: 'limit', label: 'Only at the limit' },
]
const toThreshold = (value: string): SwitchThreshold =>
  value === '80' ? 80 : value === '90' ? 90 : value === '95' ? 95 : null
const fromThreshold = (value: SwitchThreshold) => (value === null ? 'limit' : String(value))

/** Settings › Access & Fallback: when to switch, and the ranked model order. */
export function FallbackSettings({
  value,
  onChange,
  busy,
}: {
  value: AppPreferences
  onChange: (next: AppPreferences) => void
  busy: boolean
}) {
  useLanguage()
  const { catalogs } = useModelSets()
  const fallback = value.fallback
  const set = (patch: Partial<AppPreferences['fallback']>) =>
    onChange({ ...value, fallback: { ...fallback, ...patch } })
  // Only "Switch to another model" (or the hidden switch-then-stop combination) uses these.
  const off = !limitChoiceSwitches(limitChoiceOf(value))
  return (
    <>
      <div className="settings-intro mb-3">
        <h4>{t('Fallback order')}</h4>
        <p className="muted text-muted-foreground small text-caption">
          {t(
            'Put your best model first. Threads use the highest model with room, move down when it runs out, and move back up once a higher one has room again.',
          )}
        </p>
      </div>
      <SettingsField path="fallback.order">
        <OrderEditor
          title={t('Best first')}
          setting="fallback.order"
          disabled={busy || off}
          chain={fallback.order ?? defaultOrder(catalogs)}
          switchAt={fallback.switchAt}
          onChange={(order) => set({ order })}
        />
      </SettingsField>
      <SettingsRow setting="fallback.switchAt" className="">
        <span>
          <SettingsTitle>{t('When to switch')}</SettingsTitle>
          <span className="muted text-muted-foreground block block small text-caption">
            {t('Switch at a usage limit, or earlier at the selected percentage.')}
          </span>
        </span>
        <Dropdown
          label={t('When to switch')}
          value={fromThreshold(fallback.switchAt)}
          options={THRESHOLDS.map((option) => ({ ...option, label: t(option.label) }))}
          disabled={busy || off}
          onChange={(next) => set({ switchAt: toThreshold(next) })}
        />
      </SettingsRow>
    </>
  )
}

/** Settings › Advisor: a model on any provider that threads' agents consult at decision points. */
export function AdvisorSettings({
  value,
  onChange,
  busy,
}: {
  value: AppPreferences
  onChange: (next: AppPreferences) => void
  busy: boolean
}) {
  const invoke = useSettingsInvoke()
  useLanguage()
  const { catalogs } = useModelSets()
  const [claude, setClaude] = useState<string | null>(null)
  useEffect(() => {
    void invoke('advisor.claude').then(
      (status) => setClaude(status.model),
      () => setClaude(null),
    )
  }, [invoke])
  const advisor = value.advisor
  const set = (patch: Partial<AdvisorPreferences>) => onChange({ ...value, advisor: { ...advisor, ...patch } })
  /** Starts from Claude Code's own advisor model when one is set, otherwise the first default model. */
  const firstStep = (): FallbackStep | null => {
    const models = catalogs.flatMap((catalog) => catalog.models)
    const alias = claude?.toLowerCase()
    const model =
      (alias &&
        models.find(
          (entry) =>
            entry.provider === 'claude-code' &&
            (entry.id.toLowerCase() === alias ||
              entry.id.toLowerCase().includes(alias) ||
              entry.name.toLowerCase().includes(alias)),
        )) ||
      models.find((entry) => entry.isDefault) ||
      models[0]
    return model ? stepFor(model) : null
  }
  const toggle = (enabled: boolean) => set({ enabled, ...(enabled && !advisor.step ? { step: firstStep() } : {}) })
  return (
    <div className="settings-form [&_p]:m-[0_0_8px] [&_>_p.muted]:m-[12px_0] [&_>_p.muted]:leading-[1.55] flex flex-col gap-0 advisor-settings mt-8">
      <SettingsGroupTitle>{t('Advisor')}</SettingsGroupTitle>
      <p className="muted text-muted-foreground small text-caption">
        {t('Ask a second model before key decisions or when the agent is stuck.')}
      </p>
      <SettingsRow setting="advisor.enabled" className="settings-toggle">
        <span>
          <SettingsTitle>{t('Advisor')}</SettingsTitle>
          <span className="muted text-muted-foreground block block small text-caption">
            {t('Sends the thread transcript to the advisor model and uses model tokens.')}
          </span>
        </span>
        <Switch aria-label={t('Advisor')} checked={advisor.enabled} disabled={busy} onCheckedChange={toggle} />
      </SettingsRow>
      <SettingsRow
        setting="advisor.step"
        className="subagent-route [&_.fallback-step-picker]:flex-1 [&_.fallback-step-picker]:max-w-[460px] items-center"
      >
        <span>
          <strong>{t('Advisor model')}</strong>
          <span className="muted text-muted-foreground block block small text-caption">
            {t('Choose the model used for advice.')}
          </span>
        </span>
        <div className="flex min-w-0 max-w-[460px] flex-1 flex-col gap-1.5">
          <StepPicker
            label={t('Advisor')}
            step={advisor.step}
            disabled={busy || !advisor.enabled}
            onChange={(step) => set({ step })}
          />
          {advisor.step && (
            <StepLogin
              label={t('{0} login', { '0': t('Advisor') })}
              step={advisor.step}
              disabled={busy || !advisor.enabled}
              onChange={(step) => set({ step })}
            />
          )}
        </div>
      </SettingsRow>
      {claude && (
        <p className="muted text-muted-foreground small text-caption advisor-claude-note">
          {advisor.enabled
            ? t(
                'Ramu’s advisor replaces Claude’s advisor ({0}) for these threads. Your Claude settings stay unchanged.',
                { '0': claude },
              )
            : t('Claude threads use your configured advisor ({0}) while Ramu’s advisor is off.', { '0': claude })}
        </p>
      )}
    </div>
  )
}

/** Settings › Review before pull requests: a read-only thread on a second model checks each branch first. */
export function PullRequestReviewSettings({
  value,
  onChange,
  busy,
}: {
  value: AppPreferences
  onChange: (next: AppPreferences) => void
  busy: boolean
}) {
  useLanguage()
  const review = value.pullRequestReview
  const set = (patch: Partial<PullRequestReviewPreferences>) =>
    onChange({ ...value, pullRequestReview: { ...review, ...patch } })
  return (
    <div className="settings-form [&_p]:m-[0_0_8px] flex flex-col gap-0">
      <SettingsRow setting="pullRequestReview.enabled" className="settings-toggle">
        <span>
          <SettingsTitle>{t('Review before pull requests')}</SettingsTitle>
          <span className="muted text-muted-foreground block small text-caption">
            {t(
              'Before a pull request opens, a read-only thread checks the branch on another model and reports problems back to the thread.',
            )}
          </span>
        </span>
        <Switch
          aria-label={t('Review before pull requests')}
          checked={review.enabled}
          disabled={busy}
          onCheckedChange={(enabled) => set({ enabled })}
        />
      </SettingsRow>
      <SettingsRow
        setting="pullRequestReview.step"
        className="subagent-route [&_.fallback-step-picker]:flex-1 [&_.fallback-step-picker]:max-w-[460px] items-center"
      >
        <span>
          <strong>{t('Review model')}</strong>
          <span className="muted text-muted-foreground block small text-caption">
            {t('Empty uses a model from a second signed-in provider, else the thread’s own model.')}
          </span>
        </span>
        <div className="flex min-w-0 max-w-[460px] flex-1 flex-col gap-1.5">
          <StepPicker
            label={t('Review')}
            step={review.step}
            disabled={busy || !review.enabled}
            onChange={(step) => set({ step })}
          />
          {review.step && (
            <StepLogin
              label={t('{0} login', { '0': t('Review') })}
              step={review.step}
              disabled={busy || !review.enabled}
              onChange={(step) => set({ step })}
            />
          )}
        </div>
      </SettingsRow>
    </div>
  )
}
