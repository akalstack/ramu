// The routine editor's parts beyond what and when, as on the desktop: ready-made triggers from connectors (Set up for
// one not connected), a connector trigger's own fields, a reminder's heads-ups and "until done", and the routine's
// scope and monthly limit with its estimate.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { describeTiming } from '@ramu/shared/timingWords'
import {
  HEADS_UP_CHOICES,
  NEED_LABELS,
  TRIGGER_PRESETS,
  asTiming,
  estimateWords,
  headsUpWords,
  limitText,
  limitUnit,
  ruleNeeds,
  setHeadsUp,
  trackerChoices,
  untilDone,
  untimedRule,
  withLimit,
  type TriggerNeed,
  type TriggerPreset,
  type TriggerState,
} from '@ramu/shared/routineTriggers'
import type { RoutineEstimate, RoutineInput, RoutineRule } from '@ramu/shared/types'
import { Zap } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { useHostIdentities } from '../runtime/identities'
import { font, space } from '../theme'
import { Field, Stepper, TextField } from './RoutineFields'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Segmented, T, Toggle } from './ui'

type States = Record<TriggerNeed, TriggerState> | null

/** Where each connector trigger stands on the host the routine runs on; null while unread or on an older host. */
export function useTriggerStates(computerId: string, online: boolean): States {
  const store = useStore()
  const [states, setStates] = useState<States>(null)
  useEffect(() => {
    if (!online) return
    let alive = true
    store.invoke(computerId, 'routines.triggers').then(
      (next) => alive && setStates(next),
      () => alive && setStates(null),
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [computerId, online]; the store's invoke is a new function each render
  }, [computerId, online])
  return states
}

/** The issue trackers connected on a host, read once an "issue assigned to me" trigger is being edited. */
function useIssueTrackers(computerId: string, active: boolean) {
  const store = useStore()
  const [trackers, setTrackers] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    if (!active) return
    let alive = true
    store.invoke(computerId, 'issues.list', { limit: 1 }).then(
      (list) => alive && setTrackers(list.trackers),
      () => {},
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [computerId, active]; the store's invoke is a new function each render
  }, [computerId, active])
  return trackers
}

const stateOf = (need: TriggerNeed | null, states: States): TriggerState =>
  need ? (states?.[need] ?? 'set-up') : 'ready'

function ToggleLine({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingTop: space.s }}>
      <T style={{ flex: 1 }}>{label}</T>
      <Toggle value={value} onValueChange={onChange} accessibilityLabel={label} />
    </View>
  )
}

/** Ready-made triggers; one whose connector is missing opens Settings → Connectors and skills to set it up. */
export function TriggerPresetsField({ states, onUse }: { states: States; onUse: (preset: TriggerPreset) => void }) {
  const say = useSay()
  const router = useRouter()
  return (
    <Field label={say('Start from a trigger')}>
      <SheetGroup>
        {TRIGGER_PRESETS.map((preset) => {
          const state = stateOf(preset.needs, states)
          return (
            <SheetOption
              key={preset.id}
              icon={Zap}
              title={say(preset.label)}
              help={
                state === 'ready' || !preset.needs
                  ? undefined
                  : state === 'not-watched'
                    ? say('Connected, but this host cannot watch it yet')
                    : `${say(NEED_LABELS[preset.needs])} · ${say('Set up')}`
              }
              disabled={state === 'not-watched'}
              onPress={() =>
                state === 'set-up'
                  ? router.push({ pathname: '/settings/[section]', params: { section: 'connectors' } })
                  : onUse({ ...preset, name: say(preset.name) })
              }
            />
          )
        })}
      </SheetGroup>
    </Field>
  )
}

/** A connector trigger's own fields, and what it still needs on this host. */
export function ConnectorRuleFields({
  computerId,
  online,
  rule,
  states,
  onRule,
}: {
  /** The host the routine runs on, whose trackers an issue trigger can keep to. */
  computerId: string
  online: boolean
  rule: Extract<RoutineRule, { kind: 'connector' }>
  states: States
  onRule: (rule: RoutineRule) => void
}) {
  const say = useSay()
  const need = ruleNeeds(rule)
  const state = stateOf(need, states)
  const trackers = trackerChoices(useIssueTrackers(computerId, online && rule.event === 'issue-assigned'), rule.tracker)
  const keepTo = (tracker: string) => {
    const next: typeof rule = { ...rule, tracker }
    if (!tracker) delete next.tracker
    onRule(next)
  }
  return (
    <>
      {rule.event === 'issue-assigned' && trackers.length > 0 ? (
        <Field label={say('Tracker')}>
          <SheetGroup>
            {trackers.map((choice) => (
              <SheetOption
                key={choice.value}
                title={choice.value ? choice.label : say(choice.label)}
                selected={(rule.tracker ?? '') === choice.value}
                onPress={() => keepTo(choice.value)}
              />
            ))}
          </SheetGroup>
        </Field>
      ) : null}
      {rule.event === 'mail-received' ? (
        <Field label={say('From or subject contains')}>
          <TextField
            value={rule.match ?? ''}
            maxLength={200}
            placeholder={say('Any mail')}
            onChangeText={(match) => onRule({ ...rule, match })}
          />
        </Field>
      ) : null}
      {rule.event === 'meeting-soon' ? (
        <Field label={say('Minutes before it starts')}>
          <Stepper
            value={rule.minutesBefore ?? 15}
            min={5}
            max={120}
            step={5}
            onChange={(minutesBefore) => onRule({ ...rule, minutesBefore })}
          />
        </Field>
      ) : null}
      {rule.event === 'slack-reaction' ? (
        <Field label={say('Emoji')}>
          <TextField
            value={rule.emoji ?? ''}
            maxLength={100}
            placeholder="robot_face"
            onChangeText={(emoji) => onRule({ ...rule, emoji: emoji.replace(/:/g, '').trim() })}
          />
        </Field>
      ) : null}
      {need && state !== 'ready' ? (
        <T size={font.control} tone="need" accessibilityRole="alert">
          {state === 'not-watched'
            ? say('Connected, but this host cannot watch it yet. Nothing runs until it can.')
            : say(NEED_LABELS[need])}
        </T>
      ) : null}
    </>
  )
}

/** Heads-ups before each time and "until done", for a routine with a message. */
export function ReminderTimingField({
  rule,
  firstTime,
  onRule,
}: {
  rule: RoutineRule
  firstTime: number | null
  onRule: (rule: RoutineRule) => void
}) {
  const say = useSay()
  const store = useStore()
  const [before, setBefore] = useState<RoutineRule | null>(null)
  if (untimedRule(rule)) return null
  const timing = asTiming(rule, new Date().toISOString())
  if (!timing) return null
  const heads = timing.headsUp ?? []
  return (
    <Field label={say('Heads-up')}>
      {rule.kind === 'timing' ? <T tone="text2">{describeTiming(rule, say, store.language)}</T> : null}
      {HEADS_UP_CHOICES.map((minutes) => {
        const words = headsUpWords(minutes)
        return (
          <ToggleLine
            key={minutes}
            label={say(words.text, { count: words.count })}
            value={heads.includes(minutes)}
            onChange={(on) => onRule(setHeadsUp(timing, minutes, on))}
          />
        )
      })}
      <ToggleLine
        label={say('Every 30 minutes until I mark it done (24 hours at most)')}
        value={!!timing.untilDone}
        onChange={(on) => {
          if (on && firstTime !== null) {
            setBefore(rule)
            // The phone's own offset; the host reads the instant, whatever offset it carries.
            onRule(untilDone(timing, new Date(firstTime).toISOString()))
          } else if (!on) {
            const { untilDone: _done, ...rest } = timing
            onRule(before ?? rest)
            setBefore(null)
          }
        }}
      />
    </Field>
  )
}

/** Read only, a new thread every run, the identity it runs as and the monthly limit with its estimate. */
export function ScopeAndLimitField({
  computerId,
  online,
  input,
  routineId,
  sendsIntoThread,
  onChange,
}: {
  computerId: string
  online: boolean
  input: RoutineInput
  routineId?: string
  sendsIntoThread: boolean
  onChange: (next: RoutineInput) => void
}) {
  const say = useSay()
  const store = useStore()
  const identities = useHostIdentities(computerId)?.settings.identities ?? []
  const [estimate, setEstimate] = useState<RoutineEstimate | null>(null)
  const key = JSON.stringify([input.rule, input.timezone, input.settings, !!input.prompt.trim(), routineId])
  useEffect(() => {
    if (!online) return
    let alive = true
    const timer = setTimeout(() => {
      store.invoke(computerId, 'routines.estimate', input, routineId).then(
        (next) => alive && setEstimate(next),
        () => alive && setEstimate(null),
      )
    }, 300)
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on what the estimate reads, gathered in `key`
  }, [key, computerId, online])
  const billed = estimate?.billed ?? false
  return (
    <>
      <Field label={say('Scope')}>
        {sendsIntoThread ? null : (
          <ToggleLine
            label={say('Read only')}
            value={!!input.readOnly}
            onChange={(readOnly) => onChange({ ...input, readOnly })}
          />
        )}
        {sendsIntoThread ? null : (
          <ToggleLine
            label={say('New thread every run')}
            value={input.thread === 'new'}
            onChange={(on) => {
              const { thread: _thread, ...rest } = input
              onChange(on ? { ...rest, thread: 'new' } : rest)
            }}
          />
        )}
        {identities.length > 1 ? (
          <View style={{ paddingTop: space.s }}>
            <Segmented
              value={input.identityId ?? ''}
              onChange={(identityId) => {
                const { identityId: _old, ...rest } = input
                onChange(identityId ? { ...rest, identityId } : rest)
              }}
              options={[
                { key: '', label: say("Each project's own") },
                ...identities.map((identity) => ({ key: identity.id, label: identity.name })),
              ]}
            />
          </View>
        ) : null}
      </Field>
      <Field
        label={
          limitUnit(billed) === 'usd' ? say('Monthly limit (US$)') : say("Monthly limit (% of the plan's weekly limit)")
        }
      >
        <TextField
          value={limitText(input, billed)}
          keyboardType="number-pad"
          maxLength={8}
          placeholder={say('No limit')}
          onChangeText={(text) => onChange(withLimit(input, text, billed))}
        />
        {estimate ? (
          <T size={font.caption} tone="text2">
            {estimateWords(estimate, say)}
          </T>
        ) : null}
      </Field>
    </>
  )
}
