import { expect, it } from 'vitest'
import {
  computerNoticesFrom,
  computerNoticesFromHost,
  DEFAULT_COMPUTER_NOTICES,
  savedComputerNotices,
} from '../src/chat/computerNotices'
import { DEFAULT_NOTIFICATION_PREFERENCES, noticeSwitches } from '../src/chat/noticeRouting'

it('starts a computer on what its host’s switches had it show', () => {
  expect(computerNoticesFromHost(DEFAULT_NOTIFICATION_PREFERENCES)).toEqual(DEFAULT_COMPUTER_NOTICES)
  // Asked to hear of finished threads: they keep their banner.
  expect(computerNoticesFromHost(noticeSwitches({ notifyFinished: true })).events).toEqual({
    ...DEFAULT_COMPUTER_NOTICES.events,
    finished: 'banner',
  })
  expect(computerNoticesFromHost(noticeSwitches({ muted: ['input', 'review'] } as never)).events).toMatchObject({
    'needs-you': 'off',
    reviews: 'off',
    failures: 'banner',
    finished: 'banner',
  })
})

it('moves what was only in Ramu by default to a banner once, and keeps what is picked after that', () => {
  // As 1.2.1 saved it on every computer.
  const old = { approvals: 'banner', questions: 'banner', finished: 'off', failures: 'banner' }
  const saved = (events: object) => computerNoticesFrom(JSON.stringify({ events, sound: true, bounceDock: false }))!
  expect(saved({ ...old, routines: 'app', reviews: 'app', artifacts: 'app' })).toEqual(DEFAULT_COMPUTER_NOTICES)
  expect(saved({ ...old, routines: 'off', reviews: 'off', artifacts: 'banner' }).events).toMatchObject({
    routines: 'off',
    reviews: 'off',
    artifacts: 'banner',
  })
  // Only those three: the others were never in the app by default, so somebody picked it.
  expect(saved({ ...old, failures: 'app' }).events.failures).toBe('app')
  const picked = {
    ...DEFAULT_COMPUTER_NOTICES,
    events: { ...DEFAULT_COMPUTER_NOTICES.events, reviews: 'app' as const },
  }
  expect(computerNoticesFrom(savedComputerNotices(picked))).toEqual(picked)
})

it('keeps Needs you where an earlier app finds it, and takes the louder of two that differ', () => {
  const quiet = {
    ...DEFAULT_COMPUTER_NOTICES,
    events: { ...DEFAULT_COMPUTER_NOTICES.events, 'needs-you': 'off' as const },
  }
  expect(JSON.parse(savedComputerNotices(quiet)).events).toMatchObject({ approvals: 'off', questions: 'off' })
  const read = (approvals: string, questions: string) =>
    computerNoticesFrom(JSON.stringify({ events: { approvals, questions } }))!.events['needs-you']
  expect([read('off', 'app'), read('banner', 'off'), read('app', 'app'), read('off', 'off')]).toEqual([
    'app',
    'banner',
    'app',
    'off',
  ])
})

it('reads saved choices, with the default for each one missing or not understood', () => {
  expect(computerNoticesFrom(undefined)).toBeNull()
  expect(computerNoticesFrom('{broken')).toBeNull()
  expect(computerNoticesFrom('null')).toBeNull()
  expect(
    computerNoticesFrom(
      JSON.stringify({ events: { approvals: 'app', questions: 'app', failures: 'loud' }, sound: false }),
    ),
  ).toEqual({
    ...DEFAULT_COMPUTER_NOTICES,
    events: { ...DEFAULT_COMPUTER_NOTICES.events, 'needs-you': 'app' },
    sound: false,
  })
})
