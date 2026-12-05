import { describe, expect, it } from 'vitest'
import { grantHasSwitch, grantSettingEdit, ramuGrants, settingsAttention, type GrantInput } from '../src/grants'
import { DEFAULT_APP_PREFERENCES } from '../src/types'

const input = (change: Partial<GrantInput> = {}): GrantInput => ({
  preferences: DEFAULT_APP_PREFERENCES,
  computer: { enabled: false, available: true, permissionsMissing: false },
  testDevices: { enabled: false, installed: true },
  connectors: [],
  channels: [],
  ...change,
})
const byId = (grants: ReturnType<typeof ramuGrants>, id: string) => grants.find((grant) => grant.id === id)!

describe('What Ramu can do', () => {
  it('lists every grant with its state and a switch, or Set up where it is not set up', () => {
    const grants = ramuGrants(input())
    expect(grants.map((grant) => grant.id)).toEqual([
      'computer',
      'browser',
      'test-devices',
      'threads-start-threads',
      'access',
      'keep-working',
      'notifications',
      'morning-brief',
      'connectors',
      'channels',
    ])
    expect(byId(grants, 'computer').state).toBe('off')
    expect(grantHasSwitch(byId(grants, 'computer'))).toBe(true)
    expect(byId(grants, 'connectors').state).toBe('setup')
    expect(grantHasSwitch(byId(grants, 'connectors'))).toBe(false)
    expect(byId(grants, 'access').detail).toBe('Full access')
  })

  it('turns browser control on in one edit of its own setting', () => {
    const off = ramuGrants(input({ preferences: { ...DEFAULT_APP_PREFERENCES, browserControl: false } }))
    const browser = byId(off, 'browser')
    expect(browser.state).toBe('off')
    expect(grantHasSwitch(browser)).toBe(true)
    expect(grantSettingEdit(browser, true)).toEqual(['browserControl', true])
  })

  it('offers Set up for a computer or test devices this host has not set up', () => {
    const grants = ramuGrants(
      input({
        computer: { enabled: false, available: false, permissionsMissing: false },
        testDevices: { enabled: false, installed: false },
      }),
    )
    expect(byId(grants, 'computer')).toMatchObject({ state: 'setup', section: 'computer' })
    expect(byId(grants, 'test-devices')).toMatchObject({ state: 'setup', section: 'devices' })
  })

  it('switches notifications and the morning brief without touching other muted kinds', () => {
    const preferences = {
      ...DEFAULT_APP_PREFERENCES,
      morningBrief: 'off',
      notifications: { ...DEFAULT_APP_PREFERENCES.notifications, muted: ['check' as const] },
    }
    const grants = ramuGrants(input({ preferences }))
    expect(grantSettingEdit(byId(grants, 'morning-brief'), true)).toEqual(['morningBrief', '08:00'])
    expect(grantSettingEdit(byId(grants, 'notifications'), false)).toEqual([
      'notifications.muted',
      ['check', 'done', 'failed', 'input'],
    ])
  })

  it('lists each connector with a switch and flags one that is on but signed out', () => {
    const grants = ramuGrants(
      input({
        connectors: [
          { id: 'sentry', name: 'sentry', enabled: true, needsSignIn: true },
          { id: 'linear', name: 'linear', enabled: false, needsSignIn: false },
        ],
        channels: [{ id: 'c', kind: 'telegram', account: '@ramu_bot', linked: false }],
      }),
    )
    expect(byId(grants, 'connector:linear')).toMatchObject({
      title: 'Linear',
      state: 'off',
      control: { kind: 'connector' },
    })
    expect(byId(grants, 'connector:sentry').attention).toBe('{0} needs sign-in')
    expect(byId(grants, 'channel:c').state).toBe('setup')
    const attention = settingsAttention({ grants })
    expect(attention).toEqual([
      expect.objectContaining({ group: 'Work and tools', values: { 0: 'Sentry' }, section: 'connectors' }),
    ])
  })
})

describe('what each settings group opens on', () => {
  it('puts each item under the group whose page fixes it', () => {
    const items = settingsAttention({
      signedOut: ['Codex'],
      outdatedHosts: ['old-laptop'],
      appUpdate: '2.0.1',
    })
    expect(items.map((item) => [item.group, item.action, item.section])).toEqual([
      ['You', 'Sign in', 'providers'],
      ['Hosts and devices', 'Update', 'remote'],
      ['App', 'Update', 'about'],
    ])
  })
})
