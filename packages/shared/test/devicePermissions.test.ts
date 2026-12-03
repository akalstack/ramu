import { describe, expect, it } from 'vitest'
import { missingPermissions, mayUse, pairingExpiry, type DevicePermissionsView } from '../src/devicePermissions'

const view = (permissions: Partial<DevicePermissionsView['permissions']>): DevicePermissionsView => ({
  permissions: { computer: null, browser: null, terminal: null, settings: null, agents: null, ...permissions },
  pending: [],
  blocked: [],
})

it('offers a control only while its grant is active, and never hides one on a host that cannot say', () => {
  expect(mayUse(null, 'browser', 1000)).toBe(true)
  expect(mayUse(undefined, 'browser', 1000)).toBe(true)
  expect(mayUse(view({}), 'browser', 1000)).toBe(false)
  expect(mayUse(view({ browser: { until: null } }), 'browser', 1000)).toBe(true)
  expect(mayUse(view({ browser: { until: null, session: true } }), 'browser', 1000)).toBe(true)
  expect(mayUse(view({ browser: { until: 2000 } }), 'browser', 1000)).toBe(true)
  expect(mayUse(view({ browser: { until: 500 } }), 'browser', 1000)).toBe(false)
  expect(mayUse(view({ browser: { until: null } }), 'terminal', 1000)).toBe(false)
})

describe('missingPermissions', () => {
  const now = 1_000_000
  const always = { until: null }
  const full = { computer: always, browser: always, terminal: always, settings: always }
  const mac = { form: 'computer' } as const

  it('names nothing for a device with everything, Agents or not', () => {
    expect(missingPermissions({ role: 'owner', permissions: full, os: mac }, now)).toEqual([])
    expect(missingPermissions({ role: 'owner', permissions: { ...full, agents: always }, os: mac }, now)).toEqual([])
  })

  it('names what is off or has ended, and counts a grant that is still on for a while as on', () => {
    const { terminal: _terminal, ...withoutTerminal } = full
    expect(missingPermissions({ role: 'owner', permissions: withoutTerminal, os: mac }, now)).toEqual(['terminal'])
    expect(missingPermissions({ role: 'owner', permissions: { ...full, browser: { until: now - 1 } } }, now)).toEqual([
      'browser',
    ])
    expect(
      missingPermissions({ role: 'owner', permissions: { ...full, settings: { until: null, session: true } } }, now),
    ).toEqual([])
  })

  it('never names anything for a view-only device or a linked host', () => {
    expect(missingPermissions({ role: 'viewer' }, now)).toEqual([])
    expect(missingPermissions({ role: 'owner', kind: 'host', permissions: {} }, now)).toEqual([])
  })
})

it('says when a pairing ends: soon ones in days, later ones as a date', () => {
  const now = 1_000_000_000_000
  const day = 86_400_000
  expect(pairingExpiry(now - 1, now)).toEqual({ text: 'expired' })
  expect(pairingExpiry(now + day / 2, now)).toEqual({ text: 'expires tomorrow' })
  expect(pairingExpiry(now + 5 * day, now)).toEqual({ text: 'expires in {0} days', values: { 0: 5 } })
  expect(pairingExpiry(now + 40 * day, now)).toEqual({ text: 'expires {0}', date: now + 40 * day })
})
