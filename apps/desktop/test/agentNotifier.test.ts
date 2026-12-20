import type { BrowserWindow } from 'electron'
import { expect, it, vi } from 'vitest'
import { DEFAULT_NOTIFICATION_PREFERENCES as DEFAULTS } from '@ramu/shared/chat/noticeRouting'

// Most cases here are about a finished thread, so they ask to be told of it.
const DEFAULT_NOTIFICATION_PREFERENCES = { ...DEFAULTS, notifyFinished: true }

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

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function setup(
  goal: unknown = null,
  helpers: { active: number }[] = [],
  focused = true,
  elsewhere = false,
  notifications?: unknown,
  reportsTo?: string,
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
  const notifier = createAgentNotifier({
    window,
    send,
    invoke,
    preferences: async () => ({ notifications: notifications ?? DEFAULT_NOTIFICATION_PREFERENCES }) as never,
  })
  return { notifier, send }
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

it('tells of a finished thread only when asked to, and always of a failure', async () => {
  const run = async (notifyFinished: boolean, state: 'idle' | 'failed') => {
    const { notifier, send } = setup(null, [], true, false, { ...DEFAULTS, notifyFinished })
    notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'running' } })
    notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state } })
    await flush()
    return send
  }
  expect(await run(false, 'idle')).not.toHaveBeenCalled()
  expect(await run(true, 'idle')).toHaveBeenCalledTimes(1)
  expect(await run(false, 'failed')).toHaveBeenCalledTimes(1)
})

it('reads a host from before the switch by what it had muted', async () => {
  const { notifier, send } = setup(null, [], true, false, { quietHours: DEFAULTS.quietHours, muted: ['done'] })
  notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'running' } })
  notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'idle' } })
  await flush()
  expect(send).not.toHaveBeenCalled()
})

it('raises no system notification in quiet hours, and none for a finish that was not asked for', async () => {
  system.supported = true
  system.shown.length = 0
  const finish = async (notifications: unknown, focused: boolean) => {
    const { notifier, send } = setup(null, [], focused, false, notifications)
    notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'running' } })
    notifier.observe('agent:event', { sessionId: 's1', event: { kind: 'state', state: 'idle' } })
    await flush()
    return send
  }
  // Quiet hours around now, whatever time the test runs.
  const clock = (offset: number) => {
    const date = new Date(Date.now() + offset)
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  }
  const quiet = { enabled: true, start: clock(-3_600_000), end: clock(3_600_000) }
  try {
    await finish({ ...DEFAULTS, notifyFinished: false, quietHours: { ...quiet, enabled: false } }, false)
    expect(system.shown).toHaveLength(0)
    await finish({ ...DEFAULTS, notifyFinished: true, quietHours: { ...quiet, enabled: false } }, false)
    expect(system.shown).toHaveLength(1)
    system.shown.length = 0
    await finish({ ...DEFAULTS, notifyFinished: true, quietHours: quiet }, false)
    expect(system.shown).toHaveLength(0)
    // The person is in front of the app: its own banner still shows.
    expect(await finish({ ...DEFAULTS, notifyFinished: true, quietHours: quiet }, true)).toHaveBeenCalledTimes(1)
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
