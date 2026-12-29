// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import type { Task } from '@ramu/shared/types'
import { WAIT_SHOW_DELAY_MS } from '@ramu/shared/chat/delayedStatus'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useRowStatus, useRowWaiting } from '../src/sidebar/projects/useRowStatus'

const START = 1_000_000
beforeEach(() => void vi.useFakeTimers({ now: START }))
afterEach(() => void vi.useRealTimers())
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms))

const none = { waiting: 0, failed: 0 }
type Messages = Parameters<typeof useRowWaiting>[1]
const going = { count: 1, attention: false, since: START }
const row = (messages: Messages, reachable = true) =>
  renderHook(({ messages, reachable }) => useRowWaiting('task', messages, reachable), {
    initialProps: { messages, reachable },
  })

it('never marks a quick send, and marks a slow one once it has taken a while', () => {
  const quick = row({ outboxed: going, unsent: none })
  expect(quick.result.current).toBeNull()
  pass(WAIT_SHOW_DELAY_MS - 1)
  expect(quick.result.current).toBeNull()
  quick.rerender({ messages: { outboxed: null, unsent: none }, reachable: true })
  pass(10_000)
  expect(quick.result.current).toBeNull()

  const slow = row({ outboxed: { ...going, since: Date.now() }, unsent: none })
  pass(WAIT_SHOW_DELAY_MS - 1)
  expect(slow.result.current).toBeNull()
  pass(1)
  expect(slow.result.current).toEqual({ count: 1, attention: false })
  slow.rerender({ messages: { outboxed: null, unsent: none }, reachable: true })
  expect(slow.result.current).toBeNull()
})

it('marks at once what failed, waits for its files or has no host to go to', () => {
  expect(row({ outboxed: null, unsent: { waiting: 0, failed: 1 } }).result.current).toEqual({
    count: 1,
    attention: true,
  })
  expect(row({ outboxed: { ...going, attention: true }, unsent: none }).result.current?.attention).toBe(true)
  expect(row({ outboxed: null, unsent: { waiting: 1, failed: 0 } }).result.current?.count).toBe(1)
  expect(row({ outboxed: going, unsent: none }, false).result.current).toEqual({ count: 1, attention: false })
})

it('marks a message at once when its host goes away as it is sent, and keeps the mark until it is gone', () => {
  const sent = row({ outboxed: going, unsent: none })
  pass(100)
  sent.rerender({ messages: { outboxed: going, unsent: none }, reachable: false })
  expect(sent.result.current?.count).toBe(1)
  pass(100)
  sent.rerender({ messages: { outboxed: going, unsent: none }, reachable: true })
  expect(sent.result.current?.count).toBe(1)
})

const task = (over: Partial<Task>): Task => ({ id: 'task', status: 'idle', executionState: 'idle', ...over }) as Task
const status = (first: Task, done = false) =>
  renderHook(({ task }) => useRowStatus(task, false, done)?.kind ?? null, { initialProps: { task: first } })
const room = (since?: number): Pick<Task, 'hold'> => ({ hold: { kind: 'room', host: 'mac', next: true, since } })

it.each([
  ['an idle thread', task({})],
  ['a working thread', task({ status: 'running' })],
  ['a new thread', task({ executionState: undefined })],
])('goes from %s to work without a waiting mark when its turn waits a moment for room', (_name, before) => {
  const seen = status(before)
  seen.rerender({ task: task({ ...room(START) }) })
  expect(seen.result.current).toBe('working')
  pass(500)
  expect(seen.result.current).toBe('working')
  seen.rerender({ task: task({ status: 'running' }) })
  expect(seen.result.current).toBe('working')
})

it('says a turn waits for room once it has, and at once when it already had', () => {
  const seen = status(task(room(START)))
  pass(WAIT_SHOW_DELAY_MS)
  expect(seen.result.current).toBe('waiting')
  expect(status(task(room(START - 60_000))).result.current).toBe('waiting')
})

it('never puts off what needs the person or failed, nor other waits', () => {
  expect(status(task({ status: 'needs-input' })).result.current).toBe('input')
  expect(status(task({ status: 'failed' })).result.current).toBe('failed')
  expect(status(task({ hold: { kind: 'screen', position: 1 } })).result.current).toBe('waiting')
  expect(status(task(room(START)), true).result.current).toBeNull()
})
