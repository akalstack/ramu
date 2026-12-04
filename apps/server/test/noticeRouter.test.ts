import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  MERGE_MS,
  SECOND_TRY_MS,
  type NotificationPreferences,
} from '@ramu/shared/chat/noticeRouting'
import { NoticeRouter, type RoutedNotice } from '../src/background/noticeRouter'

let preferences: NotificationPreferences
let pushes: string[][]
let remembered: string[]

const router = () =>
  new NoticeRouter({
    preferences: () => preferences,
    push: async (notices) => {
      pushes.push(notices.map((notice) => notice.id))
    },
    remembered: () => remembered,
    remember: (ids) => {
      remembered = ids
    },
  })
const notice = (id: string, extra: Partial<RoutedNotice> = {}): RoutedNotice => ({
  id,
  kind: 'done',
  key: `agent:${id}`,
  taskId: `task-${id}`,
  body: 'Agent work finished.',
  data: {},
  present: false,
  ...extra,
})

beforeEach(() => {
  vi.useFakeTimers()
  // 10:00 local, outside the default quiet hours.
  vi.setSystemTime(new Date(2026, 11, 5, 10, 0))
  preferences = structuredClone(DEFAULT_NOTIFICATION_PREFERENCES)
  pushes = []
  remembered = []
})
afterEach(() => vi.useRealTimers())

it('sends one event once, also after a restart', () => {
  router().notify(notice('a'))
  router().notify(notice('a'))
  expect(pushes).toEqual([['a']])
})

it('pushes nothing while the person is in the app, which shows its own banner', () => {
  router().notify(notice('a', { present: true }))
  vi.advanceTimersByTime(MERGE_MS)
  expect(pushes).toEqual([])
})

it('merges notices within two minutes of the last push into one, leaving out what was dealt with meanwhile', () => {
  const routes = router()
  routes.notify(notice('a'))
  vi.advanceTimersByTime(30_000)
  routes.notify(notice('b'))
  routes.notify(notice('c'))
  routes.notify(notice('d'))
  routes.settle((key) => key === 'agent:d')
  expect(pushes).toEqual([['a']])
  vi.advanceTimersByTime(MERGE_MS - 30_000)
  expect(pushes).toEqual([['a'], ['b', 'c']])
  // Long after the last push, the next goes at once.
  vi.advanceTimersByTime(MERGE_MS)
  routes.notify(notice('e'))
  expect(pushes.at(-1)).toEqual(['e'])
})

it('holds notices through quiet hours and sends them together when they end', () => {
  preferences.quietHours = { enabled: true, start: '09:00', end: '11:00' }
  const routes = router()
  routes.notify(notice('a'))
  routes.notify(notice('b', { kind: 'failed' }))
  vi.advanceTimersByTime(59 * 60_000)
  expect(pushes).toEqual([])
  vi.advanceTimersByTime(60_000)
  expect(pushes).toEqual([['a', 'b']])
})

it('drops muted kinds', () => {
  preferences.muted = ['done']
  const routes = router()
  routes.notify(notice('a'))
  routes.notify(notice('b', { kind: 'failed' }))
  expect(pushes).toEqual([['b']])
})

it('tries an unanswered blocker once more on the phone after an hour, when the first was an in-app banner', () => {
  const routes = router()
  routes.notify(notice('a', { kind: 'input', present: true, blocker: true }))
  vi.advanceTimersByTime(SECOND_TRY_MS - 1)
  expect(pushes).toEqual([])
  vi.advanceTimersByTime(1)
  expect(pushes).toEqual([['a']])
  vi.advanceTimersByTime(SECOND_TRY_MS * 3)
  expect(pushes).toEqual([['a']])
})

it('does not try again what was answered, what already reached the phone, or when the second try is off', () => {
  const routes = router()
  routes.notify(notice('answered', { kind: 'input', present: true, blocker: true }))
  routes.settle((key) => key === 'agent:answered')
  routes.notify(notice('pushed', { kind: 'input', blocker: true }))
  vi.advanceTimersByTime(SECOND_TRY_MS)
  expect(pushes).toEqual([['pushed']])
  preferences.secondTry = false
  routes.notify(notice('off', { kind: 'input', present: true, blocker: true }))
  vi.advanceTimersByTime(SECOND_TRY_MS)
  expect(pushes).toEqual([['pushed']])
})

it('waits for quiet hours to end before a second try', () => {
  preferences.quietHours = { enabled: true, start: '10:30', end: '12:00' }
  const routes = router()
  routes.notify(notice('a', { kind: 'input', present: true, blocker: true }))
  vi.advanceTimersByTime(SECOND_TRY_MS)
  expect(pushes).toEqual([])
  vi.advanceTimersByTime(60 * 60_000)
  expect(pushes).toEqual([['a']])
})
