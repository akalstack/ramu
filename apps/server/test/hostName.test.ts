import { expect, it } from 'vitest'
import { givenName, type NameSources } from '../src/remote/hostName'

const VPN = 'ip-192-168-1-15.ap-southeast-1.compute.internal'
const named = (from: Partial<NameSources>) =>
  givenName({
    platform: 'linux',
    macName: () => {
      throw new Error('not a Mac')
    },
    linuxName: () => {
      throw new Error('not Linux')
    },
    networkName: () => VPN,
    ...from,
  })

it('uses the name a computer was given, whatever a VPN makes it answer to', () => {
  expect(named({ platform: 'darwin', macName: () => 'Ahmads-MacBook-Pro-14\n' })).toBe('Ahmads-MacBook-Pro-14')
  expect(named({ linuxName: () => '# set at install\n\nbuild-box.local\n' })).toBe('build-box')
  expect(named({ platform: 'win32', networkName: () => 'OFFICE-PC' })).toBe('OFFICE-PC')
})

it('has none, rather than the network’s, when the computer’s own cannot be read or was never chosen', () => {
  expect(named({ platform: 'darwin' })).toBeNull()
  expect(named({ platform: 'darwin', macName: () => '\n' })).toBeNull()
  expect(named({})).toBeNull()
  expect(named({ linuxName: () => 'localhost.localdomain\n' })).toBeNull()
})
