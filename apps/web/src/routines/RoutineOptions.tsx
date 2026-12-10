// The parts of the routine editor beyond what and when: ready-made triggers from connectors (with Set up for one not
// connected), a connector trigger's own fields, a reminder's heads-ups and "until done", and the routine's scope and
// monthly limit with its estimate.
import { useEffect, useState } from 'react'
import { Input } from '@/components/desktop-input'
import { DateTime } from 'luxon'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { Dropdown } from '../Menu'
import { currentLanguage, t } from '../i18n'
import { openToolSettings } from '../connectors/openToolSettings'
import { useIdentities } from '../workspace/identities'
import { invokerFor } from '../ipc'
import { describeTiming } from '@ramu/shared/timingWords'
import {
  HEADS_UP_CHOICES,
  NEED_LABELS,
  TRIGGER_PRESETS,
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
  type TriggerPreset,
  type TriggerState,
} from '@ramu/shared/routineTriggers'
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

/** A preset's standing: one that needs nothing is always ready, and an unread host counts as not set up. */
export const presetState = (preset: Pick<TriggerPreset, 'needs'>, states: TriggerStates): TriggerState =>
  preset.needs ? (states?.[preset.needs] ?? 'set-up') : 'ready'

/** Ready-made triggers, each with **Use**, or **Set up** when what it needs is not connected on the host. */
export function TriggerPresets({
  states,
  disabled,
  onUse,
}: {
  states: TriggerStates
  disabled: boolean
  onUse: (preset: TriggerPreset) => void
}) {
  const [all, setAll] = useState(false)
  const standing = TRIGGER_PRESETS.map((preset) => ({ preset, state: presetState(preset, states) }))
  // Triggers that are ready come first; the ones needing a connector stay folded so the choice is short.
  const ready = standing.filter((entry) => entry.state === 'ready')
  const shown = all ? [...ready, ...standing.filter((entry) => entry.state !== 'ready')] : ready
  const hidden = standing.length - ready.length
  return (
    <div className="routine-wide col-span-full grid gap-1.5" role="group" aria-label={t('Start from a trigger')}>
      <span className="text-caption">{t('Start from a trigger')}</span>
      <ul className="m-0 grid list-none gap-1 p-0 min-[640px]:grid-cols-2">
        {shown.map(({ preset, state }) => {
          return (
            <li
              key={preset.id}
              className="flex min-w-0 items-center gap-2 rounded-(--radius-s) bg-(--field) px-2.5 py-1.5 text-control"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate">{t(preset.label)}</span>
                {state !== 'ready' && preset.needs && (
                  <span className="block text-caption text-muted-foreground">
                    {state === 'not-watched'
                      ? t('Connected, but this host cannot watch it yet')
                      : t(NEED_LABELS[preset.needs])}
                  </span>
                )}
              </span>
              {state === 'set-up' ? (
                <Button size="xs" variant="ghost" type="button" onClick={() => openToolSettings('connectors')}>
                  {t('Set up')}
                </Button>
              ) : (
                <Button
                  size="xs"
                  variant="ghost"
                  type="button"
                  disabled={disabled || state !== 'ready'}
                  aria-label={t('Use {0}', { 0: t(preset.label) })}
                  onClick={() => onUse(preset)}
                >
                  {t('Use')}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      {hidden > 0 && (
        <Button size="xs" variant="ghost" type="button" className="justify-self-start" onClick={() => setAll(!all)}>
          {all ? t('Show fewer triggers') : t('{0} more triggers need a connector', { 0: hidden })}
        </Button>
      )}
    </div>
  )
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
        <label>
          {t('Tracker')}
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
        </label>
      )}
      {rule.event === 'mail-received' && (
        <label>
          {t('From or subject contains')}
          <Input
            value={rule.match ?? ''}
            maxLength={200}
            placeholder={t('Any mail')}
            onChange={(e) => onRule({ ...rule, match: e.target.value })}
          />
        </label>
      )}
      {rule.event === 'meeting-soon' && (
        <label>
          {t('Minutes before it starts')}
          <Input
            type="number"
            min={1}
            max={1440}
            value={rule.minutesBefore ?? 15}
            onChange={(e) => onRule({ ...rule, minutesBefore: Number(e.target.value) })}
          />
        </label>
      )}
      {rule.event === 'slack-reaction' && (
        <label>
          {t('Emoji')}
          <Input
            value={rule.emoji ?? ''}
            maxLength={100}
            placeholder="robot_face"
            onChange={(e) => onRule({ ...rule, emoji: e.target.value.replace(/:/g, '').trim() })}
          />
        </label>
      )}
      {need && state !== 'ready' && (
        <div className="routine-wide col-span-full flex flex-wrap items-center gap-2 text-caption" role="status">
          <span className="min-w-0 flex-1">
            {state === 'not-watched'
              ? t('Connected, but this host cannot watch it yet. Nothing runs until it can.')
              : t(NEED_LABELS[need])}
          </span>
          {state === 'set-up' && (
            <Button size="xs" type="button" onClick={() => openToolSettings('connectors')}>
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
    <div className="routine-wide col-span-full grid gap-2">
      {rule.kind === 'timing' && (
        <span className="text-caption text-muted-foreground">
          {describeTiming(rule, (text, values) => t(text, values), currentLanguage())}
        </span>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-caption" role="group" aria-label={t('Heads-up')}>
        <span>{t('Heads-up')}</span>
        {HEADS_UP_CHOICES.map((minutes) => {
          const words = headsUpWords(minutes)
          return (
            <label key={minutes} className="flex-row! items-center">
              <Checkbox
                checked={heads.includes(minutes)}
                onCheckedChange={(checked) => onRule(setHeadsUp(timing, minutes, checked === true))}
              />
              {t(words.text, { count: words.count })}
            </label>
          )
        })}
      </div>
      <label className="flex-row! items-center text-caption">
        <Checkbox
          checked={!!timing.untilDone}
          disabled={!timing.untilDone && firstTime === null}
          onCheckedChange={(checked) => {
            if (checked === true && firstTime !== null) {
              setBefore(rule)
              onRule(untilDone(timing, DateTime.fromMillis(firstTime, { zone: timezone }).toISO()!))
            } else if (checked !== true) {
              const { untilDone: _done, ...rest } = timing
              onRule(before ?? rest)
              setBefore(null)
            }
          }}
        />
        {t('Every 30 minutes until I mark it done (24 hours at most)')}
      </label>
    </div>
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
      void invokerFor(hostId)('routines.estimate', input, routineId).then(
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
  return (
    <>
      <div className="routine-wide col-span-full flex flex-wrap gap-x-5 gap-y-2 text-caption">
        <label
          className="flex-row! items-center"
          title={t('Its threads can read but not change files or run commands that write.')}
        >
          <Checkbox
            checked={!!input.readOnly}
            disabled={sendsIntoThread}
            onCheckedChange={(checked) => onChange({ ...input, readOnly: checked === true })}
          />
          {t('Read only')}
        </label>
        {!sendsIntoThread && (
          <label className="flex-row! items-center">
            <Checkbox
              checked={input.thread === 'new'}
              onCheckedChange={(checked) => {
                const { thread: _thread, ...rest } = input
                onChange(checked === true ? { ...rest, thread: 'new' } : rest)
              }}
            />
            {t('New thread every run')}
          </label>
        )}
      </div>
      {identities.length > 1 && (
        <label>
          {t('Identity')}
          <Dropdown
            label={t('Identity')}
            value={input.identityId ?? ''}
            onChange={(identityId) => {
              const { identityId: _old, ...rest } = input
              onChange(identityId ? { ...rest, identityId } : rest)
            }}
            options={[
              { value: '', label: t("Each project's own") },
              ...identities.map((identity) => ({ value: identity.id, label: identity.name })),
            ]}
          />
        </label>
      )}
      <label>
        {limitUnit(billed) === 'usd' ? t('Monthly limit (US$)') : t("Monthly limit (% of the plan's weekly limit)")}
        <Input
          type="number"
          min={limitUnit(billed) === 'usd' ? 0.01 : 0.1}
          max={limitUnit(billed) === 'usd' ? 100000 : 100}
          step={limitUnit(billed) === 'usd' ? 1 : 0.5}
          placeholder={t('No limit')}
          value={limitText(input, billed)}
          onChange={(e) => onChange(withLimit(input, e.target.value, billed))}
        />
        {estimate && (
          <span className="muted text-muted-foreground small text-caption">
            {estimateWords(estimate, (text, values) => t(text, values))}
          </span>
        )}
      </label>
    </>
  )
}
