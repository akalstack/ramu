import { Spinner } from './Spinner'
import { upkeepChoice } from '@ramu/shared/providers/workModel'
import { RowLabel } from './SettingRowContent'
export { RowLabel, Hint } from './SettingRowContent'
import { useEffect, useState, type ReactNode } from 'react'
import { reachMeOnOptions } from '@ramu/shared/chat/noticeRouting'
import type { ChannelInfo } from '@ramu/shared/types'
import { CHANNEL_APP_NAMES, CHANNEL_MUTE_NOTES } from '@ramu/shared/types/channels'
import { translate } from '@ramu/shared/i18n'
import { ModelFlowRow } from './ModelFlowRow'
import { useStore, type Language } from '../runtime/store'
import { showError } from '../runtime/toast'
import { AGENT_PROVIDERS, modelStepLabel, providerAccountOrder, providerName } from '@ramu/shared/providers/providers'
import {
  MODEL_TIER_NOTES,
  cheaperModelsOnly,
  modelSize,
  orchestrationKey,
  switchAllowedProvider,
} from '@ramu/shared/startedThreads'
import { isModelListed } from '@ramu/shared/providers/modelVisibility'
import type { WorkModel, WorkModelChoice } from '@ramu/shared/providers/workModel'
import { useAccountLogins } from '../runtime/useAccountLogins'
import { useAccountLabel } from '../runtime/accountNames'
import type { AgentProvider, ModelPreferences, ReasoningEffort } from '@ramu/shared/types'
import { Alert, Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import type { AgentSettingMark } from '@ramu/shared/settingsCompatibility'
import { ChevronDown, ChevronRight, RotateCcw } from '../icons'
import type { LimitChoice } from '@ramu/shared/chat/limitPolicy'
import { control, font, space, useTheme } from '../theme'
import {
  allowedOptions,
  rowPaths,
  toggleOn,
  limitChoiceEdits,
  limitChoiceState,
  rowDefaultEdits,
  sectionLabel,
  switchAllMuted,
  switchMuted,
  visibleGroups,
  type RowGroup,
  type SettingRow,
  type SettingsSection,
  type Option,
} from '../runtime/settingsModel'
import type { useHostSettings } from '../runtime/useHostSettings'
import { rowNamesScope, rowScopeLabel } from '../runtime/settingScopeWrites'
import {
  SECTION_SCOPES,
  differsText,
  overrideChoices,
  settingScope,
  writeOutcome,
  writeStatus,
} from '@ramu/shared/settingScopes'
import type { SettingsMenuId } from '@ramu/shared/settingsMenu'
import { HostSheet } from './HostChip'
import { ProviderIcon } from './Logos'
import { Button, Card, Divider, Row, SectionLabel, SelectValue, Sheet, T, TextField, Toggle } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'
import { SettingHighlight } from './SettingHighlight'
import { useSay } from '../i18n'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { useHostChanges } from '../runtime/useHostChanges'

type Host = ReturnType<typeof useHostSettings>

export function ToggleRow({
  title,
  help,
  value,
  onChange,
  disabled,
}: {
  title: string
  help?: string
  value: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
}) {
  return (
    <SettingHighlight title={title}>
      <Row
        accessibilityRole="switch"
        accessibilityState={{ checked: value, disabled }}
        disabled={disabled}
        style={{ paddingVertical: space.m, opacity: disabled ? control.disabledOpacity : 1 }}
        onPress={() => onChange(!value)}
      >
        <RowLabel title={title} help={help} />
        <Toggle accessibilityLabel={title} disabled={disabled} value={value} onValueChange={onChange} />
      </Row>
    </SettingHighlight>
  )
}

export function ChoiceRow({
  title,
  help,
  value,
  options,
  custom,
  onChange,
  disabled,
}: {
  title: string
  help?: string
  value: unknown
  options: Option[]
  /** A last choice that takes a whole number in this range on the same sheet, as the desktop's Custom field does. */
  custom?: { min: number; max: number; label: string; save: (value: number) => void }
  onChange: (value: Option['value']) => void
  disabled?: boolean
}) {
  const say = useSay()
  const [open, setOpen] = useState(false)
  const [typing, setTyping] = useState<string | null>(null)
  // What the number field opened with, so saving it untouched never writes back a value changed elsewhere.
  const [typingFrom, setTypingFrom] = useState('')
  const current = options.find((option) => option.value === value)
  const close = () => {
    setOpen(false)
    setTyping(null)
  }
  const number = typing === null || !/^\d+$/.test(typing.trim()) ? null : Number(typing.trim())
  const valid = !!custom && typing !== typingFrom && number !== null && number >= custom.min && number <= custom.max
  const saveCustom = () => {
    if (!custom || !valid || number === null) return
    close()
    if (number !== value) custom.save(number)
  }
  return (
    <>
      <SettingHighlight title={title}>
        <Row
          accessibilityRole="button"
          accessibilityLabel={`${title}, ${current?.label ?? String(value ?? '')}`}
          disabled={disabled}
          style={{ paddingVertical: space.m, opacity: disabled ? control.disabledOpacity : 1 }}
          onPress={() => setOpen(true)}
        >
          {/* The value sits under the explanation, not beside it, so neither is squeezed into a narrow column and cut off. */}
          <View style={{ flex: 1, gap: space.s }}>
            <RowLabel title={title} help={help} />
            <SelectValue label={current?.label ?? String(value ?? '')} />
          </View>
        </Row>
      </SettingHighlight>
      <Sheet
        open={open}
        onClose={close}
        title={typing === null ? title : custom?.label}
        onBack={typing === null ? undefined : () => setTyping(null)}
      >
        {typing === null || !custom ? (
          <SheetGroup footer={help}>
            {options.map((option) => (
              <SheetOption
                key={String(option.value)}
                title={option.label}
                selected={option.value === value}
                onPress={() => {
                  close()
                  if (option.value !== value) onChange(option.value)
                }}
              />
            ))}
            {custom ? (
              <SheetOption
                title={custom.label}
                selected={!current && typeof value === 'number'}
                onPress={() => {
                  const from = typeof value === 'number' ? String(value) : ''
                  setTypingFrom(from)
                  setTyping(from)
                }}
              />
            ) : null}
          </SheetGroup>
        ) : (
          <View style={{ paddingHorizontal: space.l, gap: space.m }}>
            <TextField
              value={typing}
              onChangeText={setTyping}
              keyboardType="number-pad"
              autoFocus
              accessibilityLabel={title}
              help={say('A whole number from {0} to {1}.', { 0: custom.min, 1: custom.max })}
              error={
                typing.trim() && !valid
                  ? say('A whole number from {0} to {1}.', { 0: custom.min, 1: custom.max })
                  : null
              }
              returnKeyType="done"
              onSubmitEditing={saveCustom}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.m }}>
              <Button title={say('Cancel')} kind="secondary" onPress={close} />
              <Button title={say('Save')} disabled={!valid} onPress={saveCustom} />
            </View>
          </View>
        )}
      </Sheet>
    </>
  )
}

/**
 * A switch with the time range it turns on, as one row: while on, From and To sit under it, each opening its own
 * picker sheet.
 */
function RangeRow({
  title,
  help,
  on,
  start,
  end,
  options,
  disabled,
  onToggle,
  onStart,
  onEnd,
}: {
  title: string
  help?: string
  on: boolean
  start: unknown
  end: unknown
  options: Option[]
  disabled?: boolean
  onToggle: (on: boolean) => void
  onStart: (value: Option['value']) => void
  onEnd: (value: Option['value']) => void
}) {
  const say = useSay()
  const [picking, setPicking] = useState<'start' | 'end' | null>(null)
  const label = (value: unknown) => options.find((option) => option.value === value)?.label ?? String(value ?? '')
  // A time set to the minute elsewhere stays choosable as it is.
  const choices = (current: unknown) =>
    typeof current === 'string' && !options.some((option) => option.value === current)
      ? [{ value: current, label: current }, ...options]
      : options
  const ends = [
    { key: 'start' as const, title: say('From'), value: start, save: onStart },
    { key: 'end' as const, title: say('To'), value: end, save: onEnd },
  ]
  const open = ends.find((entry) => entry.key === picking)
  return (
    <>
      <ToggleRow title={title} help={help} value={on} disabled={disabled} onChange={onToggle} />
      {on ? (
        <View style={{ flexDirection: 'row', gap: space.m, paddingHorizontal: space.l, paddingBottom: space.m }}>
          {ends.map((entry) => (
            <Pressable
              key={entry.key}
              accessibilityRole="button"
              accessibilityLabel={`${title}, ${entry.title} ${label(entry.value)}`}
              disabled={disabled}
              onPress={() => setPicking(entry.key)}
              style={{ flex: 1, gap: space.xs, opacity: disabled ? control.disabledOpacity : 1 }}
            >
              <T size={font.caption} tone="text2">
                {entry.title}
              </T>
              <SelectValue label={label(entry.value)} />
            </Pressable>
          ))}
        </View>
      ) : null}
      <Sheet open={!!open} onClose={() => setPicking(null)} title={open ? `${title} · ${open.title}` : title}>
        <SheetGroup>
          {open
            ? choices(open.value).map((option) => (
                <SheetOption
                  key={String(option.value)}
                  title={option.label}
                  selected={option.value === open.value}
                  onPress={() => {
                    setPicking(null)
                    if (option.value !== open.value) open.save(option.value)
                  }}
                />
              ))
            : null}
        </SheetGroup>
      </Sheet>
    </>
  )
}

/**
 * Free text: the row shows the current value, and tapping it opens the field on a sheet of its own, saved with Save
 * rather than on every keystroke. `multiline` gives instructions and lists room for several lines.
 */
export function TextRow({
  title,
  help,
  value,
  placeholder,
  maxLength,
  multiline,
  onCommit,
  disabled,
}: {
  title: string
  help?: string
  value: string
  placeholder?: string
  maxLength?: number
  multiline?: boolean
  onCommit: (value: string) => void
  disabled?: boolean
}) {
  const say = useSay()
  const { c } = useTheme()
  // `from` is the value the sheet opened with, so a change made elsewhere is never saved back as the person's typing.
  const [draft, setDraft] = useState<{ from: string; text: string } | null>(null)
  const typed = !!draft && draft.text !== draft.from && draft.text !== value
  const type = (text: string) => setDraft((current) => current && { ...current, text })
  const shown = value || placeholder || say('Not set')
  const close = () => setDraft(null)
  const save = () => {
    if (typed) onCommit(draft!.text)
    close()
  }
  return (
    <>
      <SettingHighlight title={title}>
        <Row
          accessibilityLabel={`${title}, ${shown}`}
          accessibilityHint={help}
          disabled={disabled}
          style={{ paddingVertical: space.m, opacity: disabled ? control.disabledOpacity : 1 }}
          onPress={() => setDraft({ from: value, text: value })}
        >
          <View style={{ flex: 1, gap: space.xs }}>
            <RowLabel title={title} help={help} />
            <T size={font.control} tone={value ? 'text' : 'text3'} numberOfLines={2}>
              {shown}
            </T>
          </View>
          <ChevronRight size={16} color={c.text2} />
        </Row>
      </SettingHighlight>
      <Sheet open={draft !== null} onClose={close} title={title}>
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          <TextField
            value={draft?.text ?? value}
            onChangeText={type}
            multiline={multiline}
            maxLength={maxLength}
            placeholder={placeholder}
            help={help}
            autoFocus
            accessibilityLabel={title}
            returnKeyType={multiline ? 'default' : 'done'}
            onSubmitEditing={multiline ? undefined : save}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.m }}>
            <Button title={say('Cancel')} kind="secondary" onPress={close} />
            <Button title={say('Save')} disabled={!typed} onPress={save} />
          </View>
        </View>
      </Sheet>
    </>
  )
}

type StepValue = { provider: AgentProvider; model: string; effort: ReasoningEffort | null } | null

/**
 * A model chosen from the host's model steps, as the desktop's Writing model and background model rows offer them.
 * The steps and their names come from the host, so the phone lists exactly what the desktop does.
 */
function ModelStepRow({
  row,
  host,
  value,
  disabled,
}: {
  row: Extract<SettingRow, { kind: 'model' }>
  host: Host
  value: unknown
  disabled?: boolean
}) {
  const store = useStore()
  const say = useSay()
  const sets = (host.read('$models') as ModelPreferences | undefined)?.sets ?? []
  const steps = sets.flatMap((set) => set.steps)
  const catalogs = store.catalogs[host.computerId] ?? []
  const current = value as StepValue
  const chosen =
    steps.find(
      (step) => step.provider === current?.provider && step.model === current.model && step.effort === current.effort,
    )?.id ?? ''
  return (
    <ChoiceRow
      title={say(row.title)}
      help={row.help && say(row.help)}
      value={chosen}
      options={[
        { value: '', label: say(row.emptyLabel) },
        ...steps.map((step) => ({ value: step.id, label: modelStepLabel(step, catalogs) })),
      ]}
      disabled={disabled}
      onChange={(id) => {
        const step = steps.find((entry) => entry.id === id)
        host.set(
          row.path,
          step
            ? {
                ...(row.withId ? { id: step.id } : {}),
                provider: step.provider,
                model: step.model,
                effort: step.effort,
              }
            : null,
        )
      }}
    />
  )
}

/**
 * The model one kind of Ramu's own work runs on, as on the desktop: the thread's own, the default model, or one model the
 * person keeps visible, then its effort and, for a provider with several logins, which login it runs on.
 */
function WorkModelRow({
  row,
  host,
  value,
  disabled,
}: {
  row: Extract<SettingRow, { kind: 'work-model' }>
  host: Host
  value: unknown
  disabled?: boolean
}) {
  const store = useStore()
  const say = useSay()
  const catalogs = store.catalogs[host.computerId] ?? []
  const preferences = store.appPreferences[host.computerId]
  // Upkeep model left unset follows Background model's named model, as the host does.
  const choice = (
    row.withoutThread
      ? upkeepChoice({
          maintenanceModel: (host.read('intelligence.maintenanceModel') ?? null) as WorkModelChoice,
          upkeepModel: value as WorkModelChoice | undefined,
        })
      : (value ?? null)
  ) as WorkModelChoice
  const explicit: WorkModel | null = choice && !('use' in choice) ? choice : null
  const models = catalogs.flatMap((catalog) =>
    catalog.models
      .filter(
        (model) =>
          (!model.isLegacy &&
            isModelListed(preferences?.visibleModels, { provider: catalog.provider, id: model.id })) ||
          (explicit?.provider === catalog.provider && explicit.model === model.id),
      )
      .map((model) => ({ ...model, provider: catalog.provider })),
  )
  const key = (provider: string, model: string) => `${provider}\n${model}`
  const chosen = explicit && models.find((model) => model.provider === explicit.provider && model.id === explicit.model)
  const order = explicit ? providerAccountOrder(preferences?.providerBinaries, explicit.provider) : []
  const logins = useAccountLogins([host.computerId], order.length > 1)[host.computerId]
  const loginLabel = useAccountLabel(host.computerId, 'picker')
  return (
    <>
      <ChoiceRow
        title={say(row.title)}
        help={row.help && say(row.help)}
        value={
          explicit
            ? key(explicit.provider, explicit.model)
            : row.emptyLabel !== undefined
              ? ''
              : choice && 'use' in choice && !(row.withoutThread && choice.use === 'thread')
                ? choice.use
                : row.withoutThread
                  ? 'default'
                  : 'thread'
        }
        options={[
          ...(row.emptyLabel !== undefined
            ? [{ value: '', label: say(row.emptyLabel) }]
            : [
                // Work outside any thread has no thread to follow.
                ...(row.withoutThread ? [] : [{ value: 'thread', label: say('Same as thread') }]),
                { value: 'default', label: say('Default model') },
              ]),
          ...models.map((model) => ({
            value: key(model.provider, model.id),
            label: modelStepLabel({ provider: model.provider, model: model.id, effort: null }, catalogs),
          })),
        ]}
        disabled={disabled}
        onChange={(next) => {
          const pick = (value: WorkModelChoice) => {
            for (const path of [row.path, ...(row.alsoSets ?? [])]) host.set(path, value)
          }
          if (next === '' && row.emptyLabel !== undefined) return pick(null)
          if (next === 'thread' || next === 'default') return pick({ use: next })
          const model = models.find((entry) => key(entry.provider, entry.id) === next)
          if (!model) return
          const accountId = explicit?.provider === model.provider ? explicit.accountId : undefined
          pick({
            provider: model.provider,
            model: model.id,
            effort: model.defaultEffort ?? null,
            ...(accountId ? { accountId } : {}),
          })
        }}
      />
      {explicit && chosen && chosen.efforts.length > 1 ? (
        <ChoiceRow
          title={say('Effort')}
          value={explicit.effort ?? chosen.defaultEffort ?? chosen.efforts[0]}
          options={chosen.efforts.map((effort) => ({
            value: effort,
            label: modelStepLabel({ provider: explicit.provider, model: explicit.model, effort }, catalogs),
          }))}
          disabled={disabled}
          onChange={(effort) => host.set(row.path, { ...explicit, effort })}
        />
      ) : null}
      {explicit && order.length > 1 ? (
        <ChoiceRow
          title={say('Account')}
          value={explicit.accountId && order.includes(explicit.accountId) ? explicit.accountId : order[0]}
          options={order.map((id) => ({
            value: id,
            label:
              loginLabel(explicit.provider, id, logins?.[explicit.provider]?.[id]) ?? providerName(explicit.provider),
          }))}
          disabled={disabled}
          onChange={(accountId) => host.set(row.path, { ...explicit, accountId })}
        />
      ) : null}
    </>
  )
}

/** The kinds a list setting turns off, one switch each, on while the kind is not in the list. */
function MutedRow({
  row,
  host,
  value,
  disabled,
}: {
  row: Extract<SettingRow, { kind: 'muted' }>
  host: Host
  value: unknown
  disabled?: boolean
}) {
  const say = useSay()
  const muted: unknown[] = Array.isArray(value) ? value : []
  return (
    <SettingHighlight title={row.title}>
      <View style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
        <RowLabel title={say(row.title)} help={row.help && say(row.help)} />
      </View>
      {/* One switch for every kind: off mutes them all, on brings them all back; on while any kind still reaches you. */}
      <ToggleRow
        title={say('All notifications')}
        value={row.options.some((option) => !muted.includes(option.value))}
        disabled={disabled}
        onChange={(on) => host.set(row.path, switchAllMuted(row, value, on))}
      />
      {row.options.map((option) => (
        <ToggleRow
          key={String(option.value)}
          title={say(option.label)}
          value={!muted.includes(option.value)}
          disabled={disabled}
          onChange={(on) => host.set(row.path, switchMuted(row, value, option.value, on))}
        />
      ))}
    </SettingHighlight>
  )
}

/** The providers threads agents start may run on, one switch each; switching them all on allows any. */
function ProvidersRow({
  row,
  host,
  value,
  disabled,
}: {
  row: Extract<SettingRow, { kind: 'providers' }>
  host: Host
  value: unknown
  disabled?: boolean
}) {
  const say = useSay()
  const { c } = useTheme()
  const list = (Array.isArray(value) ? value : []) as AgentProvider[]
  return (
    <SettingHighlight title={row.title}>
      <View style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
        <RowLabel title={say(row.title)} help={row.help && say(row.help)} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, padding: space.l, paddingTop: space.m }}>
        {AGENT_PROVIDERS.map((provider) => {
          const on = !list.length || list.includes(provider)
          const change = (next: boolean) =>
            host.set(row.path, switchAllowedProvider(list, AGENT_PROVIDERS, provider, next))
          return (
            <Pressable
              key={provider}
              accessibilityRole="switch"
              accessibilityState={{ checked: on, disabled }}
              disabled={disabled}
              onPress={() => change(!on)}
              style={{
                flexGrow: 1,
                flexBasis: '45%',
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.s,
                minHeight: 44,
                paddingHorizontal: space.m,
                borderRadius: 10,
                backgroundColor: c.fill,
                opacity: disabled ? control.disabledOpacity : 1,
              }}
            >
              <ProviderIcon provider={provider} size={16} />
              <T style={{ flex: 1 }}>{providerName(provider)}</T>
              <Toggle
                accessibilityLabel={providerName(provider)}
                disabled={disabled}
                value={on}
                onValueChange={change}
              />
            </Pressable>
          )
        })}
      </View>
    </SettingHighlight>
  )
}

/**
 * Models Ramu may pick, as on the desktop: which of the models listed in Providers Ramu may pick by itself for the
 * threads agents start. Folded to a count until opened, since a provider can list many models.
 */
function OrchestrationModelsRow({
  row,
  host,
  value,
  disabled,
}: {
  row: Extract<SettingRow, { kind: 'orchestration-models' }>
  host: Host
  value: unknown
  disabled?: boolean
}) {
  const say = useSay()
  const store = useStore()
  const [open, setOpen] = useState(false)
  const preferences = store.appPreferences[host.computerId]
  const excluded = (Array.isArray(value) ? value : []) as string[]
  const models = (store.catalogs[host.computerId] ?? [])
    .filter((catalog) => !catalog.error)
    .flatMap((catalog) =>
      catalog.models
        .filter(
          (model) =>
            !model.isLegacy && isModelListed(preferences?.visibleModels, { provider: catalog.provider, id: model.id }),
        )
        .map((model) => ({ ...model, provider: catalog.provider })),
    )
  if (!models.length) return null
  const count = models.filter((model) => !excluded.includes(orchestrationKey(model))).length
  const summary = say('{0} of {1} models Ramu may pick', { 0: count, 1: models.length })
  return (
    <SettingHighlight title={row.title}>
      <View style={{ paddingHorizontal: space.l, paddingTop: space.m, gap: space.s }}>
        <RowLabel title={say(row.title)} help={`${summary}. ${row.help ? say(row.help) : ''}`.trim()} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, paddingBottom: space.m }}>
          <Button
            title={open ? say('Hide models') : say('Choose models')}
            kind="secondary"
            size="sm"
            onPress={() => setOpen(!open)}
          />
          <Button
            title={say('All')}
            kind="ghost"
            size="sm"
            disabled={disabled || !excluded.length}
            onPress={() => host.set(row.path, [])}
          />
          <Button
            title={say('Only cheaper models')}
            kind="ghost"
            size="sm"
            disabled={disabled}
            onPress={() => host.set(row.path, cheaperModelsOnly(models))}
          />
        </View>
      </View>
      {open
        ? models.map((model, index) => {
            const key = orchestrationKey(model)
            const first = index === 0 || models[index - 1]!.provider !== model.provider
            return (
              <View key={key}>
                {first ? <SectionLabel>{providerName(model.provider)}</SectionLabel> : null}
                <ToggleRow
                  title={model.name}
                  help={say(MODEL_TIER_NOTES[modelSize(model)])}
                  value={!excluded.includes(key)}
                  disabled={disabled}
                  onChange={(on) =>
                    host.set(row.path, on ? excluded.filter((entry) => entry !== key) : [...excluded, key])
                  }
                />
              </View>
            )
          })
        : null}
    </SettingHighlight>
  )
}

/** One computer-side row, drawn from its definition and the live value. */
function HostRow({ row: source, host, disabled }: { row: SettingRow; host: Host; disabled?: boolean }) {
  const say = useSay()
  const resources = useBackgroundWork().of(host.computerId).resources
  const automaticAgents = resources?.automaticAgents
  const automaticHeavy = resources?.automaticHeavyCommands
  // Rows are written as English copy keys; they are drawn in the phone's language.
  const title = say(source.title)
  const help = source.help === undefined ? undefined : say(source.help)
  const row = source
  if (row.path === '$models.defaultBarMode' && row.kind === 'choice')
    return (
      <ModelFlowRow
        title={title}
        help={help}
        options={row.options.map((option) => ({ ...option, label: say(option.label) }))}
        disabled={disabled}
        save={(next) => host.set(row.path, next)}
      />
    )
  const value = host.read(row.path)
  if (row.path === 'notifications.reachMeOn' && row.kind === 'choice')
    return <ReachMeOnRow title={title} help={help} host={host} value={value} disabled={disabled} />
  if (row.kind === 'toggle')
    return (
      <ToggleRow
        title={title}
        help={help}
        value={toggleOn(row, value)}
        disabled={disabled}
        onChange={(next) => host.set(row.path, row.values ? (next ? row.values.on : row.values.off) : next)}
      />
    )
  if (row.kind === 'range')
    return (
      <RangeRow
        title={title}
        help={help}
        on={value === true}
        start={host.read(row.startPath)}
        end={host.read(row.endPath)}
        options={row.options}
        disabled={disabled}
        onToggle={(next) => host.set(row.path, next)}
        onStart={(next) => host.set(row.startPath, next)}
        onEnd={(next) => host.set(row.endPath, next)}
      />
    )
  if (row.kind === 'limit') {
    const { current, options } = limitChoiceState(host.read, row)
    return (
      <ChoiceRow
        title={title}
        help={help}
        value={current}
        options={options.map((option) => ({ ...option, label: say(option.label) }))}
        disabled={disabled}
        onChange={(next) => {
          for (const [path, edit] of limitChoiceEdits(next as LimitChoice, host.read, row)) host.set(path, edit)
        }}
      />
    )
  }
  if (row.kind === 'muted') return <MutedRow row={row} host={host} value={value} disabled={disabled} />
  if (row.kind === 'providers') return <ProvidersRow row={row} host={host} value={value} disabled={disabled} />
  if (row.kind === 'orchestration-models')
    return <OrchestrationModelsRow row={row} host={host} value={value} disabled={disabled} />
  if (row.kind === 'model') return <ModelStepRow row={row} host={host} value={value} disabled={disabled} />
  if (row.kind === 'work-model') return <WorkModelRow row={row} host={host} value={value} disabled={disabled} />
  if (row.kind === 'text')
    return (
      <TextRow
        title={title}
        help={help}
        placeholder={row.placeholder === undefined ? undefined : say(row.placeholder)}
        maxLength={row.maxLength}
        multiline={row.multiline}
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        onCommit={(next) => host.set(row.path, next)}
      />
    )
  const schema =
    host.state.status === 'ready' ? host.state.settings.find((s) => s.path === row.path)?.schema : undefined
  // Automatic says how many it lets run on this host, as on the desktop.
  const automatic =
    row.path === 'agentsAtOnce' ? automaticAgents : row.path === 'heavyCommandsAtOnce' ? automaticHeavy : undefined
  const options = row.options.map((option) =>
    automatic && option.value === null
      ? { ...option, label: say('Automatic ({0} on this host)', { 0: automatic }) }
      : { ...option, label: say(option.label) },
  )
  // An unset setting shows as its unset choice; choosing it removes the setting rather than storing null.
  const unset = row.unsetLabel !== undefined
  const shown =
    value === undefined && row.whenUnset !== undefined
      ? row.whenUnset
      : unset && (value === undefined || value === null)
        ? null
        : value
  return (
    <ChoiceRow
      title={title}
      help={help}
      value={shown}
      options={[
        ...(unset ? [{ value: null, label: say(row.unsetLabel!) }] : []),
        ...allowedOptions(options, schema, shown === null ? undefined : shown),
      ]}
      custom={
        row.custom
          ? {
              ...row.custom,
              label: say('Custom…'),
              save: (next: number) => host.set(row.path, next),
            }
          : undefined
      }
      disabled={disabled}
      onChange={(next) => host.set(row.path, unset && next === null ? undefined : next)}
    />
  )
}

/**
 * Reach me on: the phone, or the direct messages of a channel whose owner linked their account on this computer, by the
 * channel's name. A channel unlinked since it was chosen shows as the phone, where notices then go. Under it, each
 * linked chat app's Mute notifications.
 */
function ReachMeOnRow({
  title,
  help,
  host,
  value,
  disabled,
}: {
  title: string
  help?: string
  host: Host
  value: unknown
  disabled?: boolean
}) {
  const store = useStore()
  const say = useSay()
  const [channels, setChannels] = useState<ChannelInfo[] | null>(null)
  const [changes, setChanges] = useState(0)
  useHostChanges(host.computerId, ['channels:changed'], () => setChanges((value) => value + 1))
  useEffect(() => {
    let current = true
    store.invoke(host.computerId, 'channels.list').then(
      (summary) => current && setChannels(summary.channels),
      () => current && setChannels([]),
    )
    return () => {
      current = false
    }
  }, [host.computerId, store, changes])
  const options = reachMeOnOptions(channels ?? []).map((option) => ({
    value: option.value,
    label: say(option.label, option.values),
  }))
  const shown = channels === null || options.some((option) => option.value === value) ? value : 'phone'
  const mute = (channel: ChannelInfo, muted: boolean) =>
    void store.invoke(host.computerId, 'channels.notifications', channel.id, muted ? 'muted' : 'all').then(
      (next) => setChannels((list) => list?.map((entry) => (entry.id === next.id ? next : entry)) ?? null),
      (error: unknown) => showError(error instanceof Error ? error.message : String(error), { again: true }),
    )
  return (
    <>
      <ChoiceRow
        title={title}
        help={help}
        value={shown}
        options={options}
        disabled={disabled || channels === null}
        onChange={(next) => host.set('notifications.reachMeOn', next)}
      />
      {channels?.map(
        (channel) =>
          channel.notifications && (
            <ToggleRow
              key={channel.id}
              title={say('Mute {0} notifications', {
                0: [CHANNEL_APP_NAMES[channel.kind], channel.account].filter(Boolean).join(' '),
              })}
              help={`${say('Only a question waiting for you and a finished answer notify.')} ${say(CHANNEL_MUTE_NOTES[channel.kind])}`}
              value={channel.notifications === 'muted'}
              disabled={disabled}
              onChange={(muted) => mute(channel, muted)}
            />
          ),
      )}
    </>
  )
}

/** Explains why a computer's settings aren't on screen, with the one action that can help. */
export function HostNotice({ host, name, children }: { host: Host; name?: string; children?: ReactNode }) {
  const say = useSay()
  const { state } = host
  if (state.status === 'ready') return <>{children}</>
  return (
    <View style={{ padding: space.xl, gap: space.m, alignItems: 'center' }}>
      {state.status === 'loading' ? <Spinner /> : null}
      <T tone="text2" style={{ textAlign: 'center', lineHeight: 21 }}>
        {state.status === 'loading'
          ? name
            ? say('Loading settings from {0}…', { 0: name })
            : say('Loading settings from this computer…')
          : state.status === 'offline'
            ? name
              ? say("{0} is not reachable, so its settings can't be shown. Phone settings still work.", { 0: name })
              : say("This computer is not reachable, so its settings can't be shown. Phone settings still work.")
            : state.message}
      </T>
      {state.status === 'error' ? <Button title={say('Try again')} onPress={host.reload} /> : null}
    </View>
  )
}

/** Under a row an agent changed: a dot and the thread whose agent changed it, which opens that thread. */
function ChangeLine({ mark, computerId }: { mark?: AgentSettingMark; computerId: string }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const router = useRouter()
  if (!mark) return null
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s,
        paddingHorizontal: space.l,
        paddingBottom: space.m,
        marginTop: -space.xs,
      }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.accent }} />
      <Pressable
        accessibilityRole="link"
        style={{ flexShrink: 1 }}
        onPress={() =>
          router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(computerId, mark.taskId) } })
        }
      >
        <T size={font.caption} tone="text2" numberOfLines={1}>
          {say('Changed by an agent in {0}', { '0': mark.thread })}
        </T>
      </Pressable>
    </View>
  )
}

/** The settings one row stores: the usage-limit choice is two. */

/** A stored value in a row's own words: its choice's label, On or Off for a switch. */
function valueLabel(row: SettingRow, value: unknown, say: (text: string) => string) {
  if (row.kind === 'toggle' || typeof value === 'boolean')
    return say(toggleOn(row, value) || value === true ? 'On' : 'Off')
  if (row.kind === 'choice') {
    const option = row.options.find((entry) => entry.value === value)
    if (option) return say(option.label)
    if ((value === null || value === undefined) && row.unsetLabel) return say(row.unsetLabel)
  }
  return value === null || value === undefined ? say('Not set') : String(value)
}

/**
 * Where a row's setting lives, said only when that differs from its page: a host-only row on an every-host page names
 * its host, with a switcher when more than one host is connected, unless the page was set to that one host.
 */
function ScopeLine({
  row,
  section,
  name,
  fixed,
}: {
  row: SettingRow
  section: SettingsSection
  name: string
  fixed: boolean
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const [open, setOpen] = useState(false)
  const page = SECTION_SCOPES[section as SettingsMenuId] ?? 'everywhere'
  if (!rowNamesScope(row.path, page)) return null
  const label = rowScopeLabel(row.path, name, say)
  const switchable =
    !fixed &&
    settingScope(row.path) === 'host' &&
    store.computers.filter((computer) => computer.status === 'online').length > 1
  const text = (
    <T size={font.caption} tone="text3" numberOfLines={1} style={{ flexShrink: 1 }}>
      {label}
    </T>
  )
  return (
    <View style={{ paddingHorizontal: space.l, paddingBottom: space.s, marginTop: -space.xs, flexDirection: 'row' }}>
      {switchable ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={say('On {0}. Choose another host', { 0: label })}
            onPress={() => setOpen(true)}
            // A caption line, reaching the touch target; a long host name shortens and keeps the chevron in view.
            hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 1 }}
          >
            {text}
            <ChevronDown size={12} color={c.text3} />
          </Pressable>
          <HostSheet open={open} onClose={() => setOpen(false)} />
        </>
      ) : (
        text
      )}
    </View>
  )
}

/** How a row's last change went across hosts ("Saved on 2 of 3 · Mini offline, will apply when it's back"), with Retry. */
function WriteLine({ row, host }: { row: SettingRow; host: Host }) {
  const say = useSay()
  const { c } = useTheme()
  const last = host.write?.(row.path)
  if (!last) return null
  const status = writeStatus(writeOutcome(last.plan, last.hosts, last.failed), say)
  const dot = status.tone === 'ok' ? c.ok : status.tone === 'bad' ? c.bad : c.need
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: space.s,
        paddingHorizontal: space.l,
        paddingBottom: space.m,
        marginTop: -space.xs,
      }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: dot }} />
      <T size={font.caption} tone="text2" style={{ flexShrink: 1 }}>
        {status.text}
      </T>
      {status.retry ? <Button kind="link" size="sm" title={say('Retry')} onPress={() => host.retry(row.path)} /> : null}
    </View>
  )
}

/** Under a row changed for the offline host the page is set to: the change waits for it, with Discard. */
function HeldLine({ row, host, name }: { row: SettingRow; host: Host; name: string }) {
  const say = useSay()
  const { c } = useTheme()
  if (!host.lastKnown) return null
  const paths = rowPaths(row).filter((path) => host.held(path))
  if (!paths.length) return null
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: space.s,
        paddingHorizontal: space.l,
        paddingBottom: space.m,
        marginTop: -space.xs,
      }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.need }} />
      <T size={font.caption} tone="text2" style={{ flexShrink: 1 }}>
        {say('Will apply when {0} connects', { 0: name })}
      </T>
      <Button kind="link" size="sm" title={say('Discard')} onPress={() => host.discard(paths)} />
    </View>
  )
}

/**
 * Under an every-host row whose value differs on some hosts: how many, and **Make all match**, which gives them this
 * host's value. A host this phone may only view is counted but left alone.
 */
function DifferentLine({ row, host }: { row: SettingRow; host: Host }) {
  const say = useSay()
  if (host.state.status !== 'ready' || settingScope(row.path) !== 'everywhere') return null
  const paths = rowPaths(row).filter((path) => host.read(path) !== undefined)
  const differing = [
    ...new Map(
      paths.flatMap((path) => host.spread(path).differing).map((entry): [string, typeof entry] => [entry.id, entry]),
    ).values(),
  ]
  if (!differing.length) return null
  const values = paths.map((path) => [path, host.read(path)] as const)
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: space.m,
        paddingHorizontal: space.l,
        paddingBottom: space.m,
        marginTop: -space.xs,
      }}
    >
      <T
        size={font.caption}
        tone="text2"
        style={{ flexShrink: 1 }}
        accessibilityLabel={`${differsText(differing.length, say)}: ${differing.map((entry) => entry.name).join(', ')}`}
      >
        {differsText(differing.length, say)}
      </T>
      {differing.some((entry) => !entry.locked) ? (
        <Button
          kind="link"
          size="sm"
          title={say('Make all match')}
          onPress={() => {
            for (const entry of differing) if (!entry.locked) host.setOn(entry.id, values)
          }}
        />
      ) : null}
    </View>
  )
}

/**
 * A hybrid row's per-host overrides: each host holding its own value, with **Use shared value**, and **Override on a
 * host**, which picks a host and then its value from the setting's short list of choices.
 */
function OverrideLines({ row, host, locked }: { row: SettingRow; host: Host; locked: boolean }) {
  const say = useSay()
  const [picking, setPicking] = useState<{ id: string; name: string } | null>(null)
  const [choosingHost, setChoosingHost] = useState(false)
  // A page set to one host edits that host's own value directly.
  if (host.only || host.state.status !== 'ready' || settingScope(row.path) !== 'hybrid') return null
  const spread = host.spread(row.path)
  const schema = host.state.settings.find((setting) => setting.path === row.path)?.schema
  const choices = overrideChoices(schema)
  const others = host
    .hosts()
    .filter((entry) => entry.id !== host.computerId && entry.online && !entry.locked && entry.settings)
  if (!spread.differing.length && (!others.length || !choices.length)) return null
  return (
    <View style={{ paddingHorizontal: space.l, paddingBottom: space.m, marginTop: -space.xs, gap: space.xs }}>
      {spread.differing.map((entry) => (
        <View key={entry.id} style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.m }}>
          <T size={font.caption} tone="text2" style={{ flexShrink: 1 }}>
            {say('Override on {0}: {1}', { 0: entry.name, 1: valueLabel(row, entry.value, say) })}
          </T>
          {!entry.locked && !locked ? (
            <Button
              kind="link"
              size="sm"
              title={say('Use shared value')}
              accessibilityLabel={say('Use the shared value on {0}', { 0: entry.name })}
              onPress={() => host.setOn(entry.id, [[row.path, spread.value]])}
            />
          ) : null}
        </View>
      ))}
      {others.length && choices.length && !locked ? (
        <View style={{ alignItems: 'flex-start' }}>
          <Button kind="link" size="sm" title={say('Override on a host')} onPress={() => setChoosingHost(true)} />
        </View>
      ) : null}
      <Sheet
        open={choosingHost || !!picking}
        onClose={() => {
          setChoosingHost(false)
          setPicking(null)
        }}
        title={picking ? say('Override on {0}', { 0: picking.name }) : say('Override on a host')}
        onBack={picking ? () => setPicking(null) : undefined}
      >
        <SheetGroup>
          {picking
            ? choices.map((value) => (
                <SheetOption
                  key={String(value)}
                  title={valueLabel(row, value, say)}
                  selected={
                    host
                      .hosts()
                      .find((entry) => entry.id === picking.id)
                      ?.settings?.find((s) => s.path === row.path)?.value === value
                  }
                  onPress={() => {
                    host.setOn(picking.id, [[row.path, value]])
                    setPicking(null)
                    setChoosingHost(false)
                  }}
                />
              ))
            : others.map((entry) => (
                <SheetOption
                  key={entry.id}
                  title={entry.name}
                  onPress={() => setPicking({ id: entry.id, name: entry.name })}
                />
              ))}
        </SheetGroup>
      </Sheet>
    </View>
  )
}

/**
 * A page's groups of computer-side rows, each row with where it lives when that differs from its page, how its last
 * change went across hosts, its change line, and where other hosts differ or override it.
 */
function rowGroups(
  groups: RowGroup[],
  section: SettingsSection,
  host: Host,
  name: string,
  locked: boolean,
  language: Language,
) {
  if (host.state.status !== 'ready') return null
  const { marks } = host.state
  return groups.map((group) => (
    <View key={group.title ?? 'rows'}>
      {group.title ? <SectionLabel>{translate(language, group.title)}</SectionLabel> : null}
      <Card style={{ marginHorizontal: space.l }}>
        {group.rows.map((row, index) => (
          <View key={row.path}>
            {index ? <Divider inset={space.l} /> : null}
            <HostRow row={row} host={host} disabled={locked} />
            <ScopeLine row={row} section={section} name={name} fixed={host.only} />
            <WriteLine row={row} host={host} />
            <HeldLine row={row} host={host} name={name} />
            <ChangeLine mark={marks.find((entry) => entry.path === row.path)} computerId={host.computerId} />
            <DifferentLine row={row} host={host} />
            <OverrideLines row={row} host={host} locked={locked} />
          </View>
        ))}
      </Card>
    </View>
  ))
}

/** A section's computer-side rows in the desktop's groups. */
export function HostGroups({
  section,
  host,
  name,
  locked = false,
  withPanels = false,
}: {
  section: SettingsSection
  host: Host
  name?: string
  /** This device may read the host's settings but not change them. */
  locked?: boolean
  /** The page has panels of its own, so a host with no plain settings for it needs no notice. */
  withPanels?: boolean
}) {
  const say = useSay()
  const { language } = useStore()
  if (host.state.status !== 'ready') return <HostNotice host={host} name={name} />
  const groups = visibleGroups(section, host.state.settings, host.read)
  if (!groups.length && withPanels) return null
  if (!groups.length)
    return (
      <T tone="text2" style={{ padding: space.xl, textAlign: 'center' }}>
        {name ? say('{0} offers no settings here.', { 0: name }) : say('This computer offers no settings here.')}
      </T>
    )
  const reset = rowDefaultEdits(
    groups.flatMap((group) => group.rows),
    host.state.settings,
    host.read,
  )
  const resetPage = () =>
    Alert.alert(
      say('Reset {0} to defaults?', { '0': translate(language, sectionLabel(section)) }),
      say('Every setting on this page goes back to its default at once. Undo puts them back for a few seconds.'),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Reset'), style: 'destructive', onPress: () => host.setAll(reset) },
      ],
    )
  return (
    <>
      {rowGroups(groups, section, host, name ?? say('This computer'), locked, language)}
      <View style={{ paddingHorizontal: space.l, paddingTop: space.m, alignItems: 'flex-start' }}>
        <Button
          kind="ghost"
          icon={RotateCcw}
          title={say('Reset this page')}
          disabled={locked || !reset.length}
          onPress={resetPage}
        />
      </View>
    </>
  )
}
