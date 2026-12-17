import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  MERGE_MS,
  SECOND_TRY_MS,
  type NotificationPreferences,
} from '@ramu/shared/chat/noticeRouting'
import { NoticeRouter, type RoutedNotice } from '../src/background/noticeRouter'
import { NoticeClaims } from '../src/background/noticeClaims'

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

describe('Reach me on a linked channel', () => {
  let channelSends: { channel: string; ids: string[] }[]
  let channelFails: boolean
  const channelRouter = (linked: string | null = 'tg') =>
    new NoticeRouter({
      preferences: () => preferences,
      push: async (notices) => {
        pushes.push(notices.map((notice) => notice.id))
      },
      toChannel: async (channel, notices) => {
        if (channelFails) throw new Error('Not connected')
        channelSends.push({ channel, ids: notices.map((notice) => notice.id) })
      },
      channel: () => linked,
      remembered: () => remembered,
      remember: (ids) => {
        remembered = ids
      },
    })
  beforeEach(() => {
    channelSends = []
    channelFails = false
  })

  it('sends a finished thread to the channel and not as a push', async () => {
    preferences.reachMeOn = 'channel:tg'
    channelRouter().notify(notice('a'))
    await vi.runOnlyPendingTimersAsync()
    expect(channelSends).toEqual([{ channel: 'tg', ids: ['a'] }])
    expect(pushes).toEqual([])
  })

  it('sends nothing when the request came from a channel conversation, whose answer is the notice', async () => {
    preferences.reachMeOn = 'channel:tg'
    channelRouter().notify(notice('a', { origin: { channel: 'tg', conversation: '500' } }))
    await vi.runOnlyPendingTimersAsync()
    expect(channelSends).toEqual([])
    expect(pushes).toEqual([])
  })

  it('falls back to the phone when the channel cannot take it', async () => {
    preferences.reachMeOn = 'channel:tg'
    channelFails = true
    channelRouter().notify(notice('a'))
    await vi.runOnlyPendingTimersAsync()
    expect(pushes).toEqual([['a']])
  })

  it('gives an unanswered blocker its second try in the other place', async () => {
    const routes = channelRouter()
    routes.notify(notice('pushed', { kind: 'input', blocker: true }))
    expect(pushes).toEqual([['pushed']])
    await vi.advanceTimersByTimeAsync(SECOND_TRY_MS)
    expect(channelSends).toEqual([{ channel: 'tg', ids: ['pushed'] }])
    preferences.reachMeOn = 'channel:tg'
    routes.notify(notice('sent', { kind: 'input', blocker: true }))
    await vi.advanceTimersByTimeAsync(MERGE_MS)
    expect(channelSends.at(-1)).toEqual({ channel: 'tg', ids: ['sent'] })
    await vi.advanceTimersByTimeAsync(SECOND_TRY_MS)
    expect(pushes.at(-1)).toEqual(['sent'])
  })
})

describe('one notice across linked hosts', () => {
  interface Linked {
    claims: NoticeClaims
    routes: NoticeRouter
    sent: string[][]
  }
  /** Two hosts linked to each other, each with its own claims, router and phone pushes. */
  function linkedHosts(): [Linked, Linked] {
    const hosts: Linked[] = []
    for (const hostId of ['host-a', 'host-b']) {
      const state = new Map<string, unknown>()
      const sent: string[][] = []
      const claims: NoticeClaims = new NoticeClaims(
        {
          getState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
          setState: (key, value) => void state.set(key, value),
        },
        {
          list: () => [{ id: 'other' }],
          // The answer arrives over the network, after whatever this host does next.
          invoke: async (_id: string, _method: string, args: unknown[]): Promise<unknown> => {
            await Promise.resolve()
            return hosts.find((entry) => entry.claims !== claims)!.claims.receive(args[0])
          },
        },
        hostId,
      )
      const routes = new NoticeRouter({
        preferences: () => preferences,
        push: async (notices) => void sent.push(notices.map((entry) => entry.id)),
        claim: (id) => claims.claim(id),
        remembered: () => [],
        remember: () => {},
      })
      hosts.push({ claims, routes, sent })
    }
    return [hosts[0]!, hosts[1]!]
  }

  it('notifies once when two hosts see the same event, from the host that saw it first', async () => {
    const [a, b] = linkedHosts()
    const review = notice('review:https://github.com/o/r/pull/7:abc', { kind: 'review' })
    await b.routes.notify(review)
    vi.advanceTimersByTime(1000)
    await a.routes.notify(review)
    expect(b.sent).toEqual([[review.id]])
    expect(a.sent).toEqual([])
  })

  it('agrees on one host when both see the event at the same moment', async () => {
    const [a, b] = linkedHosts()
    const review = notice('review:https://github.com/o/r/pull/8:def', { kind: 'review' })
    await Promise.all([b.routes.notify(review), a.routes.notify(review)])
    // The smaller host id wins a tie on every host.
    expect(a.sent).toEqual([[review.id]])
    expect(b.sent).toEqual([])
  })

  it('still notifies when the linked host cannot be reached', async () => {
    const state = new Map<string, unknown>()
    const claims = new NoticeClaims(
      {
        getState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
        setState: (key, value) => void state.set(key, value),
      },
      { list: () => [{ id: 'away' }], invoke: () => Promise.reject(new Error('offline')) },
      'host-a',
    )
    expect(await claims.claim('review:x')).toBe(true)
  })
})

it('with Quiet until needed’s Only urgent, sends only what stops or breaks work, and reminders at their time', () => {
  preferences.quietUntilNeeded = { ...preferences.quietUntilNeeded, onlyUrgent: true }
  const routes = router()
  routes.notify(notice('done'))
  routes.notify(notice('quiet', { kind: 'quiet' }))
  routes.notify(notice('ask', { kind: 'input' }))
  routes.notify(notice('reminder', { kind: 'scheduled', chosenAt: Date.now() }))
  vi.advanceTimersByTime(MERGE_MS)
  expect(pushes.flat()).toEqual(['ask', 'reminder'])
})

it('never merges a notice that goes alone, so it keeps its own words and destination', () => {
  const routes = router()
  routes.notify(notice('a'))
  routes.notify(notice('b'))
  routes.notify(notice('pairing', { kind: 'input', alone: true }))
  expect(pushes).toEqual([['a'], ['pairing']])
  vi.advanceTimersByTime(MERGE_MS)
  expect(pushes.at(-1)).toEqual(['b'])
})
