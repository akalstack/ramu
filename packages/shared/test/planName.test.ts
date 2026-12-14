import { describe, expect, it } from 'vitest'
import { planName } from '../src/providers/providers'

describe('planName', () => {
  it('names Claude plans as Anthropic sells them', () => {
    expect(planName('max_20x')).toBe('Ultra')
    expect(planName('max_5x')).toBe('Max')
    expect(planName('team_premium')).toBe('Team Premium')
    expect(planName('pro')).toBe('Pro')
  })

  it('reads an unknown snake_case tier without underscores', () => {
    expect(planName('max_40x')).toBe('Max 40x')
    expect(planName('enterprise_plus_seat')).toBe('Enterprise Plus Seat')
  })

  it('keeps provider-titled tiers and Codex plans readable', () => {
    expect(planName('Antigravity Starter Quota')).toBe('Antigravity Starter Quota')
    expect(planName('plus')).toBe('Plus')
    expect(planName('business')).toBe('Business')
  })
})
