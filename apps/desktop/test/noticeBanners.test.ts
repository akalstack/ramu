import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_NOTIFICATION_PREFERENCES, DESK_WAIT_MS } from '@ramu/shared/chat/noticeRouting'
import { DEFAULT_COMPUTER_NOTICES, type ComputerNotice } from '@ramu/shared/chat/computerNotices'

interface Banner {
  title: string
  body: string
  silent?: boolean
  closed: boolean
  emit(event: string): void
}
/** What the system does with a notification, and the ones it showed. */
const system = vi.hoisted(() => ({ outcome: 'show' as 'show' | 'failed' | 'nothing', banners: [] as Banner[] }))
vi.mock('electron', () => ({
  Notification: class {
    static isSupported = () => true
    closed = false
    private handlers: Record<string, (() => void)[]> = {}
    constructor(readonly options: { title: string; body: string; silent?: boolean }) {
      Object.assign(this, options)
    }
    on(event: string, handler: () => void) {
      ;(this.handlers[event] ??= []).push(handler)
    }
    emit(event: string) {
      for (const handler of this.handlers[event] ?? []) handler()
    }
    show() {
      if (system.outcome === 'show') system.banners.push(this as unknown as Banner)
      if (system.outcome !== 'nothing') this.emit(system.outcome)
    }
    close() {
      this.closed = true
      this.emit('close')
    }
  },
}))
const { createAgentNotifier } = await import('../src/main/agentNotifier')
const { createBanners } = await import('../src/main/banner')

function setup() {
  const state = {
    inUse: true,
    focused: false,
    elsewhere: false,
    how: 'banner' as ComputerNotice,
    quietHours: DEFAULT_NOTIFICATION_PREFERENCES.quietHours,
  }
  const said: { tokens: string[]; state: string }[] = []
  const notices = () => ({
    ...DEFAULT_COMPUTER_NOTICES,
    events: Object.fromEntries(
      Object.keys(DEFAULT_COMPUTER_NOTICES.events).map((event) => [event, state.how]),
    ) as typeof DEFAULT_COMPUTER_NOTICES.events,
  })
  const openPlace = vi.fn()
  const notifier = createAgentNotifier({
    window: {
      isDestroyed: () => false,
      isFocused: () => state.focused,
      isVisible: () => true,
      isMinimized: () => false,
      show: () => {},
      focus: () => {},
    } as unknown as BrowserWindow,
    send: () => {},
    invoke: async (method, args) => {
      if (method === 'notifications.banner') said.push(args![0] as (typeof said)[number])
      if (method === 'notifications.elsewhere') return state.elsewhere
      if (method === 'agent.get') return { id: args![0], taskId: `t-${args![0]}`, title: `Thread ${args![0]}` }
      if (method === 'tasks.list') return []
      return null
    },
    preferences: async () =>
      ({ notifications: { ...DEFAULT_NOTIFICATION_PREFERENCES, quietHours: state.quietHours } }) as never,
    notices: async () => notices(),
    banner: createBanners(notices),
    openPlace,
    inUse: () => state.inUse,
  })
  const ends = (sessionId: string, how: 'idle' | 'failed' | 'needs-input', at = 5) => {
    notifier.observe('agent:event', { sessionId, event: { kind: 'state', state: 'running' } })
    notifier.observe('agent:event', { sessionId, event: { kind: 'state', state: how, at } })
  }
  const ask = (...ids: string[]) =>
    notifier.observe('notices:ask', { asks: ids.map((id) => ({ token: `#${id}`, id })) })
  return { state, said, notifier, ends, ask, openPlace }
}
const settled = () => vi.advanceTimersByTimeAsync(0)
const open = () => system.banners.filter(({ closed }) => !closed).map(({ title, body }) => `${title}: ${body}`)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 5, 10, 0))
  Object.assign(system, { outcome: 'show', banners: [] })
})
afterEach(() => vi.useRealTimers())

describe('what the host hears of a banner', () => {
  const FAILED = 'agent:s1:failed:5'

  it('that it was shown, whether the host asks before or after', async () => {
    const { said, ends, ask } = setup()
    ends('s1', 'failed')
    ask(FAILED)
    expect(said).toEqual([])
    await settled()
    expect(said).toEqual([{ tokens: [`#${FAILED}`], state: 'shown' }])
    ends('s2', 'needs-input', 7)
    await settled()
    ask('agent:s2:input:7')
    expect(said.at(-1)).toEqual({ tokens: ['#agent:s2:input:7'], state: 'shown' })
  })

  it.each([
    ['the event is off', { how: 'off' }],
    ['it shows only in Ramu', { how: 'app' }],
    ['Ramu is in front and shows a toast', { focused: true }],
    ['another device shows it', { elsewhere: true }],
    ['the person is away', { inUse: false }],
  ] as const)('that it was missed when %s', async (_why, change) => {
    const { state, said, ends, ask } = setup()
    Object.assign(state, change)
    ends('s1', 'failed')
    ask(FAILED)
    await settled()
    expect(said).toEqual([{ tokens: [`#${FAILED}`], state: 'missed' }])
  })

  it('that it was missed when the system refuses it, and nothing while the system does not say', async () => {
    const { said, ends, ask } = setup()
    system.outcome = 'failed'
    ends('s1', 'failed')
    ask(FAILED)
    await settled()
    expect(said).toEqual([{ tokens: [`#${FAILED}`], state: 'missed' }])
    system.outcome = 'nothing'
    ends('s1', 'failed', 6)
    ask('agent:s1:failed:6')
    await settled()
    expect(said).toHaveLength(1)
  })

  it('that it was missed for a notice it knows nothing of, an earlier banner about the same thread included', async () => {
    const { said, ends, ask } = setup()
    ends('s1', 'failed')
    await settled()
    ask('agent:s1:failed:6')
    expect(said).toEqual([{ tokens: ['#agent:s1:failed:6'], state: 'missed' }])
  })

  it('nothing while quiet hours keep it, and that it was shown once they end', async () => {
    const { state, said, ends, ask } = setup()
    state.quietHours = { enabled: true, start: '09:00', end: '11:00' }
    ends('s1', 'failed')
    ends('s2', 'failed')
    await settled()
    expect(system.banners).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(open()).toEqual(['Ramu: 2 threads stopped with an error'])
    ask(FAILED, 'agent:s2:failed:5')
    expect(said).toEqual([{ tokens: [`#${FAILED}`, '#agent:s2:failed:5'], state: 'shown' }])
  })

  it.each(['locks', 'goes idle'] as const)('that the person left when the computer %s during the wait', async (how) => {
    const { state, said, notifier, ends, ask } = setup()
    ends('s1', 'failed')
    ask(FAILED)
    await settled()
    state.inUse = false
    if (how === 'locks') notifier.leave()
    else await vi.advanceTimersByTimeAsync(10_000)
    expect(said.at(-1)).toEqual({ tokens: [`#${FAILED}`], state: 'left' })
    await vi.advanceTimersByTimeAsync(DESK_WAIT_MS)
    expect(said).toHaveLength(2)
  })

  it('that the person opened it, and nothing about leaving once the wait is over', async () => {
    const { state, said, ends, ask } = setup()
    for (const id of ['s1', 's2']) ends(id, 'failed')
    ask(FAILED, 'agent:s2:failed:5')
    await settled()
    system.banners[0]!.emit('click')
    expect(said.at(-1)).toEqual({ tokens: [`#${FAILED}`], state: 'opened' })
    const before = said.length
    await vi.advanceTimersByTimeAsync(DESK_WAIT_MS + 30_000)
    state.inUse = false
    await vi.advanceTimersByTimeAsync(30_000)
    expect(said).toHaveLength(before)
  })

  it('of notices it reads from the list or an artifact, by the id the host tells the phone', async () => {
    const { said, notifier, ask } = setup()
    const listed = { sessionId: '', taskId: '', at: Date.now(), title: 'Morning', body: '' }
    notifier.observe('notices:changed', [])
    notifier.observe('notices:changed', [
      { ...listed, id: 'review:u', kind: 'review', url: 'https://github.com/a/b/pull/1' },
      { ...listed, id: 'wait:w', kind: 'reminder' },
      { ...listed, id: 'routine-failed:r', toldAs: 'routine-run:1', kind: 'reminder', routineId: 'r' },
      { ...listed, id: 'agent:s1', sessionId: 's1', kind: 'done', routineRun: '2' },
    ])
    notifier.observe('artifacts:changed', { artifactId: 'a', notice: { id: 'artifact:a:9', title: 'T', body: 'B' } })
    const ids = ['review:u', 'wait:w', 'routine-run:1', 'routine-run:2:ended', 'artifact:a:9']
    ask(...ids)
    await settled()
    expect(said.every(({ state }) => state === 'shown')).toBe(true)
    expect(said.flatMap(({ tokens }) => tokens).sort()).toEqual(ids.map((id) => `#${id}`).sort())
  })
})

describe('several banners close together', () => {
  it('stay apart up to two, and become one from the third, which closes when all of it was dealt with', async () => {
    const { ends, notifier, openPlace } = setup()
    ends('s1', 'idle')
    ends('s2', 'idle')
    await settled()
    expect(open()).toEqual(['Thread s1: Finished', 'Thread s2: Finished'])
    ends('s3', 'failed')
    await settled()
    expect(open()).toEqual(['Ramu: 1 thread stopped with an error, 2 threads finished'])
    ends('s4', 'idle')
    await settled()
    expect(open()).toEqual(['Ramu: 1 thread stopped with an error, 3 threads finished'])
    // One sound for the burst.
    expect(system.banners.map(({ silent }) => silent)).toEqual([false, false, false, true])
    system.banners.at(-1)!.emit('click')
    expect(openPlace).toHaveBeenCalledWith({ kind: 'needs-you' })
    for (const id of ['s5', 's6', 's7']) ends(id, 'idle')
    await settled()
    expect(open().at(-1)).toBe('Ramu: 3 threads finished')
    const list = ['s5', 's6', 's7'].map((id) => ({ id: `agent:${id}`, at: 0 }))
    notifier.observe('notices:changed', list)
    notifier.observe('notices:changed', list.slice(0, 1))
    expect(open().at(-1)).toBe('Ramu: 3 threads finished')
    notifier.observe('notices:changed', [])
    expect(open()).not.toContain('Ramu: 3 threads finished')
  })

  it('stay apart when they do not come within seconds', async () => {
    const { ends } = setup()
    for (const id of ['s1', 's2', 's3']) {
      ends(id, 'idle')
      await vi.advanceTimersByTimeAsync(4_000)
    }
    expect(open()).toHaveLength(3)
  })

  it('never take in a request that waits for the person, nor a reminder they set', async () => {
    const { ends, notifier } = setup()
    notifier.observe('notices:changed', [])
    for (const id of ['s1', 's2', 's3']) ends(id, 'needs-input')
    ends('s4', 'idle')
    ends('s5', 'idle')
    const reminder = { id: 'reminder:r', routineId: 'r', kind: 'reminder', taskId: '', sessionId: '' }
    notifier.observe('notices:changed', [{ ...reminder, title: 'Stand-up', body: 'Now', at: Date.now() }])
    await settled()
    ends('s6', 'idle')
    await settled()
    expect(open().sort()).toEqual([
      'Ramu: 3 threads finished',
      'Stand-up: Now',
      'Thread s1: Needs your input',
      'Thread s2: Needs your input',
      'Thread s3: Needs your input',
    ])
  })

  it('keep the separate banners when the system refuses the one that would replace them', async () => {
    const { said, ends, ask } = setup()
    ends('s1', 'idle')
    ends('s2', 'idle')
    await settled()
    system.outcome = 'failed'
    ends('s3', 'idle')
    await settled()
    expect(open()).toEqual(['Thread s1: Finished', 'Thread s2: Finished'])
    ask('agent:s1:done:5', 'agent:s3:done:5')
    expect(said.map(({ tokens, state }) => [state, ...tokens])).toEqual([
      ['shown', '#agent:s1:done:5'],
      ['missed', '#agent:s3:done:5'],
    ])
  })
})
