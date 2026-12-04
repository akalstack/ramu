import type { RoutineRun, RoutineStep } from './types'

type Say = (text: string, values?: Record<string, string | number>) => string

/** The kinds of step the routine editors offer, in the order of their Add step choices. */
export const STEP_KINDS: RoutineStep['kind'][] = ['ask', 'check', 'approve']

/** A step's kind in a word; the prompt is step 1. `say` translates. */
export function stepKindLabel(kind: NonNullable<RoutineRun['step']>['kind'], say: Say): string {
  switch (kind) {
    case 'prompt':
      return say('Prompt')
    case 'ask':
      return say('Message')
    case 'check':
      return say('Check')
    case 'approve':
      return say('Approval')
  }
}

/** "Step 2 of 4: Check": where a run of a routine with steps is. */
export function runStepText(step: NonNullable<RoutineRun['step']>, say: Say): string {
  return say('Step {0} of {1}: {2}', { 0: step.at, 1: step.count, 2: stepKindLabel(step.kind, say) })
}

/** A new step of a kind, with nothing written yet. */
export function emptyStep(kind: RoutineStep['kind']): RoutineStep {
  if (kind === 'check') return { kind, command: '' }
  if (kind === 'approve') return { kind, question: '' }
  return { kind, prompt: '' }
}

/** What the person writes for a step: the message, the command or the question. */
export function stepText(step: RoutineStep): string {
  return step.kind === 'check' ? step.command : step.kind === 'approve' ? step.question : step.prompt
}

/** The step with its text replaced. */
export function withStepText(step: RoutineStep, text: string): RoutineStep {
  if (step.kind === 'check') return { ...step, command: text }
  if (step.kind === 'approve') return { ...step, question: text }
  return { ...step, prompt: text }
}
