import { expect, it } from 'vitest'
import {
  createOutbox,
  OUTBOX_LIMIT,
  RESEND_AFTER_MS,
  RESENDS,
  UNANSWERED_SEND,
  waitingMessages,
  type OutboxItem,
} from '../src/composer/outbox'

function memory() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
  }
}

function setup(
  options: { online?: boolean; fail?: (item: OutboxItem) => boolean; store?: ReturnType<typeof memory> } = {},
) {
  const sent: string[] = []
  let online = options.online ?? false,
    id = 0
  const store = options.store ?? memory()
  const box = createOutbox({
    store,
    connected: () => online,
    uid: () => `m${++id}`,
    submit: async (item) => {
      if (options.fail?.(item)) throw new Error('host said no')
      sent.push(`${item.sessionId}:${item.text}`)
    },
  })
  return {
    box,
    sent,
    store,
    goOnline: async () => {
      online = true
      await box.flush()
    },
    goOffline: () => {
      online = false
    },
  }
}

it('holds messages while offline and sends them oldest first on reconnect', async () => {
  const { box, sent, goOnline } = setup()
  box.add('a', 'first')
  box.add('b', 'other thread')
  box.add('a', 'second')
  await box.flush()
  expect(sent).toEqual([])
  await goOnline()
  expect(sent).toEqual(['a:first', 'b:other thread', 'a:second'])
  expect(box.snapshot()).toEqual([])
})

it('keeps a failed message and everything after it in that thread, without blocking other threads', async () => {
  const { box, sent, goOnline } = setup({ fail: (item) => item.text === 'bad' })
  box.add('a', 'bad')
  box.add('a', 'after')
  box.add('b', 'fine')
  await goOnline()
  expect(sent).toEqual(['b:fine'])
  expect(box.list('a').map((item) => [item.text, item.state])).toEqual([
    ['bad', 'failed'],
    ['after', 'waiting'],
  ])
  expect(box.list('a')[0]!.error).toBe('host said no')
})

it('puts a message back to waiting when the connection drops during the send', async () => {
  let online = true
  const box = createOutbox({
    store: memory(),
    connected: () => online,
    submit: async () => {
      online = false
      throw new Error('disconnected')
    },
  })
  box.add('a', 'hello')
  await box.flush()
  expect(box.list('a')[0]!.state).toBe('waiting')
})

it('retries a failed message on request', async () => {
  let fail = true
  const { box, sent, goOnline } = setup({ fail: () => fail })
  box.add('a', 'hello')
  await goOnline()
  fail = false
  box.retry(box.list('a')[0]!.id)
  await box.flush()
  expect(sent).toEqual(['a:hello'])
})

it('refuses beyond the per-thread limit and returns removed messages', () => {
  const { box } = setup()
  for (let index = 0; index < OUTBOX_LIMIT; index++) expect(box.add('a', `m${index}`)).toBe(true)
  expect(box.add('a', 'one too many')).toBe(false)
  expect(box.add('b', 'another thread')).toBe(true)
  const taken = box.remove(box.list('a')[0]!.id)
  expect(taken?.text).toBe('m0')
  expect(box.list('a')).toHaveLength(OUTBOX_LIMIT - 1)
})

it('survives a restart, and a send cut off by closing needs a decision', () => {
  const store = memory()
  store.setItem(
    'ramu.outbox',
    JSON.stringify([
      { id: 'x', sessionId: 'a', text: 'was sending', attachments: [], context: [], createdAt: 1, state: 'sending' },
      { id: 'y', sessionId: 'a', text: 'still waiting', attachments: [], context: [], createdAt: 2, state: 'waiting' },
      { nonsense: true },
    ]),
  )
  const { box } = setup({ store })
  expect(box.list('a').map((item) => [item.text, item.state])).toEqual([
    ['was sending', 'failed'],
    ['still waiting', 'waiting'],
  ])
})

it('edits a waiting message in its place, keeping its id, time and context, and sends it in order', async () => {
  const file = (id: string) => ({ id, name: `${id}.txt`, mimeType: 'text/plain', size: 1, path: `/tmp/${id}.txt` })
  const context = [{ repoId: 'r', path: 'src/a.ts', source: 'tab' as const }]
  const { box, sent, store, goOnline } = setup()
  box.add('a', 'first', [file('f')], context)
  box.add('a', 'second')
  box.add('a', 'third')
  const [first] = box.list('a')
  box.hold(first!.id, true)
  expect(box.edit(first!.id, 'first, edited', [file('f'), file('g')])).toBe(true)
  const edited = box.list('a')[0]!
  expect(box.list('a').map((item) => item.text)).toEqual(['first, edited', 'second', 'third'])
  expect(edited).toMatchObject({ id: first!.id, createdAt: first!.createdAt, context, state: 'waiting' })
  expect(edited.held).toBeUndefined()
  expect(edited.attachments.map((entry) => entry.id)).toEqual(['f', 'g'])
  // The saved order is the one a restart reads back.
  const restarted = createOutbox({ store, submit: async () => {}, connected: () => false })
  expect(restarted.list('a').map((item) => item.text)).toEqual(['first, edited', 'second', 'third'])
  await goOnline()
  expect(sent).toEqual(['a:first, edited', 'a:second', 'a:third'])
})

it('holds a message while it is edited, and the messages behind it with it', async () => {
  const { box, sent, store, goOnline } = setup()
  box.add('a', 'first')
  box.add('a', 'second')
  box.add('b', 'other thread')
  box.hold(box.list('a')[0]!.id, true)
  await goOnline()
  expect(sent).toEqual(['b:other thread'])
  // An edit the window closed on is let go, so the message is not stuck after a restart.
  const restarted = createOutbox({ store, submit: async () => {}, connected: () => false })
  expect(restarted.list('a')[0]!.held).toBeUndefined()
  box.hold(box.list('a')[0]!.id, false)
  await box.flush()
  expect(sent).toEqual(['b:other thread', 'a:first', 'a:second'])
})

it('sends an edited failed message again in its place under a key of its own', async () => {
  let fail = true
  const keys: string[] = []
  const box = createOutbox({
    store: memory(),
    connected: () => true,
    uid: (() => {
      let id = 0
      return () => `k${++id}`
    })(),
    submit: async (item) => {
      keys.push(item.key ?? item.id)
      if (fail) throw new Error('host said no')
    },
  })
  box.add('a', 'typo')
  box.add('a', 'after')
  await box.flush()
  const [failed] = box.list('a')
  expect(failed!.state).toBe('failed')
  fail = false
  box.edit(failed!.id, 'fixed', [])
  await box.flush()
  expect(keys).toEqual(['k1', 'k3', 'k2'])
  expect(box.list('a')).toEqual([])
})

it('ignores corrupt storage', () => {
  const store = memory()
  store.setItem('ramu.outbox', '{not json')
  expect(setup({ store }).box.snapshot()).toEqual([])
})

it('keeps equal session IDs on separate hosts and reconnects only the host whose queue can send', async () => {
  const { vi } = await import('vitest')
  const { outbox } = await import('../src/composer/outbox')
  const entries = new Map<string, string>()
  const listeners = new Map<string, ((payload: any, host?: string) => void)[]>()
  const invokeOnce = vi.fn(async (..._call: unknown[]) => undefined)
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
    key: (index: number) => [...entries.keys()][index] ?? null,
    get length() {
      return entries.size
    },
  })
  vi.stubGlobal('window', {
    ramu: {
      hostId: 'local',
      invokeOnce,
      invoke: async () => ({
        current: 'local',
        computers: [
          { id: 'studio-queue', status: 'offline' },
          { id: 'laptop-queue', status: 'offline' },
        ],
      }),
      on: (channel: string, receive: (payload: any, host?: string) => void) => {
        listeners.set(channel, [...(listeners.get(channel) ?? []), receive])
        return () => {}
      },
    },
  })
  try {
    const studio = outbox('studio-queue'),
      laptop = outbox('laptop-queue')
    await Promise.resolve()
    studio.add('same', 'studio message')
    laptop.add('same', 'laptop message')
    for (const receive of listeners.get('background:connection') ?? []) receive({ connected: true }, 'studio-queue')
    await studio.flush()
    // The message's own id is its operation key, so a send repeated after a lost connection is taken once.
    const [key, ...sent] = invokeOnce.mock.calls[0]!
    expect(key).toMatch(/^[A-Za-z0-9_-]{8,128}$/)
    expect(sent).toEqual(['studio-queue', 'agent.submit', 'same', 'studio message', 'queue', [], [], key])
    expect(studio.list('same')).toEqual([])
    expect(laptop.list('same')).toHaveLength(1)
    expect([...entries.keys()]).toContain('host:laptop-queue:ramu.outbox')
  } finally {
    vi.unstubAllGlobals()
  }
})

it("counts a thread's waiting messages, across a restart, and says when one failed", async () => {
  const { box, store, goOnline } = setup({ fail: (item) => item.text === 'bad' })
  box.add('a', 'bad', [], [], 'task')
  box.add('a', 'after', [], [], 'task')
  box.add('b', 'elsewhere', [], [], 'other')
  expect(waitingMessages(box.snapshot(), 'task')).toEqual({ count: 2, attention: false, since: expect.any(Number) })
  expect(waitingMessages(setup({ store }).box.snapshot(), 'task')).toEqual({
    count: 2,
    attention: false,
    since: expect.any(Number),
  })
  await goOnline()
  expect(waitingMessages(box.snapshot(), 'task')).toEqual({ count: 2, attention: true, since: expect.any(Number) })
  expect(waitingMessages(box.snapshot(), 'other')).toBeNull()
})

it('asks for the person only when a message was refused or has no try left', async () => {
  let clock = 0,
    problem = 'Connection lost before the host answered'
  const box = createOutbox({
    store: memory(),
    connected: () => true,
    now: () => clock,
    uid: () => 'm1',
    submit: async () => {
      if (problem) throw new Error(problem)
    },
  })
  const row = () => waitingMessages(box.snapshot(), 'task')
  box.add('a', 'hello', [], [], 'task')
  await box.flush()
  // Dropped on the way: it goes again by itself, still counted from when it was sent.
  expect(box.snapshot()[0]!.state).toBe('failed')
  expect(row()).toEqual({ count: 1, attention: false, since: 0 })
  for (let round = 1; round <= RESENDS; round++) {
    expect(row()?.attention).toBe(false)
    clock += RESEND_AFTER_MS
    box.resendDue()
    await box.flush()
  }
  expect(row()).toEqual({ count: 1, attention: true, since: 0 })
  problem = 'This thread is archived.'
  box.edit('m1', 'again', [])
  await box.flush()
  expect(row()?.attention).toBe(true)
  problem = ''
  box.retry('m1')
  await box.flush()
  expect(row()).toBeNull()
})

it('a send the host never answers fails after the deadline instead of holding its thread', async () => {
  let clock = 0
  const box = createOutbox({
    store: memory(),
    connected: () => true,
    now: () => clock,
    uid: () => 'm1',
    deadlineMs: 5,
    submit: () => new Promise(() => {}),
  })
  box.add('a', 'hello')
  await box.flush()
  expect(box.snapshot()[0]).toMatchObject({ state: 'failed', error: UNANSWERED_SEND, failedAt: 0 })
  clock = RESEND_AFTER_MS - 1
  box.resendDue()
  expect(box.snapshot()[0]!.state).toBe('failed')
})

it('sends a failed message again by itself after a while, a few times, then leaves it to the person', async () => {
  let clock = 0,
    tries = 0
  const box = createOutbox({
    store: memory(),
    connected: () => true,
    now: () => clock,
    uid: () => 'm1',
    submit: async () => {
      tries++
      throw new Error('busy')
    },
  })
  box.add('a', 'hello')
  await box.flush()
  for (let round = 1; round <= RESENDS + 1; round++) {
    clock += RESEND_AFTER_MS
    box.resendDue()
    await box.flush()
  }
  expect(tries).toBe(1 + RESENDS)
  expect(box.snapshot()[0]).toMatchObject({ state: 'failed', resent: RESENDS })
})
