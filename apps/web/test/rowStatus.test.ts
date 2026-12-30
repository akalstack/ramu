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

type Sends = Parameters<typeof useRowWaiting>[1]
const going = { count: 1, attention: false, since: START }
const row = (sends: Sends, host: string | null = 'connected') =>
  renderHook(({ sends, host }) => useRowWaiting('task', sends, host), { initialProps: { sends, host } })

it('never marks a quick send, and marks a slow one once it has taken a while', () => {
  const quick = row([null, going])
  expect(quick.result.current).toBeNull()
  pass(WAIT_SHOW_DELAY_MS - 1)
  expect(quick.result.current).toBeNull()
  quick.rerender({ sends: [null, null], host: 'connected' })
  pass(10_000)
  expect(quick.result.current).toBeNull()

  const slow = row([{ ...going, since: Date.now() }, null])
  pass(WAIT_SHOW_DELAY_MS - 1)
  expect(slow.result.current).toBeNull()
  pass(1)
  expect(slow.result.current).toEqual({ count: 1, attention: false })
  slow.rerender({ sends: [null, null], host: 'connected' })
  expect(slow.result.current).toBeNull()
})

it('marks at once what needs the person or has no host to go to', () => {
  expect(row([null, { ...going, attention: true }]).result.current).toEqual({ count: 1, attention: true })
  expect(row([{ ...going, attention: true }, going]).result.current).toEqual({ count: 2, attention: true })
  for (const host of ['offline', 'paused', 'hostOutdated'])
    expect(row([going, null], host).result.current).toEqual({ count: 1, attention: false })
})

it('stays quiet while the host reconnects until that has lasted, then keeps one mark until the message is gone', () => {
  const sent = row([null, going])
  pass(100)
  sent.rerender({ sends: [going, null], host: 'connecting' })
  expect(sent.result.current).toBeNull()
  pass(WAIT_SHOW_DELAY_MS - 100)
  const seen = [sent.result.current?.count]
  // Back, lost again and sent again: the wait still counts from when it was sent.
  for (const host of ['connected', 'connecting', 'connected']) {
    sent.rerender({ sends: [{ ...going }, null], host })
    pass(500)
    seen.push(sent.result.current?.count)
  }
  expect(seen).toEqual([1, 1, 1, 1])
  sent.rerender({ sends: [null, null], host: 'connected' })
  expect(sent.result.current).toBeNull()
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
