import { describe, expect, it } from 'vitest'
import { pullRequestCardOpen, pullRequestNeedsAttention } from '../src/sidebar/scm/pullRequestCard'

const check = (state: 'success' | 'pending' | 'failure') => ({ name: 'c', state }) as never

describe('pull request card', () => {
  it('needs attention for a failing check or requested changes only', () => {
    expect(pullRequestNeedsAttention({ checks: [check('success'), check('pending')], reviewDecision: null })).toBe(
      false,
    )
    expect(pullRequestNeedsAttention({ checks: [check('failure')], reviewDecision: null })).toBe(true)
    expect(pullRequestNeedsAttention({ checks: [], reviewDecision: 'changes-requested' })).toBe(true)
    expect(pullRequestNeedsAttention({ checks: [], reviewDecision: 'approved' })).toBe(false)
  })

  it('opens by itself only for attention, and the saved choice wins', () => {
    expect(pullRequestCardOpen(null, false)).toBe(false)
    expect(pullRequestCardOpen(null, true)).toBe(true)
    expect(pullRequestCardOpen('closed', true)).toBe(false)
    expect(pullRequestCardOpen('open', false)).toBe(true)
  })
})
