import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  DESK_WAIT_MS,
  MERGE_MS,
  SECOND_TRY_MS,
  type NotificationPreferences,
} from '@ramu/shared/chat/noticeRouting'
import { ASK_MS, DeskBanners } from '../src/background/deskBanners'
import { NoticeRouter, type Outgoing, type RoutedNotice } from '../src/background/noticeRouter'

type Ask = { token: string; id: string }
interface Desktop {
  asks: Ask[]
}

let preferences: NotificationPreferences
let pushes: (string | string[])[][]
let pushFails: boolean
let viewers: boolean
let remembered: string[]
let waiting: string

/** One run of the host; a second one over the same saved state is a restart. */
function host() {
  const desk: DeskBanners<Desktop> = new DeskBanners<Desktop>({
    send: (desktop, { asks }) => {
      desktop.asks.push(...asks)
      return true
    },
    left: (ids) => router.left(ids),
    opened: (ids) => router.opened(ids),
  })
  const router = new NoticeRouter({
    preferences: () => preferences,
    push: async (notices, audience) => {
      if (pushFails) throw new Error('offline')
      pushes.push([...(audience ? [audience] : []), notices.map((notice) => notice.id)])
    },
    viewers: () => viewers,
    askDesk: (ids, told) => desk.ask(ids, told),
    remembered: () => remembered,
    remember: (ids) => (remembered = ids),
    waiting: () => JSON.parse(waiting) as Outgoing[],
    wait: (entries) => (waiting = JSON.stringify(entries)),
  })
  /** A desktop connects that answers what it is asked. */
  const desktop = (owner = 'local') => {
    const connection: Desktop = { asks: [] }
    desk.connect(connection, owner)
    const say = (state: 'shown' | 'missed' | 'opened' | 'left', ids?: string[], as = owner) =>
      desk.answer(as, {
        tokens: connection.asks.filter(({ id }) => !ids || ids.includes(id)).map(({ token }) => token),
        state,
      })
    return { connection, say, quits: () => desk.disconnect(connection) }
  }
  return { desk, router, desktop }
}
const notice = (id: string, extra: Partial<RoutedNotice> = {}): RoutedNotice => ({
  id,
  kind: 'input',
  key: `agent:${id}`,
  taskId: `task-${id}`,
  body: 'An agent needs your input.',
  data: { sessionId: id },
  present: false,
  ...extra,
})
/** The process ends here: nothing more runs in it. */
const killed = () => {
  const now = Date.now()
  // Clearing the timers also gives back the real clock.
  vi.clearAllTimers()
  vi.setSystemTime(now)
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 5, 10, 0))
  preferences = structuredClone(DEFAULT_NOTIFICATION_PREFERENCES)
  pushes = []
  pushFails = false
  viewers = false
  remembered = []
  waiting = '[]'
})
afterEach(() => vi.useRealTimers())

describe('a banner shown at a computer in use', () => {
  it('holds the phone back, and drops the push when the thing is dealt with', async () => {
    const { router, desktop } = host()
    const mac = desktop()
    router.notify(notice('a'))
    mac.say('shown')
    await pass(DESK_WAIT_MS - 1_000)
    expect(pushes).toEqual([])
    router.settle((key) => key === 'agent:a')
    await pass(DESK_WAIT_MS * 2)
    expect(pushes).toEqual([])
    expect(waiting).toBe('[]')
  })

  it('tells the phone after the wait when it was left alone, once', async () => {
    const { router, desktop } = host()
    const mac = desktop()
    router.notify(notice('a'))
    mac.say('shown')
    await pass(DESK_WAIT_MS)
    expect(pushes).toEqual([[['a']]])
    // Whatever the computer says afterwards sends nothing more.
    mac.say('left')
    mac.quits()
    await pass(DESK_WAIT_MS * 2)
    expect(pushes).toEqual([[['a']]])
    expect(waiting).toBe('[]')
  })

  it('counts a thread looked at, or a banner opened, as seen; a blocker still gets its second try on the phone', async () => {
    const { router, desktop } = host()
    const mac = desktop()
    router.notify(notice('looked', { blocker: true }))
    mac.say('shown')
    router.viewed(['other', 'looked'])
    router.notify(notice('opened'))
    mac.say('shown', ['opened'])
    mac.say('opened', ['opened'])
    await pass(DESK_WAIT_MS * 2)
    expect(pushes).toEqual([])
    await pass(SECOND_TRY_MS)
    expect(pushes).toEqual([[['looked']]])
  })

  it('waits the same way before a linked chat app hears', async () => {
    preferences.reachMeOn = 'channel:tg'
    const sent: string[][] = []
    const desk = new DeskBanners<Desktop>({ send: () => true, left: () => {}, opened: () => {} })
    const asked: ((shown: ReadonlySet<string>) => void)[] = []
    const router = new NoticeRouter({
      preferences: () => preferences,
      push: async () => {},
      toChannel: async (_id, notices) => void sent.push(notices.map(({ id }) => id)),
      askDesk: (_ids, told) => asked.push(told) > 0,
      remembered: () => [],
      remember: () => {},
    })
    expect(desk.ask(['a'], () => {})).toBe(false)
    router.notify(notice('a'))
    asked[0]!(new Set(['a']))
    await pass(DESK_WAIT_MS - 1)
    expect(sent).toEqual([])
    await pass(1)
    expect(sent).toEqual([['a']])
  })
})

describe('on any doubt the phone hears', () => {
  it('at once with no desktop that answers, such as an older one', () => {
    const { router } = host()
    router.notify(notice('a'))
    expect(pushes).toEqual([[['a']]])
  })

  it('at once when the desktop says it showed none, or nobody is there', () => {
    const { router, desktop } = host()
    const mac = desktop()
    router.notify(notice('a'))
    expect(pushes).toEqual([])
    mac.say('missed')
    expect(pushes).toEqual([[['a']]])
  })

  it('after a few seconds when the desktop says nothing, and a late word changes nothing', async () => {
    const { router, desktop } = host()
    const mac = desktop()
    router.notify(notice('a'))
    await pass(ASK_MS)
    expect(pushes).toEqual([[['a']]])
    mac.say('shown')
    await pass(DESK_WAIT_MS)
    expect(pushes).toEqual([[['a']]])
  })

  it.each(['left', 'quits'] as const)('as soon as the desktop %s during the wait, with everything it showed', (how) => {
    const { router, desktop } = host()
    const mac = desktop()
    for (const id of ['a', 'b']) router.notify(notice(id))
    mac.say('shown')
    expect(pushes).toEqual([])
    if (how === 'left') mac.say('left')
    else mac.quits()
    expect(pushes).toEqual([[['a', 'b']]])
  })

  it('at once when the desktop goes while it is being asked', () => {
    const { router, desktop } = host()
    const mac = desktop()
    router.notify(notice('a'))
    mac.quits()
    expect(pushes).toEqual([[['a']]])
  })

  it('when the computer that showed it is left, even with another connected that did not', () => {
    const { router, desktop } = host()
    const [mac, other] = [desktop(), desktop('laptop')]
    router.notify(notice('a'))
    other.say('missed')
    expect(pushes).toEqual([])
    mac.say('shown')
    other.quits()
    expect(pushes).toEqual([])
    mac.say('left')
    expect(pushes).toEqual([[['a']]])
  })

  it('again a minute later when the push did not go out, as while a computer falls asleep', async () => {
    const { router, desktop } = host()
    const mac = desktop()
    router.notify(notice('a'))
    router.notify(notice('b'))
    mac.say('shown')
    pushFails = true
    mac.say('left')
    await pass(3 * 60_000)
    expect(pushes).toEqual([])
    router.settle((key) => key === 'agent:b')
    pushFails = false
    await pass(60_000)
    expect(pushes).toEqual([[['a']]])
    expect(waiting).toBe('[]')
  })
})

describe('what never waits', () => {
  it('a reminder at the time the person set, and a device asking to pair', () => {
    const { router, desktop } = host()
    const mac = desktop()
    router.notify(notice('reminder', { kind: 'scheduled', chosenAt: Date.now() }))
    router.notify(notice('pairing', { event: 'device', alone: true }))
    expect(pushes).toEqual([[['reminder']], [['pairing']]])
    expect(mac.connection.asks).toEqual([])
  })

  it('a viewer’s phone, whose owner saw no banner; the person’s own phone waits', async () => {
    viewers = true
    const { router, desktop } = host()
    const mac = desktop()
    router.notify(notice('a'))
    mac.say('shown')
    expect(pushes).toEqual([['viewers', ['a']]])
    await pass(DESK_WAIT_MS)
    expect(pushes).toEqual([
      ['viewers', ['a']],
      ['own', ['a']],
    ])
  })
})

describe('what a device may say', () => {
  it('only about what this host asked it, on the connection it was asked on', async () => {
    const { desk, router, desktop } = host()
    const [mac, stranger] = [desktop(), desktop('tablet')]
    router.notify(notice('a'))
    stranger.say('missed')
    // Another device with the token, a made-up token, and nonsense.
    mac.say('shown', undefined, 'tablet')
    desk.answer('local', { tokens: ['0'.repeat(32)], state: 'shown' })
    for (const wrong of [null, {}, { tokens: [], state: 'shown' }, { tokens: ['a'], state: 'shown' }])
      expect(() => desk.answer('local', wrong)).toThrow()
    expect(() => desk.answer('local', { tokens: [mac.connection.asks[0]!.token], state: 'dealt-with' })).toThrow()
    await pass(ASK_MS)
    expect(pushes).toEqual([[['a']]])
    // Nor may it end another's wait as seen.
    router.notify(notice('b'))
    stranger.say('missed', ['b'])
    mac.say('shown', ['b'])
    mac.say('opened', ['b'], 'tablet')
    await pass(DESK_WAIT_MS)
    expect(pushes.at(-1)).toEqual([['b']])
  })
})

describe('a restart', () => {
  it('sends what waited at the computer, as one, and nothing that was dealt with', async () => {
    const before = host()
    const mac = before.desktop()
    for (const id of ['a', 'b', 'c']) before.router.notify(notice(id))
    mac.say('shown')
    before.router.settle((key) => key === 'agent:b')
    killed()
    const after = host()
    after.router.resume()
    expect(pushes).toEqual([[['a', 'c']]])
    await pass(0)
    expect(waiting).toBe('[]')
    host().router.resume()
    expect(pushes).toHaveLength(1)
  })

  it('sends what was still being asked about or waiting to be merged, and holds what quiet hours do', async () => {
    const before = host()
    const mac = before.desktop()
    before.router.notify(notice('first'))
    mac.say('missed')
    before.router.notify(notice('merging'))
    mac.say('missed')
    before.router.notify(notice('asked'))
    await pass(0)
    killed()
    preferences.quietHours = { enabled: true, start: '09:00', end: '11:00' }
    host().router.resume()
    expect(pushes).toEqual([[['first']]])
    await pass(3_600_000)
    expect(pushes).toEqual([[['first']], [['merging', 'asked']]])
  })

  it('sends what waits while the service stops, and keeps what did not go for the next start', async () => {
    const before = host()
    const mac = before.desktop()
    before.router.notify(notice('a'))
    mac.say('shown')
    await before.router.stop()
    expect(pushes).toEqual([[['a']]])
    expect(waiting).toBe('[]')
    before.router.notify(notice('b'))
    mac.say('shown', ['b'])
    pushFails = true
    await before.router.stop()
    killed()
    pushFails = false
    host().router.resume()
    expect(pushes).toEqual([[['a']], [['b']]])
  })
})

describe('the summary after quiet hours', () => {
  beforeEach(() => (preferences.quietHours = { enabled: true, start: '09:00', end: '11:00' }))

  it('goes to the phone only when the computer did not show it to somebody', async () => {
    const { router, desktop } = host()
    const mac = desktop()
    for (const id of ['a', 'b']) router.notify(notice(id))
    expect(mac.connection.asks).toEqual([])
    await pass(3_600_000)
    mac.say('shown')
    await pass(DESK_WAIT_MS - 1)
    expect(pushes).toEqual([])
    router.settle((key) => key === 'agent:a')
    await pass(1)
    expect(pushes).toEqual([[['b']]])
  })

  it('goes to the phone as one when nobody is at the computer', async () => {
    const { router, desktop } = host()
    const mac = desktop()
    for (const id of ['a', 'b']) router.notify(notice(id))
    await pass(3_600_000)
    mac.say('missed')
    expect(pushes).toEqual([[['a', 'b']]])
  })

  it('holds one whose wait at the computer ends inside them', async () => {
    preferences.quietHours = { enabled: true, start: '10:03', end: '11:00' }
    const { router, desktop } = host()
    const mac = desktop()
    router.notify(notice('a'))
    mac.say('shown')
    await pass(DESK_WAIT_MS + MERGE_MS)
    expect(pushes).toEqual([])
    await pass(3_600_000)
    expect(pushes).toEqual([[['a']]])
  })
})
