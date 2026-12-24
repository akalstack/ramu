import { describe, expect, it } from 'vitest'
import { grantHasSwitch, grantSettingEdit, ramuGrants, settingsAttention, type GrantInput } from '../src/grants'
import { DEFAULT_APP_PREFERENCES } from '../src/types'

const input = (change: Partial<GrantInput> = {}): GrantInput => ({
  preferences: DEFAULT_APP_PREFERENCES,
  computer: { permissionsMissing: false },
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
      'test-devices',
      'threads-start-threads',
      'access',
      'keep-working',
      'notifications',
      'connectors',
      'channels',
    ])
    expect(byId(grants, 'test-devices').state).toBe('off')
    expect(grantHasSwitch(byId(grants, 'test-devices'))).toBe(true)
    expect(byId(grants, 'connectors').state).toBe('setup')
    expect(grantHasSwitch(byId(grants, 'connectors'))).toBe(false)
    expect(byId(grants, 'access').detail).toBe('Full access')
  })

  it('has no switch for the browser or the computer, which follow the thread’s access mode', () => {
    const ids = ramuGrants(input()).map((grant) => grant.id)
    expect(ids).not.toContain('browser')
    expect(ids).not.toContain('computer')
  })

  it('lists computer use only to finish its macOS permissions, and flags it in Tools', () => {
    const grants = ramuGrants(input({ computer: { permissionsMissing: true } }))
    const computer = byId(grants, 'computer')
    expect(computer).toMatchObject({ state: 'setup', section: 'computer', target: 'App control' })
    expect(grantHasSwitch(computer)).toBe(false)
    expect(settingsAttention({ grants })).toEqual([
      expect.objectContaining({ group: 'Tools', text: 'Computer use needs macOS permissions', section: 'computer' }),
    ])
  })

  it('offers Set up for test devices this host has not set up', () => {
    const grants = ramuGrants(input({ testDevices: { enabled: false, installed: false } }))
    expect(byId(grants, 'test-devices')).toMatchObject({ state: 'setup', section: 'devices' })
  })

  it('switches whether finished threads notify too', () => {
    const preferences = {
      ...DEFAULT_APP_PREFERENCES,
      notifications: { ...DEFAULT_APP_PREFERENCES.notifications, notifyFinished: true },
    }
    const notifications = byId(ramuGrants(input({ preferences })), 'notifications')
    expect(notifications).toMatchObject({ state: 'on', detail: 'When a thread finishes, fails or needs you' })
    expect(grantSettingEdit(notifications, false)).toEqual(['notifications.notifyFinished', false])
    expect(byId(ramuGrants(input({})), 'notifications')).toMatchObject({ state: 'off' })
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
      expect.objectContaining({ group: 'Tools', values: { 0: 'Sentry' }, section: 'connectors' }),
    ])
  })
})

describe('what each settings group opens on', () => {
  it('puts each item under the group whose page fixes it', () => {
    const items = settingsAttention({
      accountEnded: { on: '1/2/2027', device: 'host' },
      signedOut: ['Codex'],
      outdatedHosts: ['old-laptop'],
      appUpdate: '2.0.1',
    })
    expect(items.map((item) => [item.group, item.action, item.section])).toEqual([
      ['You', 'Sign in', 'account'],
      ['You', 'Sign in', 'providers'],
      ['Hosts and devices', 'Update', 'remote'],
      ['App', 'Update', 'about'],
    ])
  })
})
