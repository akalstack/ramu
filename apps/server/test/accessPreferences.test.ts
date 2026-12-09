import { expect, it } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import { appPreferences } from '../src/ipc/preferences'

it('starts new threads in Full access on a new install and keeps the access a host already saved', () => {
  expect(DEFAULT_AGENT_SETTINGS.access).toBe('full')
  expect(appPreferences.parse({ ...DEFAULT_APP_PREFERENCES, defaultAccess: undefined }).defaultAccess).toBe('full')
  for (const access of ['edits', 'auto', 'full'] as const)
    expect(appPreferences.parse({ ...DEFAULT_APP_PREFERENCES, defaultAccess: access }).defaultAccess).toBe(access)
})
