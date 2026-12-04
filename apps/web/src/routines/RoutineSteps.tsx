import { useState } from 'react'
import { MAX_SCHEDULE_STEPS, type ScheduleStep } from '@ramu/shared/types'
import { emptyStep, STEP_KINDS, stepKindLabel, stepText, withStepText } from '@ramu/shared/scheduleSteps'
import { Button } from '@/components/desktop-button'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Plus, X } from '@/icons'
import { t } from '../i18n'

function placeholder(kind: ScheduleStep['kind']): string {
  // A command reads the same in every language.
  if (kind === 'check') return 'pnpm test'
  if (kind === 'approve') return t('Open a pull request with the fixes?')
  return t('Fix the easy ones.')
}

function hint(kind: ScheduleStep['kind']): string {
  if (kind === 'check')
    return t(
      "Runs in the thread's folder. If it fails, the agent gets its output to fix, twice at most, before the run fails.",
    )
  if (kind === 'approve') return t('The run waits for you in the thread and Needs you. Declining ends the run.')
  return t('Sent into the same thread once the step before has finished.')
}

/** What a schedule's run does after its prompt, each step once the one before has finished. Optional. */
export function ScheduleStepsEditor({
  steps,
  onChange,
}: {
  steps: ScheduleStep[]
  onChange: (steps: ScheduleStep[]) => void
}) {
  const [choosing, setChoosing] = useState(false)
  const replace = (index: number, step: ScheduleStep) => onChange(steps.map((entry, i) => (i === index ? step : entry)))
  return (
    <div className="schedule-wide col-span-full flex flex-col gap-3">
      {steps.map((step, index) => {
        const label = t('Step {0}: {1}', { 0: index + 2, 1: stepKindLabel(step.kind, t) })
        return (
          <div key={index} className="flex items-start gap-2">
            <label className="min-w-0 flex-1">
              {label}
              {step.kind === 'check' ? (
                <Input
                  className="font-mono"
                  value={step.command}
                  maxLength={2000}
                  placeholder={placeholder(step.kind)}
                  onChange={(e) => replace(index, withStepText(step, e.target.value))}
                />
              ) : (
                <Textarea
                  rows={2}
                  maxLength={step.kind === 'ask' ? 100000 : 2000}
                  value={stepText(step)}
                  placeholder={placeholder(step.kind)}
                  onChange={(e) => replace(index, withStepText(step, e.target.value))}
                />
              )}
              <span className="text-muted-foreground">{hint(step.kind)}</span>
            </label>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="mt-6 flex-none text-muted-foreground"
              aria-label={t('Remove {0}', { 0: label })}
              onClick={() => onChange(steps.filter((_, i) => i !== index))}
            >
              <X size={14} />
            </Button>
          </div>
        )
      })}
      {choosing ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('Add step')}>
          {STEP_KINDS.map((kind) => (
            <Button
              key={kind}
              type="button"
              size="sm"
              onClick={() => {
                onChange([...steps, emptyStep(kind)])
                setChoosing(false)
              }}
            >
              {stepKindLabel(kind, t)}
            </Button>
          ))}
          <Button type="button" size="sm" variant="ghost" onClick={() => setChoosing(false)}>
            {t('Cancel')}
          </Button>
        </div>
      ) : (
        steps.length < MAX_SCHEDULE_STEPS && (
          <Button type="button" size="sm" variant="ghost" className="self-start" onClick={() => setChoosing(true)}>
            <Plus size={14} />
            {t('Add step')}
          </Button>
        )
      )}
    </div>
  )
}
