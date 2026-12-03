import { expect, it } from 'vitest'
import { emptyStep, runStepText, STEP_KINDS, stepText, withStepText } from '../src/scheduleSteps'
import { translate } from '../src/i18n'

it('says which step a run is on, in either language', () => {
  const step = { at: 2, count: 4, kind: 'check' as const }
  expect(runStepText(step, (text, values) => translate('en', text, values))).toBe('Step 2 of 4: Check')
  expect(runStepText({ ...step, kind: 'prompt' }, (text, values) => translate('id', text, values))).toBe(
    'Langkah 2 dari 4: Prompt',
  )
})

it('edits the text each kind of step keeps', () => {
  for (const kind of STEP_KINDS) {
    const step = withStepText(emptyStep(kind), 'pnpm test')
    expect(step.kind).toBe(kind)
    expect(stepText(step)).toBe('pnpm test')
  }
  expect(withStepText(emptyStep('check'), 'pnpm test')).toEqual({ kind: 'check', command: 'pnpm test' })
})
