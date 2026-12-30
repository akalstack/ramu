import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { AgentEvent, AgentSessionInfo } from '@ramu/shared/types'
import type { TranscriptPage } from '@ramu/shared/transcriptPage'
import type { HeldTranscript } from '../src/views/agent/lib/heldTranscripts'
import { createReadAhead, type ReadAheadHost } from '../src/views/agent/lib/readAhead'

type Listener = (payload: never) => void

const user = (text: string) => ({ kind: 'user', text }) as AgentEvent
const reply = (text: string) => ({ kind: 'text', text }) as AgentEvent

function fakeHost(rows: (session: string) => AgentEvent[] = (session) => [user('go'), reply(`end of ${session}`)]) {
  const listeners = new Map<string, Set<Listener>>()
  return {
    // As a host that gives no pages; `paged` is one that does.
    page: vi.fn<ReadAheadHost['page']>((session) =>
      Promise.resolve({ complete: true, events: rows(session).map((event, index) => ({ seq: index + 1, event })) }),
    ),
    session: vi.fn(() => Promise.resolve({})),
    sessions: vi.fn((task: string) => Promise.resolve([{ id: `${task}-s`, createdAt: 1 } as AgentSessionInfo])),
    on(channel: string, listener: Listener) {
      const all = listeners.get(channel) ?? new Set()
      listeners.set(channel, all.add(listener))
      return () => void all.delete(listener)
    },
    tell(channel: string, payload: object) {
      for (const listener of listeners.get(channel) ?? []) listener(payload as never)
    },
  }
}

const start = (host = fakeHost(), holds = () => false, saved: () => HeldTranscript | undefined = () => undefined) => {
  const ahead = createReadAhead({ holds, saved, whenIdle: (run) => run() })
  const stop = ahead.follow('h', host)
  return { ahead, host, stop }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
const settle = (ms = 5000) => vi.advanceTimersByTimeAsync(ms)

test('a listed thread is read before it is opened, and is current', async () => {
  const { ahead } = start()
  ahead.listed('h', 'a')
  await settle(50)
  expect([...ahead.tail('h', 'a-s')!.rows.values()].map(({ event }) => event)).toEqual([
    user('go'),
    reply('end of a-s'),
  ])
  expect(ahead.isCurrent('h', 'a-s')).toBe(true)
  expect(ahead.isCurrent('other', 'a-s')).toBe(false)
})

test('one under the pointer is read before the rest', async () => {
  const { ahead, host } = start()
  for (const task of ['a', 'b', 'c']) ahead.listed('h', task)
  ahead.near('h', 'c')
  await settle()
  expect(host.sessions.mock.calls.map(([task]) => task)).toEqual(['c', 'a', 'b'])
})

test('a row that left the list before its turn is not read', async () => {
  const { ahead, host } = start()
  ahead.listed('h', 'a')()
  await settle()
  expect(host.page).not.toHaveBeenCalled()
})

test('a thread that is written in is read again once it is quiet, and is not current until then', async () => {
  const { ahead, host } = start()
  ahead.listed('h', 'a')
  await settle()
  for (let n = 0; n < 5; n += 1) {
    host.tell('agent:event', { sessionId: 'a-s' })
    await settle(500)
  }
  expect(ahead.isCurrent('h', 'a-s')).toBe(false)
  expect(host.page).toHaveBeenCalledTimes(1)
  await settle()
  expect(host.page).toHaveBeenCalledTimes(2)
  expect(ahead.isCurrent('h', 'a-s')).toBe(true)
})

test('what a rewind took back is not shown', async () => {
  const { ahead, host } = start()
  ahead.listed('h', 'a')
  await settle()
  host.tell('agent:rewound', { sessionId: 'a-s', seq: 2 })
  expect(ahead.tail('h', 'a-s')).toBeUndefined()
})

test('a conversation this window holds is not read, and its copy is current until something is written', async () => {
  const { ahead, host } = start(fakeHost(), () => true)
  ahead.listed('h', 'a')
  await settle()
  expect(host.page).not.toHaveBeenCalled()
  ahead.upToDate('h', 'a-s')
  expect(ahead.isCurrent('h', 'a-s')).toBe(true)
  host.tell('agent:event', { sessionId: 'a-s' })
  expect(ahead.isCurrent('h', 'a-s')).toBe(false)
})

test('a connection that dropped may have lost rows: everything is read again', async () => {
  const { ahead, host } = start()
  ahead.listed('h', 'a')
  await settle()
  host.tell('background:connection', { connected: true })
  expect(ahead.isCurrent('h', 'a-s')).toBe(false)
  await settle()
  expect(host.page).toHaveBeenCalledTimes(2)
})

test('a host that cannot answer is not asked over and over', async () => {
  const host = fakeHost()
  host.page.mockRejectedValue(new Error('away'))
  const { ahead } = start(host)
  ahead.listed('h', 'a')
  await settle(60_000)
  expect(host.page).toHaveBeenCalledTimes(1)
  expect(ahead.tail('h', 'a-s')).toBeUndefined()
})

test('only the last turns of a very long answer are kept, from the start of a turn', async () => {
  const long = 'x'.repeat(100_000)
  const { ahead } = start(fakeHost(() => [user('1'), reply(long), user('2'), reply(long), user('3'), reply(long)]))
  ahead.listed('h', 'a')
  await settle()
  expect([...ahead.tail('h', 'a-s')!.rows.keys()]).toEqual([3, 4, 5, 6])
})

test('a single row larger than what is kept is still shown', async () => {
  const { ahead } = start(fakeHost(() => [user('1'), reply('x'.repeat(400_000))]))
  ahead.listed('h', 'a')
  await settle()
  expect([...ahead.tail('h', 'a-s')!.rows.keys()]).toEqual([2])
})

test('what no list shows is let go first, and reading ends', async () => {
  const { ahead, host } = start()
  const leave = ahead.listed('h', 'gone')
  await settle()
  leave()
  for (let n = 0; n < 40; n += 1) ahead.listed('h', `t${n}`)
  await settle(60_000)
  expect(ahead.tail('h', 'gone-s')).toBeUndefined()
  expect(ahead.tail('h', 't0-s')).toBeDefined()
  expect(host.page).toHaveBeenCalledTimes(33)
})

const paged = (page: Partial<TranscriptPage>): TranscriptPage => ({
  reset: true,
  cursor: 10,
  mark: '4.4',
  from: 3,
  complete: false,
  lastSeq: 4,
  revision: 0,
  apart: [],
  events: [
    { seq: 3, event: user('go') },
    { seq: 4, event: reply('done') },
  ],
  ...page,
})

test('read again, a thread brings only what changed since, and stays one that can be opened from', async () => {
  const host = fakeHost()
  const { ahead } = start(host)
  const asked = { seq: 1, event: { kind: 'question', requestId: 'q', questions: [] } as unknown as AgentEvent }
  host.page.mockResolvedValueOnce(paged({ apart: [asked] }))
  ahead.listed('h', 'a')
  await settle()
  host.page.mockResolvedValueOnce(
    paged({ reset: false, cursor: 11, mark: '5.5', apart: [asked], events: [{ seq: 5, event: reply('more') }] }),
  )
  host.tell('background:connection', { connected: true })
  await settle()
  expect(host.page.mock.calls[1]![1]).toEqual({ cursor: 10, mark: '4.4', from: 3, complete: false })
  const held = ahead.tail('h', 'a-s')!
  expect(held.position).toEqual({ cursor: 11, mark: '5.5', from: 3, complete: false })
  expect([...held.rows.keys()].sort()).toEqual([1, 3, 4, 5])
})

test('it goes on from what this device saved', async () => {
  const position = { cursor: 10, mark: '4.4', from: 3, complete: false }
  const rows = new Map([
    [3, { event: user('go') }],
    [4, { event: reply('done') }],
  ])
  const host = fakeHost()
  host.page.mockResolvedValueOnce(paged({ reset: false, events: [] }))
  const { ahead } = start(host, undefined, () => ({ rows, cursor: 10, position }))
  ahead.listed('h', 'a')
  await settle()
  expect(host.page).toHaveBeenCalledExactlyOnceWith('a-s', position)
  expect([...ahead.tail('h', 'a-s')!.rows.keys()]).toEqual([3, 4])
})

test('of a very long page the last turns are kept, and their place says where they begin', async () => {
  const long = 'x'.repeat(200_000)
  const host = fakeHost()
  host.page.mockResolvedValueOnce(
    paged({
      from: 1,
      complete: true,
      events: [user('1'), reply(long), user('2'), reply(long)].map((event, index) => ({ seq: index + 1, event })),
    }),
  )
  const { ahead } = start(host)
  ahead.listed('h', 'a')
  await settle()
  const held = ahead.tail('h', 'a-s')!
  expect([...held.rows.keys()]).toEqual([3, 4])
  expect(held.position).toMatchObject({ from: 3, complete: false })
})
