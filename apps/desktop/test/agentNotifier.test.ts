import type { BrowserWindow } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_NOTIFICATION_PREFERENCES, NOTICE_EVENTS, type NoticeEvent } from '@ramu/shared/chat/noticeRouting'
import { DEFAULT_COMPUTER_NOTICES, type ComputerNotice, type ComputerNotices } from '@ramu/shared/chat/computerNotices'

const choices = (events: Partial<Record<NoticeEvent, ComputerNotice>>): ComputerNotices => ({
  ...DEFAULT_COMPUTER_NOTICES,
  events: { ...DEFAULT_COMPUTER_NOTICES.events, ...events },
})
// Most cases here are about a finished thread, so they ask to be told of it.
const NOTICES = choices({ finished: 'banner' })

const system = vi.hoisted(() => ({
  supported: false,
  shown: [] as { close: () => void; closed: boolean; emit: (event: string) => void }[],
}))
const created = vi.hoisted(() => [] as { title: string; body: string }[])
vi.mock('electron', () => ({
  Notification: class {
    static isSupported = () => system.supported
    closed = false
    constructor(options: { title: string; body: string }) {
      created.push(options)
    }
    private handlers = new Map<string, () => void>()
    on(event: string, handler: () => void) {
      this.handlers.set(event, handler)
    }
    show() {
      system.shown.push(this)
    }
    close() {
      this.closed = true
      this.handlers.get('close')?.()
    }
    emit(event: string) {
      this.handlers.get(event)?.()
    }
  },
}))
const { createAgentNotifier } = await import('../src/main/agentNotifier')
const { createBanners } = await import('../src/main/banner')
const shows = (notices: ComputerNotices) => ({ notices: async () => notices, banner: createBanners(() => notices) })

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function setup(
  goal: unknown = null,
  helpers: { active: number }[] = [],
  focused = true,
  elsewhere = false,
  notifications?: unknown,
  reportsTo?: string,
  notices = NOTICES,
) {
  const send = vi.fn()
  const invoke = vi.fn(async (method: string) => {
    if (method === 'notifications.elsewhere') return elsewhere
    if (method === 'agent.goal') return goal
    if (method === 'agent.get') return { id: 's1', taskId: 't1', title: 'A thread' }
    if (method === 'tasks.list')
      return [{ id: 't1', title: 'A thread', helperSummary: helpers[0] ?? null, ...(reportsTo ? { reportsTo } : {}) }]
    return null
  })
  const window = {
    isDestroyed: () => false,
    isFocused: () => focused,
    isVisible: () => true,
    isMinimized: () => false,
  } as unknown as BrowserWindow
  const openPlace = vi.fn()
  const notifier = createAgentNotifier({
    ...shows(notices),
    window,
    send,
    invoke,
    openPlace,
    preferences: async () => ({ notifications: notifications ?? DEFAULT_NOTIFICATION_PREFERENCES }) as never,
  })
  return { notifier, send, openPlace }
}
const wait = (extra: Record<string, unknown>) => ({
  sessionId: 's1',
  event: { kind: 'provider-wait', retryAt: 5_000, updatedAt: 1, ...extra },
})

it('tells the user once when a limit reset while auto-resume is off', async () => {
  const { notifier, send } = setup()
  notifier.observe('agent:event', wait({ resetNotifiedAt: 7_000 }))
  notifier.observe('agent:event', wait({ resetNotifiedAt: 7_000 }))
  await flush()
  expect(send).toHaveBeenCalledTimes(1)
  expect(send).toHaveBeenCalledWith(
    'notify:inapp',
    expect.objectContaining({ kind: 'input', body: expect.stringContaining('Limit has reset') }),
  )
})

it('stays quiet for a wait that has not reset, and for a cleared wait', async () => {
  const { notifier, send } = setup()
  notifier.observe('agent:event', wait({}))
  notifier.observe('agent:event', wait({ retryAt: null, resetNotifiedAt: 7_000 }))
  await flush()
  expect(send).not.toHaveBeenCalled()
})

it('announces a later wait again', async () => {
  const { notifier, send } = setup()
  notifier.observe('agent:event', wait({ resetNotifiedAt: 7_000 }))
  notifier.observe('agent:event', wait({ resetNotifiedAt: 9_000 }))
  await flush()
  expect(send).toHaveBeenCalledTimes(2)
})

const turnEnds = async (goal: unknown) => {
  const { notifier, send } = setup(goal)
  notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'running' } })
  notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'idle' } })
  await flush()
  return send
}
const heldGoal = (patch: Record<string, unknown>) => ({
  id: 'g',
  objective: 'Ship',
  turns: 1,
  reason: '',
  updatedAt: 1,
  ...patch,
})

it('does not say a turn is done while its goal waits out a usage limit', async () => {
  expect(await turnEnds(heldGoal({ status: 'paused', pausedBy: 'provider-limit' }))).not.toHaveBeenCalled()
  expect(await turnEnds(heldGoal({ status: 'active' }))).not.toHaveBeenCalled()
})

it('still says a turn is done when its goal was paused by the user', async () => {
  expect(await turnEnds(heldGoal({ status: 'paused', pausedBy: 'user' }))).toHaveBeenCalledTimes(1)
  expect(await turnEnds(heldGoal({ status: 'paused' }))).toHaveBeenCalledTimes(1)
  expect(await turnEnds(null)).toHaveBeenCalledTimes(1)
})

it('leaves a thread that reports to a chat to that chat, but still says when it needs the person', async () => {
  const { notifier, send } = setup(null, [], true, false, undefined, 'chat')
  const state = (value: string) =>
    notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: value } })
  state('running')
  state('idle')
  state('running')
  state('failed')
  await flush()
  expect(send).not.toHaveBeenCalled()
  state('running')
  state('needs-input')
  await flush()
  expect(send).toHaveBeenCalledTimes(1)
  expect(send).toHaveBeenCalledWith('notify:inapp', expect.objectContaining({ kind: 'input' }))
})

it('holds the finished notice while a helper still runs and sends it when the thread goes idle again', async () => {
  const helpers = [{ active: 1 }]
  const { notifier, send } = setup(null, helpers)
  const state = (value: string) =>
    notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: value } })
  state('running')
  state('idle')
  await flush()
  expect(send).not.toHaveBeenCalled()
  helpers[0] = { active: 0 }
  state('idle')
  await flush()
  expect(send).toHaveBeenCalledTimes(1)
  expect(send).toHaveBeenCalledWith('notify:inapp', expect.objectContaining({ kind: 'done' }))
  state('idle')
  await flush()
  expect(send).toHaveBeenCalledTimes(1)
})

it('closes a system notification once its notice is read on another device', async () => {
  system.supported = true
  system.shown.length = 0
  try {
    const { notifier } = setup(null, [], false)
    notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'running' } })
    notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'idle' } })
    await flush()
    expect(system.shown).toHaveLength(1)
    // A list without the notice yet (it may trail the banner) leaves the banner alone.
    notifier.observe('notices:changed', [])
    expect(system.shown[0]!.closed).toBe(false)
    notifier.observe('notices:changed', [{ id: 'agent:s1' }])
    expect(system.shown[0]!.closed).toBe(false)
    notifier.observe('notices:changed', [])
    expect(system.shown[0]!.closed).toBe(true)
  } finally {
    system.supported = false
  }
})

it('keeps a question’s banner until that question is answered, and ends a thread’s once it goes on', async () => {
  system.supported = true
  system.shown.length = 0
  const event = (value: object) => ({ sessionId: 's1', event: value })
  const asked = (requestId: string) => event({ kind: 'question', responseMode: 'message', requestId })
  const resolved = (requestId: string) => event({ kind: 'request-resolved', requestId, outcome: 'answered' })
  try {
    const { notifier } = setup(null, [], false)
    notifier.observe('agent:event', event({ kind: 'state', state: 'running' }))
    notifier.observe('agent:event', asked('q1'))
    notifier.observe('agent:event', asked('q2'))
    await flush()
    notifier.observe('agent:event', event({ kind: 'state', state: 'idle' }))
    await flush()
    const closed = () => system.shown.map((banner) => banner.closed)
    expect(closed()).toEqual([false, false, false])
    notifier.observe('agent:event', event({ kind: 'state', state: 'running' }))
    expect(closed()).toEqual([false, false, true])
    notifier.observe('agent:event', resolved('q1'))
    expect(closed()).toEqual([true, false, true])
    // Answered elsewhere before its banner was up: it never shows.
    notifier.observe('agent:event', asked('q3'))
    notifier.observe('agent:event', resolved('q3'))
    await flush()
    expect(system.shown).toHaveLength(3)
  } finally {
    system.supported = false
  }
})

/** One event of each kind, as the host sends it. */
const happens: Record<NoticeEvent, (observe: (channel: string, payload: unknown) => void) => void> = {
  'needs-you': (observe) => threadEvents(observe, { kind: 'question', requestId: 'q' }, 'needs-input'),
  finished: (observe) => threadEvents(observe, null, 'idle'),
  failures: (observe) => threadEvents(observe, null, 'failed'),
  routines: (observe) => observe('notices:changed', [reminder]),
  reviews: (observe) => observe('notices:changed', [review]),
  artifacts: (observe) =>
    observe('artifacts:changed', { artifactId: 'a1', notice: { title: 'Budget', body: 'Over budget' } }),
}
function threadEvents(observe: (channel: string, payload: unknown) => void, asks: object | null, state: string) {
  observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'running' } })
  if (asks) observe('agent:event', { sessionId: 's1', event: asks })
  observe('agent:event', { sessionId: 's1', event: { kind: 'state', state } })
}
const listed = { sessionId: '', at: Date.now() }
const reminder = {
  ...listed,
  id: 'reminder:r1',
  taskId: '',
  routineId: 'r1',
  kind: 'reminder',
  title: 'Standup',
  body: 'Standup',
}
const review = {
  ...listed,
  id: 'review:u:1',
  taskId: '',
  kind: 'review',
  title: '#1 Fix login',
  body: '',
  url: 'https://github.com/a/b/pull/1',
}
const withBanners = async (run: () => Promise<void>) => {
  Object.assign(system, { supported: true })
  system.shown.length = 0
  created.length = 0
  try {
    await run()
  } finally {
    system.supported = false
  }
}
const every = (how: ComputerNotice) => Object.fromEntries(NOTICE_EVENTS.map((event) => [event, how]))

it('shows a banner for each event set to Banner, and turning one off stops exactly that one', () =>
  withBanners(async () => {
    for (const off of NOTICE_EVENTS)
      for (const how of ['off', 'app'] as const) {
        const seen: NoticeEvent[] = []
        for (const event of NOTICE_EVENTS) {
          system.shown.length = 0
          const { notifier } = setup(
            null,
            [],
            false,
            false,
            undefined,
            undefined,
            choices({ ...every('banner'), [off]: how }),
          )
          happens[event](notifier.observe)
          await flush()
          if (system.shown.length) seen.push(event)
        }
        expect(seen).toEqual(NOTICE_EVENTS.filter((event) => event !== off))
      }
  }))

it('shows a thread’s event in Ramu when set to Banner or Only in Ramu, and not when off', async () => {
  for (const event of ['needs-you', 'finished', 'failures'] as const)
    for (const how of ['banner', 'app', 'off'] as const) {
      const { notifier, send } = setup(null, [], true, false, undefined, undefined, choices({ [event]: how }))
      happens[event](notifier.observe)
      await flush()
      expect([event, how, send.mock.calls.length]).toEqual([event, how, how === 'off' ? 0 : 1])
    }
})

it('announces a listed notice once, never one from before, and a click opens what it is about', () =>
  withBanners(async () => {
    const { notifier, openPlace } = setup(null, [], false, false, undefined, undefined, choices(every('banner')))
    const old = { ...review, id: 'review:u:0', at: Date.now() - 3_600_000 }
    notifier.observe('notices:changed', [reminder, review, old])
    await flush()
    expect(created.map(({ title }) => title)).toEqual(['Standup'])
    notifier.observe('notices:changed', [{ ...review, id: 'review:u:2' }, reminder, old])
    await flush()
    expect(created).toHaveLength(2)
    expect(created[1]!.title).toContain('#1 Fix login')
    system.shown[1]!.emit('click')
    expect(openPlace).toHaveBeenLastCalledWith({ kind: 'pull-request', url: review.url })
    // A paused routine is only listed.
    notifier.observe('notices:changed', [{ ...reminder, id: 'routine-paused:r1' }])
    await flush()
    expect(created).toHaveLength(2)
  }))

/** Quiet hours around now, whatever time the test runs. */
function quietNow() {
  const clock = (offset: number) => {
    const date = new Date(Date.now() + offset)
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  }
  return { enabled: true, start: clock(-3_600_000), end: clock(3_600_000) }
}

it('shows a banner for a reminder and an ended wait by default, and holds the wait in quiet hours', () =>
  withBanners(async () => {
    const shown = async (enabled: boolean) => {
      created.length = 0
      const quietHours = { ...quietNow(), enabled }
      const preferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, quietHours }
      const { notifier } = setup(null, [], false, false, preferences, undefined, DEFAULT_COMPUTER_NOTICES)
      notifier.observe('notices:changed', [])
      notifier.observe('notices:changed', [reminder, { ...reminder, id: 'wait:w1', title: 'Checks passed' }])
      await flush()
      return created.map(({ title }) => title)
    }
    expect(await shown(false)).toEqual(['Standup', 'Checks passed'])
    // The person set the reminder's time themselves.
    expect(await shown(true)).toEqual(['Standup'])
  }))

const runEnded = { ...listed, id: 'agent:s1', taskId: 't1', sessionId: 's1', title: 'A thread', body: 'Finished' }

it('shows a routine’s run once, at its end, with Finished work off, and an ordinary thread not at all', () =>
  withBanners(async () => {
    const { notifier } = setup(null, [], false, false, undefined, undefined, DEFAULT_COMPUTER_NOTICES)
    const turn = async (extra: object) => {
      notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'running' } })
      notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'idle' }, ...extra })
      await flush()
    }
    notifier.observe('notices:changed', [])
    await turn({ routineRun: true })
    expect(created).toHaveLength(0)
    const ended = { ...runEnded, kind: 'done', routineRun: 'run-1' }
    notifier.observe('notices:changed', [ended])
    notifier.observe('notices:changed', [ended])
    await flush()
    expect(created).toMatchObject([{ title: 'A thread', body: 'Finished' }])
    // The person goes on in its thread, and a run told another way is only listed.
    await turn({})
    notifier.observe('notices:changed', [{ ...runEnded, kind: 'done', at: Date.now() + 1 }])
    await flush()
    expect(created).toHaveLength(1)
  }))

it('counts a run whose check never passed as failed work, and keeps Routines off quiet', () =>
  withBanners(async () => {
    const quiet = setup(null, [], false, false, undefined, undefined, choices({ routines: 'off' })).notifier
    quiet.observe('notices:changed', [{ ...runEnded, kind: 'done', routineRun: 'run-1' }])
    await flush()
    expect(created).toHaveLength(0)
    quiet.observe('notices:changed', [{ ...runEnded, kind: 'failed', routineRun: 'run-2', at: Date.now() + 1 }])
    await flush()
    expect(created).toMatchObject([{ body: 'Stopped with an error' }])
  }))

it('shows a run that could not start, which has no thread', () =>
  withBanners(async () => {
    const { notifier } = setup(null, [], false, false, undefined, undefined, DEFAULT_COMPUTER_NOTICES)
    notifier.observe('notices:changed', [
      { ...reminder, id: 'routine-failed:r1', title: 'Morning brief', body: 'A run could not start.' },
    ])
    await flush()
    expect(created).toMatchObject([{ title: 'Morning brief', body: 'A run could not start.' }])
  }))

describe('banners kept through quiet hours', () => {
  const quietHours = { enabled: true, start: '22:00', end: '07:00' }
  const night = (notices = DEFAULT_COMPUTER_NOTICES) => {
    vi.useFakeTimers({ now: new Date(2026, 11, 5, 23, 0) })
    created.length = system.shown.length = 0
    system.supported = true
    const made = setup(null, [], false, false, { ...DEFAULT_NOTIFICATION_PREFERENCES, quietHours }, undefined, notices)
    made.notifier.observe('notices:changed', [])
    return { ...made, item: (item: object) => ({ ...item, at: Date.now() }) }
  }
  const morning = () => vi.advanceTimersByTimeAsync(8 * 3_600_000)
  afterEach(() => {
    vi.useRealTimers()
    system.supported = false
  })

  it('shows them as one when quiet hours end', async () => {
    const { notifier, openPlace, item } = night()
    notifier.observe('notices:changed', [item(review)])
    happens.failures(notifier.observe)
    await vi.advanceTimersByTimeAsync(7 * 3_600_000)
    expect(created).toHaveLength(0)
    await morning()
    expect(created).toMatchObject([
      { title: 'Ramu', body: '1 thread stopped with an error, 1 review is waiting on you' },
    ])
    system.shown[0]!.emit('click')
    expect(openPlace).toHaveBeenCalledWith({ kind: 'needs-you' })
  })

  it('shows one that is alone as itself, and none that was dealt with meanwhile', async () => {
    const { notifier, item } = night()
    const asked = item(review)
    notifier.observe('notices:changed', [asked])
    happens.failures(notifier.observe)
    await vi.advanceTimersByTimeAsync(1000)
    // The thread was started again from another device.
    notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'running' } })
    await morning()
    expect(created).toMatchObject([{ title: 'Review requested: #1 Fix login' }])
    created.length = 0
    vi.setSystemTime(new Date(2026, 11, 6, 23, 0))
    const other = { ...item(review), id: 'review:u:9' }
    notifier.observe('notices:changed', [other, asked])
    await vi.advanceTimersByTimeAsync(1000)
    notifier.observe('notices:changed', [asked])
    await morning()
    expect(created).toHaveLength(0)
  })
})

it('raises no system notification in quiet hours, and none for a finish that was not asked for', async () => {
  system.supported = true
  system.shown.length = 0
  const finish = async (quietHours: unknown, focused: boolean, notices = NOTICES) => {
    const { notifier, send } = setup(
      null,
      [],
      focused,
      false,
      { ...DEFAULT_NOTIFICATION_PREFERENCES, quietHours },
      undefined,
      notices,
    )
    notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'running' } })
    notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'idle' } })
    await flush()
    return send
  }
  const quiet = quietNow()
  try {
    await finish({ ...quiet, enabled: false }, false, DEFAULT_COMPUTER_NOTICES)
    expect(system.shown).toHaveLength(0)
    await finish({ ...quiet, enabled: false }, false)
    expect(system.shown).toHaveLength(1)
    system.shown.length = 0
    await finish(quiet, false)
    expect(system.shown).toHaveLength(0)
    // The person is in front of the app: its own banner still shows.
    expect(await finish(quiet, true)).toHaveBeenCalledTimes(1)
  } finally {
    system.supported = false
  }
})

it('raises no system notification while the person is using Ramu on their phone', async () => {
  system.supported = true
  system.shown.length = 0
  try {
    const { notifier, send } = setup(null, [], false, true)
    notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'running' } })
    notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'idle' } })
    await flush()
    expect(system.shown).toHaveLength(0)
    expect(send).not.toHaveBeenCalled()
  } finally {
    system.supported = false
  }
})

it("names a chat app's conversation thread like any thread, after its host, and its click opens it", async () => {
  system.supported = true
  system.shown.length = 0
  const send = vi.fn()
  const reveal = vi.fn()
  const invoke = vi.fn(async (method: string) => {
    if (method === 'notifications.elsewhere') return false
    if (method === 'agent.get') return { id: 's1', taskId: 'main', title: 'Telegram' }
    if (method === 'tasks.list') return [{ id: 'main', title: 'Telegram @ramu_bot' }]
    return null
  })
  const window = {
    isDestroyed: () => false,
    isFocused: () => false,
    isVisible: () => true,
    isMinimized: () => false,
    restore: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
  } as unknown as BrowserWindow
  const notifier = createAgentNotifier({
    ...shows(NOTICES),
    window,
    send,
    invoke,
    label: () => 'Ahmads-mini-m4',
    reveal,
    preferences: async () => ({ notifications: DEFAULT_NOTIFICATION_PREFERENCES }) as never,
  })
  notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'running' } })
  notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'idle' } })
  await flush()
  await flush()
  expect(system.shown).toHaveLength(1)
  expect(created.at(-1)).toMatchObject({ title: 'Ahmads-mini-m4 · Telegram @ramu_bot' })
  system.shown[0]!.emit('click')
  expect(reveal).toHaveBeenCalledWith({ taskId: 'main', sessionId: 's1' })
  // Shown again for the next turn, then read on any device: the host's list drops the notice and the banner closes.
  notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'running' } })
  notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'idle' } })
  await flush()
  await flush()
  notifier.observe('notices:changed', [{ id: 'agent:s1' }])
  notifier.observe('notices:changed', [])
  expect(system.shown[1]!.closed).toBe(true)
  system.supported = false
})

it('raises no system notification about a conversation the window shows, even with another app in front', async () => {
  system.supported = true
  system.shown.length = 0
  let shown = true
  const invoke = vi.fn(async (method: string) => {
    if (method === 'notifications.elsewhere') return false
    if (method === 'agent.get') return { id: 's1', taskId: 'main', title: 'Fix login' }
    if (method === 'tasks.list') return [{ id: 'main', title: 'Fix login' }]
    return null
  })
  const window = {
    isDestroyed: () => false,
    isFocused: () => false,
    isVisible: () => true,
    isMinimized: () => false,
  } as unknown as BrowserWindow
  const notifier = createAgentNotifier({
    ...shows(NOTICES),
    window,
    send: vi.fn(),
    invoke,
    onScreen: (taskId) => shown && taskId === 'main',
    preferences: async () => ({ notifications: DEFAULT_NOTIFICATION_PREFERENCES }) as never,
  })
  const turn = async () => {
    notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'running' } })
    notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'idle' } })
    await flush()
    await flush()
  }
  await turn()
  expect(system.shown).toHaveLength(0)
  // Off screen again: the next turn's news reaches the person.
  shown = false
  await turn()
  expect(system.shown).toHaveLength(1)
  system.supported = false
})
