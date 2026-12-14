import { expect, it } from 'vitest'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import { DEFAULT_NOTIFICATION_PREFERENCES } from '@ramu/shared/chat/noticeRouting'
import { appPreferences } from '../src/ipc/preferences'

it('keeps muted notice kinds Ramu still sends and drops one it no longer does', () => {
  const parsed = appPreferences.parse({
    ...DEFAULT_APP_PREFERENCES,
    notifications: { ...DEFAULT_NOTIFICATION_PREFERENCES, muted: ['done', 'incident', 'check'] },
  })
  expect(parsed.notifications.muted).toEqual(['done', 'check'])
})
