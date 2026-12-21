import { expect, it } from 'vitest'
import { planProgress } from '../src/chat/planSteps'

const step = (content: string, status: 'completed' | 'in_progress' | 'pending') => ({ content, status })

it('counts the steps done and names the one under way, or the next', () => {
  expect(planProgress([step('a', 'completed'), step('b', 'pending'), step('c', 'in_progress')])).toEqual({
    done: 1,
    total: 3,
    step: 'c',
  })
  expect(planProgress([step('a', 'completed'), step('b', 'pending')])?.step).toBe('b')
})

it('says nothing without a plan or once every step is done', () => {
  expect(planProgress(null)).toBeNull()
  expect(planProgress([])).toBeNull()
  expect(planProgress([step('a', 'completed')])).toBeNull()
})
