import { ADMINISTER_BLOCK_NOTE, ADMINISTER_REFUSAL, type AdministerBlock } from '@ramu/shared/devicePermissions'
import { administerBlockField, assertAdminister } from '../src/ipc/administer'
import { expect, it } from 'vitest'
import {
  administerBlock,
  encryptedConnection,
  mayAdministerIntegrations,
  trustedNetworkConnection,
} from '../src/remote/access'
import type { DeviceInfo } from '../src/remote/devices'

const device = (over: Partial<DeviceInfo> = {}) =>
  ({ id: 'phone', name: 'Phone', role: 'owner', ...over }) as DeviceInfo
const granted = (id: string, permission: string) => id === 'phone' && permission === 'settings'
const none = () => false

it('the person on the host can always set up its providers, accounts and connections', () => {
  expect(mayAdministerIntegrations({ network: false }, none)).toBe(true)
})

it('another device needs full access, Change settings and an encrypted connection', () => {
  expect(mayAdministerIntegrations({ network: true, device: device(), encrypted: true }, granted)).toBe(true)
  // Each missing piece refuses on its own.
  expect(mayAdministerIntegrations({ network: true, device: device(), encrypted: true }, none)).toBe(false)
  expect(mayAdministerIntegrations({ network: true, device: device(), encrypted: false }, granted)).toBe(false)
  expect(
    mayAdministerIntegrations({ network: true, device: device({ role: 'viewer' }), encrypted: true }, granted),
  ).toBe(false)
  expect(mayAdministerIntegrations({ network: true, device: device({ kind: 'host' }), encrypted: true }, granted)).toBe(
    false,
  )
  expect(mayAdministerIntegrations({ network: true, encrypted: true }, granted)).toBe(false)
})

it('a connection is encrypted over TLS, from this computer (where tunnels arrive) or over Tailscale', () => {
  expect(encryptedConnection({ encrypted: true, remoteAddress: '192.168.1.20' })).toBe(true)
  expect(encryptedConnection({ remoteAddress: '127.0.0.1' })).toBe(true)
  expect(encryptedConnection({ remoteAddress: '::1' })).toBe(true)
  expect(encryptedConnection({ remoteAddress: '::ffff:100.101.5.9' })).toBe(true)
  expect(encryptedConnection({ remoteAddress: 'fd7a:115c:a1e0::1' })).toBe(true)
  // Plain HTTP on a trusted network, or an address only near Tailscale's range, is not.
  expect(encryptedConnection({ remoteAddress: '192.168.1.20' })).toBe(false)
  expect(encryptedConnection({ remoteAddress: '100.128.0.1' })).toBe(false)
  expect(encryptedConnection(undefined)).toBe(false)
})

it('a page opened on this computer through its own network address is this computer, not the network', () => {
  // The browser and the host are the same machine, so the connection ends where it began.
  expect(encryptedConnection({ remoteAddress: '192.168.1.5', localAddress: '192.168.1.5' })).toBe(true)
  expect(encryptedConnection({ remoteAddress: '::ffff:192.168.1.5', localAddress: '192.168.1.5' })).toBe(true)
  expect(encryptedConnection({ remoteAddress: 'fe80::1%en0', localAddress: 'fe80::1' })).toBe(true)
  // Another computer on the same network is still the network.
  expect(encryptedConnection({ remoteAddress: '192.168.1.20', localAddress: '192.168.1.5' })).toBe(false)
  expect(encryptedConnection({ remoteAddress: '', localAddress: '' })).toBe(false)
  expect(encryptedConnection({ remoteAddress: '192.168.1.20' })).toBe(false)
})

it('names the piece that is missing, so a screen can say why instead of staying disabled', () => {
  expect(administerBlock({ network: false }, none)).toBeNull()
  expect(administerBlock({ network: true, device: device(), encrypted: true }, granted)).toBeNull()
  expect(administerBlock({ network: true, device: device({ role: 'viewer' }), encrypted: true }, granted)).toBe(
    'viewer',
  )
  expect(administerBlock({ network: true, encrypted: true }, granted)).toBe('viewer')
  // A browser on a plain-HTTP network address: the connection, not the device, is what refuses.
  expect(administerBlock({ network: true, device: device(), encrypted: false }, granted)).toBe('unencrypted')
  expect(administerBlock({ network: true, device: device(), encrypted: true }, none)).toBe('permission')
  // The answer agrees with the yes or no the host acts on.
  for (const encrypted of [true, false])
    for (const allows of [granted, none])
      expect(mayAdministerIntegrations({ network: true, device: device(), encrypted }, allows)).toBe(
        administerBlock({ network: true, device: device(), encrypted }, allows) === null,
      )
})

it('refuses with the reason that applies, so every screen that shows the error says what to change', () => {
  const host = (may: boolean, block: AdministerBlock | null) => ({
    canAdministerIntegrations: () => may,
    administerBlock: () => block,
  })
  expect(() => assertAdminister(host(true, null))).not.toThrow()
  expect(() => assertAdminister(host(false, 'unencrypted'))).toThrow(ADMINISTER_BLOCK_NOTE.unencrypted)
  expect(() => assertAdminister(host(false, 'viewer'))).toThrow(ADMINISTER_BLOCK_NOTE.viewer)
  // A host built without the reason keeps the general rule.
  expect(() => assertAdminister({ canAdministerIntegrations: () => false })).toThrow(ADMINISTER_REFUSAL)
  expect(administerBlockField(host(false, 'permission'))).toEqual({ administerBlock: 'permission' })
  expect(administerBlockField(host(true, null))).toEqual({})
})

it('trusts an unencrypted device on this network only once the owner let devices on it connect unencrypted', () => {
  const trusting = { enabled: true, acceptUnencrypted: true }
  for (const remoteAddress of ['192.168.1.20', '::ffff:10.0.0.7', '172.20.1.2', 'fd12:3456::1', 'fe80::1%en0'])
    expect(trustedNetworkConnection({ remoteAddress }, trusting)).toBe(true)
  // A public address, or a tunnel arriving from loopback, is not this network.
  for (const remoteAddress of ['8.8.8.8', '172.32.0.1', '127.0.0.1', '', undefined])
    expect(trustedNetworkConnection({ remoteAddress }, trusting)).toBe(false)
  // The owner's choice is what makes it trusted.
  expect(trustedNetworkConnection({ remoteAddress: '192.168.1.20' }, { enabled: true, acceptUnencrypted: false })).toBe(
    false,
  )
  expect(trustedNetworkConnection({ remoteAddress: '192.168.1.20' }, { enabled: false, acceptUnencrypted: true })).toBe(
    false,
  )
})

it('lets a full-access device with Change settings administer from a trusted network, and nobody else', () => {
  const lan = { network: true, encrypted: false, trustedNetwork: true }
  expect(administerBlock({ ...lan, device: device() }, granted)).toBeNull()
  expect(mayAdministerIntegrations({ ...lan, device: device() }, granted)).toBe(true)
  expect(administerBlock({ ...lan, device: device({ role: 'viewer' }) }, granted)).toBe('viewer')
  expect(administerBlock({ ...lan }, granted)).toBe('viewer')
  expect(administerBlock({ ...lan, device: device() }, none)).toBe('permission')
  expect(administerBlock({ ...lan, trustedNetwork: false, device: device() }, granted)).toBe('unencrypted')
})
