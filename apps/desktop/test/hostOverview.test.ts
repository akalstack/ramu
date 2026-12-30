import { expect, it, vi } from 'vitest'
import { HostLastLists, HostOverviewQueue } from '../src/main/hostOverview'
import { HostNavigation } from '../src/main/hostNavigation'

it('reads an older host list by list, and keeps those that answer when one fails', async () => {
  const invoke = vi.fn(async (method: string) => {
    if (method === 'tasks.overview') throw new Error("Unknown method 'tasks.overview'")
    if (method === 'agent.all') throw new Error('Agents are unavailable')
    if (method === 'tasks.list') return [{ id: 'remote-task' }]
    return []
  })
  const data = await new HostLastLists().read('old', invoke)
  expect(data.tasks).toEqual([{ id: 'remote-task' }])
  expect(data.errors).toEqual(['agents: Agents are unavailable'])
})

it('asks with what it last read, and shows that again when nothing changed', async () => {
  const lists = { projects: [], tasks: [{ id: 'one' }], agents: [] }
  const invoke = vi.fn(async (method: string, known?: unknown) => {
    if (method === 'resources.host') throw new Error('Owner only')
    return known === 'k1' ? { key: 'k1' } : { key: 'k1', lists }
  })
  const reads = new HostLastLists()
  const first = await reads.read('a', invoke)
  const again = await reads.read('a', invoke)
  expect(invoke.mock.calls.filter(([method]) => method === 'tasks.overview')).toEqual([
    ['tasks.overview'],
    ['tasks.overview', 'k1'],
  ])
  expect(again).toEqual(first)
  expect(again.tasks).toBe(first.tasks)
  // Another host, or this one after it was forgotten, is read in full.
  await reads.read('b', invoke)
  reads.forget('a')
  await reads.read('a', invoke)
  expect(invoke.mock.calls.filter((call) => call.length === 1 && call[0] === 'tasks.overview')).toHaveLength(3)
})

it('bounds reads across hosts, joins duplicate requests, and continues after a failure', async () => {
  let active = 0,
    peak = 0
  const releases: (() => void)[] = []
  const queue = new HostOverviewQueue(async (id) => {
    active++
    peak = Math.max(peak, active)
    await new Promise<void>((resolve) => releases.push(resolve))
    active--
    if (id === 'bad') throw new Error('Disconnected')
    return { tasks: [], projects: [], agents: [], errors: [] }
  }, 2)
  const a = queue.read('a')
  expect(queue.read('a')).toBe(a)
  const requests = [a, queue.read('bad'), queue.read('c'), queue.read('d')]
  const settled = Promise.allSettled(requests)
  expect(active).toBe(2)
  while (releases.length) {
    releases.shift()!()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  expect((await settled).map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled'])
  expect(peak).toBe(2)
})

it('keeps only the latest shell selection and waits through a renderer reload', () => {
  const send = vi.fn()
  const navigation = new HostNavigation(send)
  navigation.request('a', { kind: 'task', taskId: 'same' })
  navigation.request('b', { kind: 'project', projectId: 'latest' })
  expect(send).not.toHaveBeenCalled()
  navigation.ready()
  expect(send).toHaveBeenLastCalledWith('b', { kind: 'project', projectId: 'latest' })
  navigation.suspend()
  navigation.request('a', { kind: 'new' })
  expect(send).toHaveBeenCalledTimes(1)
  navigation.ready()
  expect(send).toHaveBeenLastCalledWith('a', { kind: 'new' })
  navigation.suspend()
  navigation.request('a', { kind: 'needs-you' })
  navigation.forget('a')
  navigation.ready()
  expect(send).toHaveBeenCalledTimes(2)
})
