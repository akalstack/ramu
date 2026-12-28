import { expect, it } from 'vitest'
import { ADMINISTER_BLOCK_NOTE, ADMINISTER_REFUSAL } from '@ramu/shared/devicePermissions'
import { changeNotice } from '../src/connectors/customizeAccess'

// Customize says why a change is off, so a device on the local network is told, not left with disabled buttons.

it('says nothing while the host has not answered or allows the change', () => {
  expect(changeNotice({ page: 'mcp', canAdminister: undefined, maySettings: true })).toBeNull()
  expect(changeNotice({ page: 'mcp', canAdminister: true, maySettings: true })).toBeNull()
})

it('explains an unencrypted connection on the pages it refuses, and leaves Skills alone', () => {
  const note = { kind: 'note', text: ADMINISTER_BLOCK_NOTE.unencrypted }
  for (const page of ['browse', 'connectors', 'mcp'] as const)
    expect(changeNotice({ page, canAdminister: false, block: 'unencrypted', maySettings: true })).toEqual(note)
  expect(changeNotice({ page: 'skills', canAdminister: false, block: 'unencrypted', maySettings: true })).toBeNull()
  expect(ADMINISTER_BLOCK_NOTE.unencrypted).toContain('not encrypted')
})

it('offers a request when the Change settings permission is missing, on every page', () => {
  for (const page of ['browse', 'connectors', 'mcp', 'skills'] as const)
    expect(changeNotice({ page, canAdminister: false, block: 'permission', maySettings: false })).toEqual({
      kind: 'permission',
    })
})

it('leaves Memory alone without the Change settings permission, which its notes do not need', () => {
  expect(changeNotice({ page: 'memory', canAdminister: false, block: 'permission', maySettings: false })).toBeNull()
})

it('tells a view-only device it can only look, whatever the page', () => {
  for (const page of ['browse', 'skills', 'memory'] as const)
    expect(changeNotice({ page, canAdminister: false, block: 'viewer', maySettings: false })).toEqual({
      kind: 'note',
      text: ADMINISTER_BLOCK_NOTE.viewer,
    })
})

it('falls back to the general rule from a host that gives no reason', () => {
  expect(changeNotice({ page: 'connectors', canAdminister: false, maySettings: true })).toEqual({
    kind: 'note',
    text: ADMINISTER_REFUSAL,
  })
})
