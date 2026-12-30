// The parts of the routine editor beyond what and when: a connector trigger's own fields (with Set up for one not
// connected), a reminder's heads-ups and "until done", and the routine's scope and monthly limit with its estimate.
import { useEffect, useState } from 'react'
import { Input } from '@/components/desktop-input'
import { DateTime } from 'luxon'
import { Button } from '@/components/desktop-button'
import { ChoiceChip, ChoiceChips } from '@/components/choice-group'
import { Dropdown } from '../Menu'
import { t } from '../i18n'
import { openToolSettings } from '../connectors/openToolSettings'
import { useIdentities } from '../workspace/identities'
import { invokerFor } from '../ipc'
import { FormRow, FormSwitch } from './FormCard'
import {
  HEADS_UP_CHOICES,
  NEED_LABELS,
  asTiming,
  headsUpWords,
  ruleNeeds,
  setHeadsUp,
  untilDone,
  estimateWords,
  limitText,
  limitUnit,
  withLimit,
  untimedRule,
  trackerChoices,
  type TriggerNeed,
  type TriggerState,
} from '@ramu/shared/routineTriggers'
import { routineNameFor } from '@ramu/shared/routineStarts'
import type { RoutineEstimate, RoutineInput, RoutineRule } from '@ramu/shared/types'

export type TriggerStates = Record<TriggerNeed, TriggerState> | null

/** Where each connector trigger stands on the host the routine runs on; null while unread or on an older host. */
export function useTriggerStates(hostId: string): TriggerStates {
  const [states, setStates] = useState<TriggerStates>(null)
  useEffect(() => {
    let disposed = false
    void invokerFor(hostId)('routines.triggers').then(
      (next) => !disposed && setStates(next),
      () => !disposed && setStates(null),
    )
    return () => {
      disposed = true
    }
  }, [hostId])
  return states
}

/** The issue trackers connected on a host, read once an "issue assigned to me" trigger is being edited. */
function useIssueTrackers(hostId: string, active: boolean) {
  const [trackers, setTrackers] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    if (!active) return
    let disposed = false
    void invokerFor(hostId)('issues.list', { limit: 1 }).then(
      (list) => !disposed && setTrackers(list.trackers),
      () => {},
    )
    return () => {
      disposed = true
    }
  }, [hostId, active])
  return trackers
}

/** A connector trigger's own fields, and **Set up** while its connector is missing. */
export function ConnectorFields({
  hostId,
  rule,
  states,
  onRule,
}: {
  /** The host the routine runs on, whose trackers an issue trigger can keep to. */
  hostId: string
  rule: Extract<RoutineRule, { kind: 'connector' }>
  states: TriggerStates
  onRule: (rule: RoutineRule) => void
}) {
  const need = ruleNeeds(rule)
  const state = need ? (states?.[need] ?? 'set-up') : 'ready'
  const trackers = trackerChoices(useIssueTrackers(hostId, rule.event === 'issue-assigned'), rule.tracker)
  return (
    <>
      {rule.event === 'issue-assigned' && trackers.length > 0 && (
        <FormRow label={t('Tracker')}>
          <Dropdown
            label={t('Tracker')}
            value={rule.tracker ?? ''}
            onChange={(tracker) => {
              const next: typeof rule = { ...rule, tracker }
              if (!tracker) delete next.tracker
              onRule(next)
            }}
            options={trackers.map((choice) => ({ ...choice, label: choice.value ? choice.label : t(choice.label) }))}
          />
        </FormRow>
      )}
      {rule.event === 'mail-received' && (
        <FormRow label={t('From or subject contains')}>
          <Input
            aria-label={t('From or subject contains')}
            className="w-56"
            value={rule.match ?? ''}
            maxLength={200}
            placeholder={t('Any mail')}
            onChange={(e) => onRule({ ...rule, match: e.target.value })}
          />
        </FormRow>
      )}
      {rule.event === 'meeting-soon' && (
        <FormRow label={t('Minutes before it starts')}>
          <Input
            aria-label={t('Minutes before it starts')}
            className="w-24"
            type="number"
            min={1}
            max={1440}
            value={rule.minutesBefore ?? 15}
            onChange={(e) => onRule({ ...rule, minutesBefore: Number(e.target.value) })}
          />
        </FormRow>
      )}
      {rule.event === 'slack-reaction' && (
        <FormRow label={t('Emoji')}>
          <Input
            aria-label={t('Emoji')}
            className="w-40"
            value={rule.emoji ?? ''}
            maxLength={100}
            placeholder="robot_face"
            onChange={(e) => onRule({ ...rule, emoji: e.target.value.replace(/:/g, '').trim() })}
          />
        </FormRow>
      )}
      {need && state !== 'ready' && (
        <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5 text-caption" role="status">
          <span className="min-w-0 flex-1">
            {state === 'not-watched'
              ? t('Connected, but this host cannot watch it yet. Nothing runs until it can.')
              : t(NEED_LABELS[need])}
          </span>
          {state === 'set-up' && (
            <Button size="xs" type="button" onClick={() => openToolSettings('connectors', undefined, hostId)}>
              {t('Set up')}
            </Button>
          )}
        </div>
      )}
    </>
  )
}

/**
 * A routine with a message gets heads-ups before each time and "until done". Either one carries the times over to a
 * timing rule, which is what holds them; "until done" remembers the rule it replaced, so turning it off restores it.
 */
export function ReminderTiming({
  rule,
  timezone,
  firstTime,
  onRule,
}: {
  rule: RoutineRule
  timezone: string
  /** The next time the rule fires, which "until done" repeats from. */
  firstTime: number | null
  onRule: (rule: RoutineRule) => void
}) {
  const [before, setBefore] = useState<RoutineRule | null>(null)
  if (untimedRule(rule)) return null
  const start = () => DateTime.now().setZone(timezone).toISO()!
  const timing = asTiming(rule, start())
  if (!timing) return null
  const heads = timing.headsUp ?? []
  return (
    <>
      <FormRow label={t('Heads-up')}>
        <ChoiceChips
          size="sm"
          multiple
          aria-label={t('Heads-up')}
          value={heads.map(String)}
          onValueChange={(values) => {
            const pressed = HEADS_UP_CHOICES.find(
              (minutes) => values.includes(String(minutes)) !== heads.includes(minutes),
            )
            if (pressed !== undefined) onRule(setHeadsUp(timing, pressed, !heads.includes(pressed)))
          }}
        >
          {HEADS_UP_CHOICES.map((minutes) => {
            const words = headsUpWords(minutes)
            return (
              <ChoiceChip key={minutes} value={String(minutes)}>
                {t(words.text, { count: words.count })}
              </ChoiceChip>
            )
          })}
        </ChoiceChips>
      </FormRow>
      <FormSwitch
        label={t('Until I mark it done')}
        hint={t('Every 30 minutes, 24 hours at most')}
        checked={!!timing.untilDone}
        disabled={!timing.untilDone && firstTime === null}
        onChange={(checked) => {
          if (checked && firstTime !== null) {
            setBefore(rule)
            onRule(untilDone(timing, DateTime.fromMillis(firstTime, { zone: timezone }).toISO()!))
          } else if (!checked) {
            const { untilDone: _done, ...rest } = timing
            onRule(before ?? rest)
            setBefore(null)
          }
        }}
      />
    </>
  )
}

/** Who and what the routine's runs may touch, and the most they may use in a month, with what a month would cost. */
export function RoutineScope({
  input,
  hostId,
  routineId,
  sendsIntoThread,
  onChange,
}: {
  input: RoutineInput
  hostId: string
  routineId?: string
  sendsIntoThread: boolean
  onChange: (next: RoutineInput) => void
}) {
  const identities = useIdentities(hostId)?.settings.identities ?? []
  const [estimate, setEstimate] = useState<RoutineEstimate | null>(null)
  // The estimate follows what changes it: the times, the model's login, and whether there is any work at all.
  const key = JSON.stringify([input.rule, input.timezone, input.settings, !!input.prompt.trim(), routineId])
  useEffect(() => {
    let disposed = false
    const timer = setTimeout(() => {
      // The estimate is read before a name is written, which the host requires of a routine.
      const named = { ...input, name: routineNameFor(input) || 'Routine' }
      void invokerFor(hostId)('routines.estimate', named, routineId).then(
        (next) => !disposed && setEstimate(next),
        () => !disposed && setEstimate(null),
      )
    }, 300)
    return () => {
      disposed = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on what the estimate reads, gathered in `key`
  }, [key, hostId])
  const billed = estimate?.billed ?? false
  const limitLabel =
    limitUnit(billed) === 'usd' ? t('Monthly limit (US$)') : t("Monthly limit (% of the plan's weekly limit)")
  return (
    <>
      <FormSwitch
        label={t('Read only')}
        hint={t('Its threads can read but not change files or run commands that write.')}
        checked={!!input.readOnly}
        disabled={sendsIntoThread}
        onChange={(readOnly) => onChange({ ...input, readOnly })}
      />
      {!sendsIntoThread && (
        <FormSwitch
          label={t('New thread every run')}
          checked={input.thread === 'new'}
          onChange={(checked) => {
            const { thread: _thread, ...rest } = input
            onChange(checked ? { ...rest, thread: 'new' } : rest)
          }}
        />
      )}
      {identities.length > 1 && (
        <FormRow label={t('Identity')}>
          <Dropdown
            label={t('Identity')}
            value={input.identityId ?? ''}
            onChange={(identityId) => {
              const { identityId: _old, ...rest } = input
              onChange(identityId ? { ...rest, identityId } : rest)
            }}
            options={[
              { value: '', label: t("Each repository's own") },
              ...identities.map((identity) => ({ value: identity.id, label: identity.name })),
            ]}
          />
        </FormRow>
      )}
      <FormRow label={limitLabel} hint={estimate && estimateWords(estimate, (text, values) => t(text, values))}>
        <Input
          aria-label={limitLabel}
          className="w-28"
          type="number"
          min={limitUnit(billed) === 'usd' ? 0.01 : 0.1}
          max={limitUnit(billed) === 'usd' ? 100000 : 100}
          step={limitUnit(billed) === 'usd' ? 1 : 0.5}
          placeholder={t('No limit')}
          value={limitText(input, billed)}
          onChange={(e) => onChange(withLimit(input, e.target.value, billed))}
        />
      </FormRow>
    </>
  )
}
