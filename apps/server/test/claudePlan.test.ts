// Claude's `auth status` reports a Max 20x subscription only as `max`; the login's account file tells it is Ultra.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { planName } from '@ramu/shared/providers/providers'
import { claudeAccount } from '../src/providers/adapters/claude-code'

it('names a Max 20x login Ultra and a Max 5x login Max, from the account file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-claude-plan-'))
  try {
    const login = (oauthAccount: object) => {
      writeFileSync(join(dir, '.claude.json'), JSON.stringify({ oauthAccount }))
      return claudeAccount({ CLAUDE_CONFIG_DIR: dir })
    }
    const ultra = login({ accountUuid: 'u1', organizationRateLimitTier: 'default_claude_max_20x' })
    expect(ultra).toEqual({ accountKey: 'u1', tier: 'max_20x' })
    expect(planName(ultra.tier!)).toBe('Ultra')
    expect(planName(login({ organizationRateLimitTier: 'default_claude_max_5x' }).tier!)).toBe('Max')
    expect(login({ organizationRateLimitTier: 'default_raven' }).tier).toBeUndefined()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('reads a Team or Enterprise seat type from the account file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-claude-plan-'))
  try {
    const login = (oauthAccount: object) => {
      writeFileSync(join(dir, '.claude.json'), JSON.stringify({ oauthAccount }))
      return claudeAccount({ CLAUDE_CONFIG_DIR: dir }).tier
    }
    // A real Team login: its rate limit tier names no plan, its seat tier does.
    const standard = login({ seatTier: 'team_standard', organizationRateLimitTier: 'default_raven' })
    expect(standard).toBe('team_standard')
    expect(planName(standard!)).toBe('Team Standard')
    expect(planName(login({ seatTier: 'team_premium' })!)).toBe('Team Premium')
    expect(login({ seatTier: 'enterprise_premium' })).toBe('enterprise_premium')
    expect(login({ seatTier: 'something_else' })).toBeUndefined()
    expect(planName('team')).toBe('Team')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('keys a login by its account and organization, so one person on two plans is two logins', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-claude-plan-'))
  try {
    const login = (oauthAccount: object) => {
      writeFileSync(join(dir, '.claude.json'), JSON.stringify({ oauthAccount }))
      return claudeAccount({ CLAUDE_CONFIG_DIR: dir }).accountKey
    }
    const personal = login({ accountUuid: 'u1', organizationUuid: 'personal', emailAddress: 'a@example.com' })
    const team = login({ accountUuid: 'u1', organizationUuid: 'team', emailAddress: 'a@example.com' })
    expect(personal).toBe('u1:personal')
    expect(team).not.toBe(personal)
    expect(login({ accountUuid: 'u1', organizationUuid: 'personal' })).toBe(personal)
    // A file without the organization still keys by the account.
    expect(login({ accountUuid: 'u1' })).toBe('u1')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
