import { useEffect, useState, type ReactNode } from 'react'
import { Pressable, TextInput, View } from 'react-native'
import { Minus, Plus, X } from '../icons'
import { MAX_SCHEDULE_STEPS, type ScheduleStep } from '@ramu/shared/types'
import { emptyStep, STEP_KINDS, stepKindLabel, stepText, withStepText } from '@ramu/shared/scheduleSteps'
import { font, radius, space, useTheme } from '../theme'
import { WEEKDAYS, parseTime, shiftTime, type Lang } from '../runtime/scheduleModel'
import { T, tap } from './ui'
import { useSay } from '../i18n'

/** A small caption above a form control. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <T size={font.caption} weight="600" tone="muted" style={{ letterSpacing: 0.3, textTransform: 'uppercase' }}>
        {label}
      </T>
      {children}
    </View>
  )
}

export function TextField(props: {
  value: string
  onChangeText: (text: string) => void
  placeholder?: string
  multiline?: boolean
  maxLength?: number
  keyboardType?: 'default' | 'number-pad'
}) {
  const { c } = useTheme()
  return (
    <TextInput
      {...props}
      placeholderTextColor={c.placeholder}
      style={{
        color: c.text,
        fontSize: font.body,
        backgroundColor: c.raised2,
        borderRadius: radius.m,
        paddingHorizontal: space.l,
        paddingVertical: space.m,
        minHeight: props.multiline ? 96 : 46,
        textAlignVertical: props.multiline ? 'top' : 'center',
      }}
    />
  )
}

function StepButton({ icon: I, label, onPress }: { icon: typeof Plus; label: string; onPress: () => void }) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={() => {
        tap()
        onPress()
      }}
      style={({ pressed }) => ({
        width: 40,
        height: 40,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? c.pressed : c.fill,
      })}
    >
      <I size={18} color={c.text} />
    </Pressable>
  )
}

/** A number with minus and plus buttons. */
export function Stepper({
  value,
  onChange,
  min,
  max,
  step = 1,
  format,
}: {
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  step?: number
  format?: (value: number) => string
}) {
  const say = useSay()
  const move = (by: number) => onChange(Math.min(max, Math.max(min, value + by)))
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
      <StepButton icon={Minus} label={say('Decrease')} onPress={() => move(-step)} />
      <T weight="600" style={{ minWidth: 40, textAlign: 'center' }}>
        {format ? format(value) : String(value)}
      </T>
      <StepButton icon={Plus} label={say('Increase')} onPress={() => move(step)} />
    </View>
  )
}

/** "09:00" typed or nudged by 15 minutes. Only a valid time is passed on. */
export function TimeField({ value, onChange }: { value: string; onChange: (time: string) => void }) {
  const say = useSay()
  const { c } = useTheme()
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const commit = () => {
    const parsed = parseTime(text)
    if (parsed) onChange(parsed)
    else setText(value)
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
      <StepButton icon={Minus} label={say('Earlier')} onPress={() => onChange(shiftTime(value, -15))} />
      <TextInput
        value={text}
        onChangeText={setText}
        onBlur={commit}
        onSubmitEditing={commit}
        keyboardType="numbers-and-punctuation"
        maxLength={5}
        returnKeyType="done"
        style={{
          width: 88,
          height: 46,
          textAlign: 'center',
          color: c.text,
          fontSize: font.heading,
          fontWeight: '600',
          backgroundColor: c.raised2,
          borderRadius: radius.m,
        }}
      />
      <StepButton icon={Plus} label={say('Later')} onPress={() => onChange(shiftTime(value, 15))} />
    </View>
  )
}

/** Seven round day buttons, Monday first. */
export function WeekdayPicker({
  value,
  onToggle,
  lang,
}: {
  value: number[]
  onToggle: (day: number) => void
  lang: Lang
}) {
  const { c } = useTheme()
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      {WEEKDAYS.map((w) => {
        const on = value.includes(w.day)
        return (
          <Pressable
            key={w.day}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={w.long[lang]}
            onPress={() => {
              tap()
              onToggle(w.day)
            }}
            style={{
              width: 42,
              height: 42,
              borderRadius: 21,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: on ? c.accentSoft : c.raised2,
            }}
          >
            <T weight="600" size={font.control} style={{ color: on ? c.accent : c.soft }}>
              {w.short[lang]}
            </T>
          </Pressable>
        )
      })}
    </View>
  )
}

type Say = (text: string, values?: Record<string, string | number>) => string

function stepPlaceholder(kind: ScheduleStep['kind'], say: Say): string {
  // A command reads the same in every language.
  if (kind === 'check') return 'pnpm test'
  return kind === 'approve' ? say('Open a pull request with the fixes?') : say('Fix the easy ones.')
}

function stepHint(kind: ScheduleStep['kind'], say: Say): string {
  if (kind === 'check')
    return say(
      "Runs in the thread's folder. If it fails, the agent gets its output to fix, twice at most, before the run fails.",
    )
  if (kind === 'approve') return say('The run waits for you in the thread and Needs you. Declining ends the run.')
  return say('Sent into the same thread once the step before has finished.')
}

/** What a schedule's run does after its prompt, each step once the one before has finished. Optional. */
export function StepsField({ steps, onChange }: { steps: ScheduleStep[]; onChange: (steps: ScheduleStep[]) => void }) {
  const { c } = useTheme()
  const say = useSay()
  const [choosing, setChoosing] = useState(false)
  const replace = (index: number, step: ScheduleStep) => onChange(steps.map((entry, i) => (i === index ? step : entry)))
  const chip = (label: string, onPress: () => void, accent = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      hitSlop={6}
      onPress={() => {
        tap()
        onPress()
      }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        minHeight: 40,
        paddingHorizontal: space.l,
        borderRadius: radius.full,
        backgroundColor: pressed ? c.pressed : c.raised2,
      })}
    >
      {accent ? <Plus size={16} color={c.accent} /> : null}
      <T weight="600" tone={accent ? 'accent' : 'text'}>
        {label}
      </T>
    </Pressable>
  )
  return (
    <View style={{ gap: space.l }}>
      {steps.map((step, index) => {
        const label = say('Step {0}: {1}', { 0: index + 2, 1: stepKindLabel(step.kind, say) })
        return (
          <View key={index} style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
              <T
                size={font.caption}
                weight="600"
                tone="muted"
                style={{ flex: 1, letterSpacing: 0.3, textTransform: 'uppercase' }}
              >
                {label}
              </T>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={say('Remove {0}', { 0: label })}
                hitSlop={8}
                onPress={() => {
                  tap()
                  onChange(steps.filter((_, i) => i !== index))
                }}
                style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
              >
                <X size={18} color={c.soft} />
              </Pressable>
            </View>
            <TextField
              multiline={step.kind === 'ask'}
              value={stepText(step)}
              maxLength={step.kind === 'ask' ? 100_000 : 2000}
              placeholder={stepPlaceholder(step.kind, say)}
              onChangeText={(text) => replace(index, withStepText(step, text))}
            />
            <T size={font.caption} tone="muted">
              {stepHint(step.kind, say)}
            </T>
          </View>
        )
      })}
      {choosing ? (
        <View accessibilityLabel={say('Add step')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
          {STEP_KINDS.map((kind) =>
            chip(stepKindLabel(kind, say), () => {
              onChange([...steps, emptyStep(kind)])
              setChoosing(false)
            }),
          )}
          {chip(say('Cancel'), () => setChoosing(false))}
        </View>
      ) : steps.length < MAX_SCHEDULE_STEPS ? (
        <View style={{ alignSelf: 'flex-start' }}>{chip(say('Add step'), () => setChoosing(true), true)}</View>
      ) : null}
    </View>
  )
}
