import { expect, it } from 'vitest'
import {
  kindDestination,
  mergedDestination,
  mergedNoticeText,
  NOTICE_KINDS,
  PUSH_DESTINATIONS,
  noticePlace,
  quietUntil,
  reachChannel,
  REACH_ME_ON,
  secondTryPlace,
  notifies,
  notifyFinished,
  type QuietHours,
} from '../src/chat/noticeRouting'

// Local times, as the host reads quiet hours on its own clock.
const at = (hours: number, minutes = 0, day = 5) => new Date(2026, 11, day, hours, minutes).getTime()
const night: QuietHours = { enabled: true, start: '22:00', end: '07:00' }

it('goes to the app in front first, then where the request came from, then Reach me on', () => {
  const origin = { channel: 'slack', conversation: 'C1' }
  expect(noticePlace({ present: true, origin, reachMeOn: 'phone' })).toEqual({ kind: 'in-app' })
  expect(noticePlace({ present: false, origin, reachMeOn: 'phone' })).toEqual({ kind: 'origin', origin })
  expect(noticePlace({ present: false, reachMeOn: 'phone' })).toEqual({ kind: 'reach', on: 'phone' })
})

it('tries a blocker again only somewhere the first notice did not go', () => {
  expect(secondTryPlace({ kind: 'in-app' }, 'phone', null)).toEqual({ kind: 'reach', on: 'phone' })
  expect(secondTryPlace({ kind: 'in-app' }, 'channel:c1', 'c1')).toEqual({ kind: 'reach', on: 'channel:c1' })
  expect(secondTryPlace({ kind: 'origin', origin: { channel: 'c1', conversation: 'C1' } }, 'channel:c1', 'c1')).toEqual(
    { kind: 'reach', on: 'phone' },
  )
  // From a channel to the phone, from the phone to a linked channel, or nowhere when none is linked.
  expect(secondTryPlace({ kind: 'reach', on: 'channel:c1' }, 'channel:c1', 'c1')).toEqual({
    kind: 'reach',
    on: 'phone',
  })
  expect(secondTryPlace({ kind: 'reach', on: 'phone' }, 'phone', 'c1')).toEqual({ kind: 'reach', on: 'channel:c1' })
  expect(secondTryPlace({ kind: 'reach', on: 'phone' }, 'phone', null)).toBeNull()
})

it('reads a channel from Reach me on', () => {
  expect(reachChannel('phone')).toBeNull()
  expect(reachChannel('channel:abc-1')).toBe('abc-1')
  expect(REACH_ME_ON.test('channel:abc-1')).toBe(true)
  expect(REACH_ME_ON.test('channel:')).toBe(false)
  expect(REACH_ME_ON.test('email')).toBe(false)
})

it('holds until quiet hours end, across midnight, and not outside them or while they are off', () => {
  expect(quietUntil(night, at(23, 30))).toBe(at(7, 0, 6))
  expect(quietUntil(night, at(3, 15))).toBe(at(7, 0))
  expect(quietUntil(night, at(7, 0))).toBeNull()
  expect(quietUntil(night, at(21, 59))).toBeNull()
  expect(quietUntil({ ...night, enabled: false }, at(23, 30))).toBeNull()
  const lunch: QuietHours = { enabled: true, start: '12:00', end: '13:00' }
  expect(quietUntil(lunch, at(12, 30))).toBe(at(13, 0))
  expect(quietUntil(lunch, at(13, 30))).toBeNull()
})

it('sends a reminder on time when the person set its time inside quiet hours', () => {
  expect(quietUntil(night, at(23, 0), at(23, 0))).toBeNull()
  // A time chosen outside quiet hours that arrives late, inside them, still waits.
  expect(quietUntil(night, at(23, 0), at(21, 0))).toBe(at(7, 0, 6))
})

it('merges notices into one line, most urgent first', () => {
  expect(mergedNoticeText([{ kind: 'done' }, { kind: 'done' }, { kind: 'done' }])).toBe('3 threads finished')
  expect(mergedNoticeText([{ kind: 'done' }, { kind: 'input' }, { kind: 'input' }, { kind: 'review' }])).toBe(
    '2 threads need you, 1 thread finished, 1 review is waiting on you',
  )
})

it('reads whether finished threads notify from settings of any age', () => {
  expect(notifyFinished({ notifyFinished: true })).toBe(true)
  expect(notifyFinished({ notifyFinished: false, muted: [] })).toBe(false)
  // Saved before the switch: on unless the person had turned finished threads off, alone or with Quiet until needed.
  expect(notifyFinished({ muted: [], secondTry: true } as never)).toBe(true)
  expect(notifyFinished({ muted: ['review'] } as never)).toBe(true)
  expect(notifyFinished({ muted: ['done', 'failed', 'input'] } as never)).toBe(false)
  expect(notifyFinished({ muted: [], quietUntilNeeded: { onlyUrgent: true } } as never)).toBe(false)
})

it('sends a finish only when asked for it, and everything else always', () => {
  expect(notifies({ notifyFinished: false }, 'done')).toBe(false)
  expect(notifies({ notifyFinished: true }, 'done')).toBe(true)
  for (const kind of NOTICE_KINDS.filter((entry) => entry !== 'done'))
    expect(notifies({ notifyFinished: false }, kind)).toBe(true)
})

it('sends each kind of notice to the place that lists it, never to an empty Needs you', () => {
  expect(Object.fromEntries(NOTICE_KINDS.map((kind) => [kind, kindDestination(kind)]))).toEqual({
    input: 'needs-you',
    failed: 'needs-you',
    done: 'work',
    scheduled: 'routines',
    review: 'pull-requests',
    artifacts: 'work',
  })
  for (const kind of NOTICE_KINDS) expect(PUSH_DESTINATIONS).toContain(kindDestination(kind))
  // Only a decision or a failure is in Needs you.
  expect(NOTICE_KINDS.filter((kind) => kindDestination(kind) === 'needs-you')).toEqual(['input', 'failed'])
})

it('opens Needs you for notices sent together only when one of them waits on the person', () => {
  expect(mergedDestination(['done', 'done', 'input'])).toBe('needs-you')
  expect(mergedDestination(['done', 'failed'])).toBe('needs-you')
  expect(mergedDestination(['done', 'done'])).toBe('work')
  expect(mergedDestination(['review', 'review'])).toBe('pull-requests')
  expect(mergedDestination(['review', 'artifacts'])).toBe('work')
})
