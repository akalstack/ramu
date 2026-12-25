import { expect, it } from 'vitest'
import { computerNoticesFrom, computerNoticesFromHost, DEFAULT_COMPUTER_NOTICES } from '../src/chat/computerNotices'
import { DEFAULT_NOTIFICATION_PREFERENCES, noticeSwitches } from '../src/chat/noticeRouting'

it('starts a computer on what its host’s switches had it show', () => {
  expect(computerNoticesFromHost(DEFAULT_NOTIFICATION_PREFERENCES)).toEqual(DEFAULT_COMPUTER_NOTICES)
  // Asked to hear of finished threads: they keep their banner.
  expect(computerNoticesFromHost(noticeSwitches({ notifyFinished: true })).events).toEqual({
    ...DEFAULT_COMPUTER_NOTICES.events,
    finished: 'banner',
  })
  expect(computerNoticesFromHost(noticeSwitches({ muted: ['input', 'review'] } as never)).events).toMatchObject({
    approvals: 'off',
    questions: 'off',
    reviews: 'off',
    failures: 'banner',
    finished: 'banner',
  })
})

it('reads saved choices, with the default for each one missing or not understood', () => {
  expect(computerNoticesFrom(undefined)).toBeNull()
  expect(computerNoticesFrom('{broken')).toBeNull()
  expect(computerNoticesFrom('null')).toBeNull()
  expect(
    computerNoticesFrom(JSON.stringify({ events: { approvals: 'app', questions: 'loud' }, sound: false })),
  ).toEqual({
    ...DEFAULT_COMPUTER_NOTICES,
    events: { ...DEFAULT_COMPUTER_NOTICES.events, approvals: 'app' },
    sound: false,
  })
})
