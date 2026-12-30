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

it('moves routines from the old default to a banner once, and keeps what is picked after that', () => {
  const { routinesBanner: _, ...before } = DEFAULT_COMPUTER_NOTICES
  const saved = (routines: string, since = {}) =>
    computerNoticesFrom(JSON.stringify({ ...before, events: { ...before.events, routines }, ...since }))!
  expect(saved('app').events).toEqual({ ...before.events, routines: 'banner' })
  expect(saved('off').events.routines).toBe('off')
  // Settings saves what it read with the one choice changed.
  const picked = { ...saved('app'), events: { ...saved('app').events, routines: 'app' } }
  expect(computerNoticesFrom(JSON.stringify(picked))!.events.routines).toBe('app')
  expect(computerNoticesFromHost(noticeSwitches({ notifyRoutines: false })).events.routines).toBe('off')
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
