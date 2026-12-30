import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentEvent, AgentSessionInfo } from '@ramu/shared/types'
import { NeedsYouNotices } from '../src/background/notices'
import { MobilePush } from '../src/remote/mobilePush'

let dir: string
let pushed: { key?: string; sentAt?: number }[]
let changed: ReturnType<typeof vi.fn<() => void>>

const session = (id: string) => ({ id, taskId: `task-${id}`, parentId: null }) as AgentSessionInfo
const request = vi.fn(async (_url: unknown, init?: RequestInit) => {
  pushed.push((JSON.parse(String(init?.body)) as { data: { key?: string; sentAt?: number } }).data)
  return new Response(JSON.stringify({ data: { status: 'ok' } }))
})
const open = () => new MobilePush(join(dir, 'push.json'), () => [{ id: 'phone' }], request as typeof fetch, changed)
const registered = () => {
  const push = open()
  push.register('phone', 'ExponentPushToken[abcdefghijklmnop]', 'host')
  return push
}
const question = (requestId: string) =>
  ({ kind: 'question', requestId, responseMode: 'message', questions: [] }) as unknown as AgentEvent
const state = (value: string) => ({ kind: 'state', state: value }) as AgentEvent
const resolved = (requestId: string) =>
  ({ kind: 'request-resolved', requestId, outcome: 'answered' }) as unknown as AgentEvent
const sent = async (count: number) => {
  await vi.waitFor(() => expect(pushed).toHaveLength(count))
  return pushed.at(-1)! as { key: string; sentAt: number }
}
/** As the phone decides it. */
const over = (push: MobilePush, { key, sentAt }: { key: string; sentAt: number }) =>
  (push.settled()[key] ?? -1) >= sentAt

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-push-'))
  pushed = []
  changed = vi.fn<() => void>()
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('ends a question’s push only when that question is answered, whatever its thread does meanwhile', async () => {
  const push = registered()
  push.observe(session('s'), question('q1'))
  const first = await sent(1)
  push.observe(session('s'), question('q2'))
  const second = await sent(2)
  push.observe(session('s'), state('running'))
  push.settleNotices(['agent:s'])
  expect([over(push, first), over(push, second)]).toEqual([false, false])
  // Another thread's question with the same id is its own.
  push.observe(session('other'), resolved('q1'))
  expect(over(push, first)).toBe(false)

  push.observe(session('s'), resolved('q1'))
  expect([over(push, first), over(push, second)]).toEqual([true, false])
  expect(changed).toHaveBeenCalledTimes(1)
})

it('ends a thread’s push once its notice is read or the thread goes on, and a later one is open again', async () => {
  const push = registered()
  await push.deliver(session('s'), 'done')
  const first = await sent(1)
  expect(over(push, first)).toBe(false)
  push.settleNotices(['agent:s'])
  expect(over(push, first)).toBe(true)
  // Sent in the same millisecond, it still comes after what was dealt with.
  await push.deliver(session('s'), 'failed')
  const second = await sent(2)
  expect([over(push, first), over(push, second)]).toEqual([true, false])
  push.observe(session('s'), state('running'))
  expect(over(push, second)).toBe(true)
  // Nothing left to end tells the phones nothing.
  changed.mockClear()
  push.observe(session('s'), state('running'))
  expect(changed).not.toHaveBeenCalled()
})

it('remembers through a restart, so a phone that was closed can still tell', async () => {
  const before = registered()
  await before.deliver(session('read'), 'done')
  const read = await sent(1)
  await before.deliver(session('open'), 'input')
  const still = await sent(2)
  before.settleNotices(['agent:read'])
  const after = open()
  expect([over(after, read), over(after, still)]).toEqual([true, false])
  // Restarted, the host has no notice for it, yet reading the thread still ends its push.
  new NeedsYouNotices(
    () => {},
    () => '',
    (ids) => after.settleNotices(ids),
  ).dismiss('agent:open')
  expect(over(after, still)).toBe(true)
})

it('ends everything about a deleted thread, and nothing when old notices only make room', async () => {
  const push = registered()
  push.observe(session('s'), question('q1'))
  const asked = await sent(1)
  await push.deliver(session('s'), 'done')
  const done = await sent(2)
  const read = vi.fn()
  const notices = new NeedsYouNotices(
    () => {},
    () => '',
    read,
    (taskId) => push.forgetTask(taskId),
  )
  for (let index = 0; index < 60; index++)
    notices.raise({ id: `usage:${index}`, taskId: '', sessionId: '', kind: 'usage', title: '', body: '', at: index })
  expect(read).not.toHaveBeenCalled()
  notices.forgetTask('task-s')
  expect([over(push, asked), over(push, done)]).toEqual([true, true])
})

it('sends several notices as one push that ends once every notice in it is dealt with', async () => {
  const push = registered()
  const thread = (id: string, kind: 'done' | 'input') => ({
    id: `agent:${id}:${kind}:1`,
    kind,
    key: `agent:${id}`,
    taskId: `task-${id}`,
    body: 'Agent work finished.',
    data: { taskId: `task-${id}`, sessionId: id, kind },
    present: false,
  })
  await push.push([thread('a', 'done'), thread('b', 'done'), thread('c', 'input')])
  expect(JSON.parse(String(request.mock.lastCall?.[1]?.body)).body).toBe('1 thread needs you, 2 threads finished')
  const merged = (await sent(1)) as unknown as { keys: string[]; sentAt: number; target: string }
  expect(merged).toMatchObject({ keys: ['agent:a', 'agent:b', 'agent:c'], target: 'needs-you' })
  const ended = () => merged.keys.every((key) => over(push, { key, sentAt: merged.sentAt }))
  push.settleNotices(['agent:a', 'agent:b'])
  expect(ended()).toBe(false)
  push.settleNotices(['agent:c'])
  expect(ended()).toBe(true)
})

it('opens the list that holds what a push is about', async () => {
  const push = registered()
  const thread = (id: string, kind: 'done' | 'input') => ({
    id: `agent:${id}:${kind}:1`,
    kind,
    key: `agent:${id}`,
    taskId: `task-${id}`,
    body: 'Agent work finished.',
    data: { taskId: `task-${id}`, sessionId: id, kind },
    present: false,
  })
  // Finished threads are not in Needs you, so several of them open Work.
  await push.push([thread('a', 'done'), thread('b', 'done')])
  expect(await sent(1)).toMatchObject({ target: 'work' })
  await push.deliverAlert({ id: 'review:u:1', kind: 'review', body: 'A review is waiting on you.' })
  expect(await sent(2)).toMatchObject({ target: 'pull-requests' })
  await push.deliverDevice('pairing:1', 'A device is asking to pair.')
  expect(await sent(3)).toMatchObject({ target: 'devices' })
})

it('counts a run that could not start, and the end of a run, as a routine’s', async () => {
  const push = registered()
  const routed: { id: string; kind: string; event?: string }[] = []
  push.route = ({ id, kind, event }) => void routed.push({ id, kind, ...(event ? { event } : {}) })
  await push.deliverRoutineFailure('run')
  await push.deliverDevice('pairing:1', 'A device is asking to pair.')
  await push.deliverRunEnd(session('s'), 'r1', 'done')
  await push.deliverRunEnd(session('s'), 'r2', 'failed')
  expect(routed).toEqual([
    { id: 'routine-run:run', kind: 'failed', event: 'routines' },
    { id: 'pairing:1', kind: 'input', event: 'device' },
    { id: 'routine-run:r1:ended', kind: 'done', event: 'routines' },
    // A failure stays under Failed work.
    { id: 'routine-run:r2:ended', kind: 'failed' },
  ])
  // A thread that reports to a chat leaves telling the person to that chat.
  push.reported = () => true
  await push.deliverRunEnd(session('s'), 'r3', 'done')
  expect(routed).toHaveLength(4)
})

it('leaves a turn inside a run to the run’s end, and what is asked there later to Finished work', () => {
  const push = registered()
  const routed: string[] = []
  push.route = ({ id }) => void routed.push(id.replace(/\d+$/, 'at'))
  push.observe(session('s'), state('running'))
  push.observe(session('s'), state('idle'), null, 0, true)
  expect(routed).toEqual([])
  push.observe(session('s'), { kind: 'user', text: 'And tomorrow?' } as AgentEvent)
  push.observe(session('s'), state('running'))
  push.observe(session('s'), state('idle'))
  expect(routed).toHaveLength(1)
  expect(routed[0]).toContain('agent:s:done')
})

describe('what a push about one thread says', () => {
  const says = async (kind: 'done' | 'input' | 'failed', title: string | null) => {
    const push = registered()
    push.titleOf = () => title
    await push.deliver(session('s'), kind)
    const { title: named, body } = JSON.parse(String(request.mock.lastCall?.[1]?.body)) as Record<string, string>
    return [named, body]
  }

  it('names the thread or project, with the words of the app’s banner', async () => {
    expect(await says('done', 'Fix the login page')).toEqual(['Fix the login page', 'Finished'])
    expect(await says('input', 'Fix the login page')).toEqual(['Fix the login page', 'Needs your input'])
    expect(await says('failed', 'Website relaunch')).toEqual(['Website relaunch', 'Stopped with an error'])
  })

  it('says Ramu for one without a name yet, or gone', async () => {
    for (const title of ['', 'New thread', 'Untitled', null]) expect((await says('done', title))[0]).toBe('Ramu')
  })

  it('cuts a very long name between whole characters', async () => {
    const [title] = await says('done', '👨‍👩‍👧‍👦'.repeat(40))
    expect(title!.length).toBeLessThanOrEqual(120)
    expect(title).toBe(`${'👨‍👩‍👧‍👦'.repeat(10)}…`)
    expect((await says('done', `${'a'.repeat(118)} bcd`))[0]).toBe(`${'a'.repeat(118)}…`)
  })

  it('sends no secret that is in the name', async () => {
    const [title] = await says('done', `Use ghp_${'a1B2c3D4e5'.repeat(4)} for the release`)
    expect(title).toContain('[redacted]')
    expect(title).not.toContain('ghp_')
  })

  it('keeps the words of a push that is not about a thread, and the counts of several', async () => {
    const push = registered()
    push.titleOf = () => 'Fix the login page'
    const body = () => JSON.parse(String(request.mock.lastCall?.[1]?.body)) as Record<string, string>
    await push.deliverReminder({ id: 'r', title: 'Water the plants', body: 'Now' })
    expect(body()).toMatchObject({ title: 'Water the plants', body: 'Now' })
    await push.deliverAlert({ id: 'review:u:2', kind: 'review', body: 'A review is waiting on you.' })
    expect(body()).toMatchObject({ title: 'Ramu', body: 'A review is waiting on you.' })
    const done = (id: string) => ({
      id,
      kind: 'done' as const,
      key: id,
      taskId: id,
      body: 'Agent work finished.',
      data: {},
      present: false,
    })
    await push.push([done('a'), done('b')])
    expect(body()).toMatchObject({ title: 'Ramu', body: '2 threads finished' })
  })
})

it('names each notice as the desktop does from the same event, so its banner can be asked about', async () => {
  const push = registered()
  const routed: string[] = []
  push.route = ({ id }) => void routed.push(id)
  const at = (event: AgentEvent, time: number) => ({ ...event, at: time }) as AgentEvent
  push.observe(session('s'), at(state('running'), 1))
  push.observe(session('s'), at(state('needs-input'), 2))
  push.observe(session('s'), at(state('running'), 3))
  push.observe(session('s'), at(state('failed'), 4))
  push.observe(session('s'), at(question('q'), 5))
  await push.deliverArtifact('artifact:a:6', 'a', 'Budget', 'Over')
  expect(routed).toEqual(['agent:s:input:2', 'agent:s:failed:4', 'question:s:q', 'artifact:a:6'])
})

describe('phones of the owner and of a viewer', () => {
  const token = (name: string) => `ExponentPushToken[${name.repeat(10)}]`
  const done = { id: 'a', kind: 'failed' as const, body: '', data: {}, present: false }
  const to = () => request.mock.calls.map(([, init]) => (JSON.parse(String(init?.body)) as { to: string }).to)
  const both = () => {
    const push = new MobilePush(
      join(dir, 'push.json'),
      () => [
        { id: 'mine', role: 'owner' },
        { id: 'theirs', role: 'viewer' },
      ],
      request as typeof fetch,
    )
    push.register('mine', token('m'), 'host')
    expect(push.hasViewers()).toBe(false)
    push.register('theirs', token('t'), 'host')
    expect(push.hasViewers()).toBe(true)
    request.mockClear()
    return push
  }

  it('hear apart when the owner’s waits', async () => {
    const push = both()
    await push.push([done], 'viewers')
    expect(to()).toEqual([token('t')])
    await push.push([done], 'own')
    expect(to()).toEqual([token('t'), token('m')])
    await push.push([done])
    expect(to()).toHaveLength(4)
  })

  it('do not depend on each other, and a push that reached none is said to have failed', async () => {
    const push = both()
    request.mockRejectedValueOnce(new Error('offline'))
    await push.push([done])
    expect(to()).toEqual([token('m'), token('t')])
    request.mockRejectedValueOnce(new Error('offline'))
    request.mockResolvedValueOnce(new Response('', { status: 503 }))
    await expect(push.push([done])).rejects.toThrow('offline')
    // Refused for what it is: trying again would change nothing.
    request.mockResolvedValueOnce(new Response('', { status: 400 }))
    await push.push([done], 'own')
  })
})
