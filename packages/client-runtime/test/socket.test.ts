import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PROTOCOL_VERSION, decodeSocketFrame, encodeSocketFrame, type SocketServerFrame } from '@ramu/contracts'
import { isTransportFailure } from '../src'
import { RuntimeSocket, type SocketFactory, type SocketHandlers, type SocketState } from '../src/socket'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

/** A scripted platform socket: the test plays the host. */
function fake() {
  const opened: {
    url: string
    headers: Record<string, string>
    handlers: SocketHandlers
    sent: string[]
    closed: boolean
  }[] = []
  const factory: SocketFactory = (url, headers, handlers) => {
    const entry = { url, headers, handlers, sent: [] as string[], closed: false }
    opened.push(entry)
    return {
      send: (text) => entry.sent.push(text),
      close: () => {
        entry.closed = true
        handlers.onclose({})
      },
    }
  }
  const host = (index: number, frame: SocketServerFrame) => opened[index]!.handlers.onmessage(encodeSocketFrame(frame))
  const calls = (index: number) =>
    opened[index]!.sent.map((text) => decodeSocketFrame(text, 'client')).filter((frame) => frame?.t === 'invoke') as {
      id: number
      method: string
      args: unknown[]
      operationKey?: string
    }[]
  return { opened, factory, host, calls }
}

function make(extra: Partial<ConstructorParameters<typeof RuntimeSocket>[0]> = {}) {
  const { opened, factory, host, calls } = fake()
  const events: [string, unknown][] = []
  const states: SocketState[] = []
  let restarts = 0
  const socket = new RuntimeSocket({
    url: 'https://studio.example:7788',
    token: 'secret-token',
    factory,
    onEvent: (channel, payload) => events.push([channel, payload]),
    onState: (state) => states.push(state),
    onRestart: () => restarts++,
    random: () => 0,
    ...extra,
  })
  return { socket, opened, host, calls, events, states, restarts: () => restarts }
}

it('connects over wss with the token in a header, never in the URL, and is ready only after the host says so', () => {
  const { socket, opened, host, states } = make()
  socket.start()
  expect(opened[0]!.url).toBe('wss://studio.example:7788/socket?parts=1')
  expect(opened[0]!.url).not.toContain('secret')
  expect(opened[0]!.headers.Authorization).toBe('Bearer secret-token')
  opened[0]!.handlers.onopen()
  expect(socket.state).toBe('connecting')
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  expect(states).toEqual(['connecting', 'ready'])
  socket.close()
})

it('matches answers to calls by id, carries the operation key and delivers events', async () => {
  const { socket, host, calls, events } = make()
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  const first = socket.invoke('agent.send', ['a', undefined], { operationKey: 'operation-key-1' })
  // A method the result table does not list is not checked.
  const second = socket.invoke('test.echo', [])
  const [one, two] = calls(0)
  expect(one).toMatchObject({ method: 'agent.send', args: ['a', undefined], operationKey: 'operation-key-1' })
  host(0, { t: 'event', channel: 'background:changed', payload: { n: 1 } })
  host(0, { t: 'result', id: two!.id, value: ['x'] })
  host(0, { t: 'error', id: one!.id, error: 'Not allowed', status: 403 })
  await expect(second).resolves.toEqual(['x'])
  await expect(first).rejects.toMatchObject({ message: 'Not allowed', status: 403 })
  expect(isTransportFailure(await first.catch((error) => error))).toBe(false)
  expect(events).toEqual([['background:changed', { n: 1 }]])
  socket.close()
})

it('keeps the connection for state changes that carry no payload', async () => {
  const onDrop = vi.fn()
  const { socket, opened, host, calls, events, states } = make({ onDrop })
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  const pending = socket.invoke('test.echo', [])
  const channels = [
    'account:changed',
    'autonomy:changed',
    'channels:changed',
    'connectors:changed',
    'identities:changed',
    'toolSync:changed',
    'workspace:changed',
  ]
  for (const channel of channels) host(0, { t: 'event', channel, payload: null })
  host(0, { t: 'result', id: calls(0)[0]!.id, value: 'done' })
  await expect(pending).resolves.toBe('done')
  expect(events).toEqual(channels.map((channel) => [channel, null]))
  expect(states).toEqual(['connecting', 'ready'])
  expect(opened).toHaveLength(1)
  expect(onDrop).not.toHaveBeenCalled()
  socket.close()
})

it('reads a reply again, saying why, when a piece of its stream is missing', async () => {
  const onDrop = vi.fn()
  const { socket, opened, host } = make({ onDrop })
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  const append = { from: 3, text: 'def', tail: 'abc' }
  const payload = { sessionId: 's', seq: 1, event: { kind: 'text', text: '' }, append }
  host(0, { t: 'event', channel: 'agent:event', payload })
  expect(opened[0]!.closed).toBe(true)
  expect(onDrop).toHaveBeenCalledWith('a piece of a streaming reply was missing')
  await vi.advanceTimersByTimeAsync(1000)
  expect(opened).toHaveLength(2)
  socket.close()
})

it('settles pending calls as an unknown outcome when the connection drops, then reconnects with a growing delay', async () => {
  const { socket, opened, host, states } = make()
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  const pending = socket.invoke('agent.send', ['a'])
  opened[0]!.handlers.onclose({})
  const error = await pending.catch((reason) => reason)
  expect(isTransportFailure(error)).toBe(true)
  expect(states.at(-1)).toBe('closed')
  // The first retry waits at least half of the base delay; the next one doubles.
  await vi.advanceTimersByTimeAsync(499)
  expect(opened).toHaveLength(1)
  await vi.advanceTimersByTimeAsync(2)
  expect(opened).toHaveLength(2)
  opened[1]!.handlers.onclose({})
  await vi.advanceTimersByTimeAsync(999)
  expect(opened).toHaveLength(2)
  await vi.advanceTimersByTimeAsync(2)
  expect(opened).toHaveLength(3)
  socket.close()
})

it('tells the app when the host restarted, and stops for refused credentials or a host without sockets', () => {
  const restarted = make()
  restarted.socket.start()
  restarted.host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  restarted.opened[0]!.handlers.onclose({})
  vi.advanceTimersByTime(1000)
  restarted.host(1, { t: 'ready', epoch: 'e2', protocol: PROTOCOL_VERSION })
  expect(restarted.restarts()).toBe(1)
  restarted.socket.close()

  const refused = make()
  refused.socket.start()
  refused.opened[0]!.handlers.onclose({ status: 401 })
  vi.advanceTimersByTime(60_000)
  expect(refused.socket.state).toBe('rejected')
  expect(refused.opened).toHaveLength(1)

  const old = make()
  old.socket.start()
  old.opened[0]!.handlers.onclose({ status: 404 })
  vi.advanceTimersByTime(60_000)
  expect(old.socket.state).toBe('unsupported')
  expect(old.opened).toHaveLength(1)
})

it('keeps an older host connected for its update alone, and leaves its events out', async () => {
  for (const protocol of [undefined, PROTOCOL_VERSION - 1]) {
    const { socket, host, calls, events, opened } = make()
    socket.start()
    socket.subscribe(['agent:event']).catch(() => {})
    host(0, { t: 'ready', epoch: 'e1', ...(protocol === undefined ? {} : { protocol }) })
    expect(socket.state).toBe('hostOutdated')
    await socket.whenReady(1000)
    await expect(socket.invoke('agent.list', ['t'])).rejects.toMatchObject({
      message: 'This host runs an older Ramu. Update this host to connect.',
      status: 426,
    })
    const update = socket.invoke('updates.apply', [])
    expect(calls(0).map((call) => call.method)).toEqual(['updates.apply'])
    host(0, {
      t: 'result',
      id: calls(0)[0]!.id,
      value: { outcome: 'restarting', version: '1.1.0', message: 'Restarting' },
    })
    await expect(update).resolves.toMatchObject({ outcome: 'restarting' })
    // Its own subscription and events would be in shapes this client does not read.
    expect(opened[0]!.sent.some((text) => decodeSocketFrame(text, 'client')?.t === 'subscribe')).toBe(false)
    host(0, { t: 'event', channel: 'agent:event', payload: {} })
    expect(events).toEqual([])
    // Updated, it restarts on the current protocol and the connection is whole again.
    opened[0]!.handlers.onclose({})
    vi.advanceTimersByTime(1000)
    host(1, { t: 'ready', epoch: 'e2', protocol: PROTOCOL_VERSION })
    expect(socket.state).toBe('ready')
    const listed = socket.invoke('agent.list', ['t']).catch(() => 'closed')
    expect(calls(1).map((call) => call.method)).toEqual(['agent.list'])
    socket.close()
    await expect(listed).resolves.toBe('closed')
  }
})

it('says this app has to update when the host refuses its protocol or runs a newer one, and stops retrying', async () => {
  const refused = make()
  refused.socket.start()
  refused.opened[0]!.handlers.onclose({ status: 426 })
  vi.advanceTimersByTime(60_000)
  expect(refused.socket.state).toBe('appOutdated')
  expect(refused.opened).toHaveLength(1)
  await expect(refused.socket.whenReady(1000)).rejects.toMatchObject({ message: 'Update Ramu to connect', status: 426 })

  const newer = make()
  newer.socket.start()
  newer.host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION + 1 })
  vi.advanceTimersByTime(60_000)
  expect(newer.opened[0]!.closed).toBe(true)
  expect(newer.opened).toHaveLength(1)
  expect(newer.states).not.toContain('ready')
  await expect(newer.socket.whenReady(1000)).rejects.toMatchObject({ message: 'Update Ramu to connect', status: 426 })
})

it('refuses calls at once when not connected, times out a silent host and honors an abort', async () => {
  const { socket, host } = make()
  await expect(socket.invoke('agent.list')).rejects.toMatchObject({ code: 'ECONNRESET' })
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  const silent = socket.invoke('agent.list', [], { timeoutMs: 1000 })
  const caught = silent.catch((error) => error)
  await vi.advanceTimersByTimeAsync(1001)
  expect(isTransportFailure(await caught)).toBe(true)
  const controller = new AbortController()
  const aborted = socket.invoke('agent.list', [], { signal: controller.signal })
  controller.abort()
  await expect(aborted).rejects.toMatchObject({ name: 'AbortError' })
  socket.close()
})

it('drops a connection whose host stops answering heartbeats', async () => {
  const { socket, opened, host } = make({ heartbeatMs: 1000 })
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  await vi.advanceTimersByTimeAsync(1000)
  expect(opened[0]!.sent.map((text) => decodeSocketFrame(text, 'client'))).toContainEqual({ t: 'ping' })
  await vi.advanceTimersByTimeAsync(3000)
  expect(opened[0]!.closed).toBe(true)
  socket.close()
})

it('does not ping while the host is being heard from, only once it falls quiet', async () => {
  const { socket, opened, host } = make({ heartbeatMs: 1000 })
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  const pings = () => opened[0]!.sent.filter((text) => decodeSocketFrame(text, 'client')?.t === 'ping').length
  for (let beat = 0; beat < 3; beat++) {
    await vi.advanceTimersByTimeAsync(500)
    host(0, { t: 'pong' })
    await vi.advanceTimersByTimeAsync(500)
  }
  expect(pings()).toBe(0)
  await vi.advanceTimersByTimeAsync(1500)
  expect(pings()).toBe(1)
  socket.close()
})

it('judges the host on the next beat after a pause of its own, when the answers that waited have been read', async () => {
  const { socket, opened, host } = make({ heartbeatMs: 1000 })
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  // This process was busy for several beats: nothing it was sent has been read yet.
  vi.setSystemTime(Date.now() + 5000)
  await vi.advanceTimersByTimeAsync(1000)
  expect(opened[0]!.closed).toBe(false)
  host(0, { t: 'pong' })
  await vi.advanceTimersByTimeAsync(1000)
  expect(opened[0]!.closed).toBe(false)
  socket.close()
})

it('asks to catch up rather than be dropped when it can, and hears when it must', () => {
  let caughtUp = 0
  const { socket, opened, host, states } = make({ onCatchUp: () => caughtUp++ })
  socket.start()
  expect(new URL(opened[0]!.url).searchParams.get('catchup')).toBe('1')
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  host(0, { t: 'resync' })
  expect(caughtUp).toBe(1)
  // The connection stays as it was: catching up is not a reconnect.
  expect(states).toEqual(['connecting', 'ready'])
  socket.close()
  const plain = make()
  plain.socket.start()
  expect(new URL(plain.opened[0]!.url).searchParams.has('catchup')).toBe(false)
  plain.socket.close()
})

it('sends its subscription once ready and restores it on every reconnect', () => {
  const { socket, opened, host } = make()
  const subscriptions = (index: number) =>
    opened[index]!.sent.map((text) => decodeSocketFrame(text, 'client')).filter((frame) => frame?.t === 'subscribe')
  socket.start()
  socket.subscribe(['agent:event'], { 'agent:event': ['s1'] }).catch(() => {})
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  expect(subscriptions(0)).toMatchObject([{ channels: ['agent:event'], keys: { 'agent:event': ['s1'] } }])
  socket.subscribe(['term:data']).catch(() => {})
  expect(subscriptions(0)).toHaveLength(2)
  socket.subscribe(['agent:event'], { 'agent:event': ['s1'] }, { 'agent:event': ['text'] }).catch(() => {})
  expect(subscriptions(0).at(-1)).toMatchObject({ skip: { 'agent:event': ['text'] } })
  socket.subscribe(['term:data']).catch(() => {})
  opened[0]!.handlers.onclose({})
  vi.advanceTimersByTime(2000)
  host(1, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  expect(subscriptions(1)).toMatchObject([{ channels: ['term:data'] }])
  expect(subscriptions(1)[0]).not.toHaveProperty('later')
  socket.subscribe(['agent:event'], undefined, undefined, false, true).catch(() => {})
  opened[1]!.handlers.onclose({})
  vi.advanceTimersByTime(2000)
  host(2, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  expect(subscriptions(2)).toMatchObject([{ channels: ['agent:event'], later: true }])
  expect(subscriptions(2)[0]).not.toHaveProperty('everything')
})

it('with flow control asks for it, acknowledges each terminal chunk after delivering it, and ignores other events', () => {
  const { socket, opened, host, events } = make({ flowControl: true })
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  socket.subscribe(['term:data', 'term:behind'], { 'term:data': ['a'] }).catch(() => {})
  const sent = () => opened[0]!.sent.map((text) => decodeSocketFrame(text, 'client'))
  expect(sent().find((frame) => frame?.t === 'subscribe')).toMatchObject({ flow: true })

  host(0, { t: 'event', channel: 'term:data', payload: { id: 'a', data: 'hello', cursor: 5 } })
  host(0, { t: 'event', channel: 'term:behind', payload: { id: 'a' } })
  host(0, { t: 'event', channel: 'term:data', payload: { id: 'a', data: '' } })
  expect(events.map(([channel]) => channel)).toEqual(['term:data', 'term:behind', 'term:data'])
  expect(sent().filter((frame) => frame?.t === 'ack')).toEqual([{ t: 'ack', id: 'a', bytes: 5 }])
  socket.close()
})

it('does not acknowledge or ask for flow control unless enabled', () => {
  const { socket, opened, host } = make()
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  socket.subscribe(['term:data']).catch(() => {})
  host(0, { t: 'event', channel: 'term:data', payload: { id: 'a', data: 'hello' } })
  const frames = opened[0]!.sent.map((text) => decodeSocketFrame(text, 'client'))
  expect(frames.some((frame) => frame?.t === 'ack')).toBe(false)
  expect(frames.find((frame) => frame?.t === 'subscribe')).not.toHaveProperty('flow')
  socket.close()
})

it('refuses an answer whose shape the method does not declare, naming the field', async () => {
  const { socket, host, calls } = make()
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  const listed = socket.invoke('agent.list', ['t'])
  host(0, { t: 'result', id: calls(0)[0]!.id, value: ['not a session'] })
  await expect(listed).rejects.toThrow(
    'The host answered agent.list in a shape this app does not know (result[0]: expected an object',
  )
  socket.close()
})

it('holds calls past the host limit and sends the oldest as soon as the host answers one', async () => {
  const { socket, host, calls } = make({ maxInFlight: 2 })
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  const answers = ['a', 'b', 'c', 'd'].map((name) => socket.invoke(`test.${name}`, []))
  expect(calls(0).map((call) => call.method)).toEqual(['test.a', 'test.b'])
  host(0, { t: 'result', id: calls(0)[1]!.id, value: 'b' })
  expect(calls(0).map((call) => call.method)).toEqual(['test.a', 'test.b', 'test.c'])
  host(0, { t: 'result', id: calls(0)[0]!.id, value: 'a' })
  host(0, { t: 'result', id: calls(0)[2]!.id, value: 'c' })
  host(0, { t: 'result', id: calls(0)[3]!.id, value: 'd' })
  await expect(Promise.all(answers)).resolves.toEqual(['a', 'b', 'c', 'd'])
  socket.close()
})

it('keeps the slot of a call the caller stopped waiting for until the host answers it', async () => {
  const { socket, host, calls } = make({ maxInFlight: 1 })
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  const controller = new AbortController()
  const abandoned = socket.invoke('test.slow', [], { signal: controller.signal })
  const timedOut = socket.invoke('test.late', [], { timeoutMs: 1000 }).catch((error: unknown) => error)
  controller.abort()
  await expect(abandoned).rejects.toMatchObject({ name: 'AbortError' })
  // The host is still running the abandoned call, so the next one waits; waiting out its own deadline, it was never sent.
  expect(calls(0)).toHaveLength(1)
  await vi.advanceTimersByTimeAsync(1000)
  expect(await timedOut).toMatchObject({ notSent: true })
  const next = socket.invoke('test.next', [])
  expect(calls(0)).toHaveLength(1)
  host(0, { t: 'result', id: calls(0)[0]!.id, value: 'done' })
  expect(calls(0).map((call) => call.method)).toEqual(['test.slow', 'test.next'])
  host(0, { t: 'result', id: calls(0)[1]!.id, value: 'next' })
  await expect(next).resolves.toBe('next')
  socket.close()
})

it('sends a call again quietly when the host refused it for having too many running', async () => {
  const { socket, host, calls } = make()
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  const answer = socket.invoke('test.read', [1])
  host(0, { t: 'error', id: calls(0)[0]!.id, error: 'Too many calls are running on this connection.', status: 429 })
  await vi.advanceTimersByTimeAsync(249)
  expect(calls(0)).toHaveLength(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(calls(0)).toHaveLength(2)
  expect(calls(0)[1]).toMatchObject({ method: 'test.read', args: [1] })
  host(0, { t: 'result', id: calls(0)[1]!.id, value: 'ok' })
  await expect(answer).resolves.toBe('ok')
  socket.close()
})

it('fails calls still held when the connection drops as never sent, so they may be tried again', async () => {
  const { socket, opened, host } = make({ maxInFlight: 1 })
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  const sent = socket.invoke('test.first', [])
  const held = socket.invoke('test.second', [])
  opened[0]!.handlers.onclose({})
  await expect(sent).rejects.not.toMatchObject({ notSent: true })
  await expect(held).rejects.toMatchObject({ notSent: true })
  // The new connection starts with every slot free.
  await vi.advanceTimersByTimeAsync(1000)
  host(1, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  void socket.invoke('test.third', []).catch(() => {})
  expect(opened[1]!.sent.some((text) => text.includes('test.third'))).toBe(true)
  socket.close()
})

it('with text deltas asks for them, hands each streamed reply on whole, and starts a fresh stream when a piece is missing', () => {
  const { socket, opened, host, events } = make({ textDeltas: true })
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION, resume: 'seat-1' })
  socket.subscribe(['agent:event']).catch(() => {})
  const sent = opened[0]!.sent.map((text) => decodeSocketFrame(text, 'client'))
  expect(sent.find((frame) => frame?.t === 'subscribe')).toMatchObject({ deltas: true })

  const reply = (text: string) => ({ kind: 'text', messageId: 'm', text })
  host(0, { t: 'event', n: 1, channel: 'agent:event', payload: { sessionId: 's', seq: 4, event: reply('Hello') } })
  host(0, {
    t: 'event',
    n: 2,
    channel: 'agent:event',
    payload: {
      sessionId: 's',
      seq: 4,
      revision: 2,
      event: reply(''),
      append: { from: 5, text: ', world', tail: 'Hello' },
    },
  })
  expect(events.map(([, payload]) => payload)).toEqual([
    { sessionId: 's', seq: 4, event: reply('Hello') },
    { sessionId: 's', seq: 4, revision: 2, event: reply('Hello, world') },
  ])

  // An addition to a text this stream never had is not shown with a piece missing: the next stream starts afresh.
  host(0, {
    t: 'event',
    n: 3,
    channel: 'agent:event',
    payload: { sessionId: 's', seq: 9, event: reply(''), append: { from: 3, text: 'more', tail: 'abc' } },
  })
  expect(events).toHaveLength(2)
  expect(opened[0]!.closed).toBe(true)
  vi.advanceTimersByTime(1000)
  expect(opened[1]!.headers['x-ramu-resume']).toBe('new')
  socket.close()
})

const changed = (n: number) => ({ t: 'event' as const, n, channel: 'workspace:changed', payload: {} })

it('reads again when the event numbers jump, since the host left one out', () => {
  let caughtUp = 0
  const { socket, opened, host, events } = make({ onCatchUp: () => caughtUp++ })
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION, resume: 'seat-1' })
  host(0, changed(1))
  host(0, changed(2))
  expect(caughtUp).toBe(0)
  host(0, changed(4))
  expect(caughtUp).toBe(1)
  expect(events).toHaveLength(3)
  // A jump the host already announced is read once, not twice.
  host(0, { t: 'resync' })
  host(0, changed(9))
  expect(caughtUp).toBe(2)
  host(0, changed(10))
  expect(caughtUp).toBe(2)
  expect(opened[0]!.closed).toBe(false)
  socket.close()
})

it('without a catch-up handler starts a fresh stream when the event numbers jump', () => {
  const { socket, opened, host } = make()
  socket.start()
  host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION, resume: 'seat-1' })
  host(0, changed(1))
  host(0, changed(3))
  expect(opened[0]!.closed).toBe(true)
  vi.advanceTimersByTime(1000)
  expect(opened[1]!.headers['x-ramu-resume']).toBe('new')
  socket.close()
})

it('tells a host that stopped answering from one that is only running a long call', async () => {
  vi.useFakeTimers()
  try {
    const late: boolean[] = []
    const { socket, opened, host } = make({ onLate: (value) => late.push(value) })
    socket.start()
    host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
    const call = socket.invoke('tasks.list', [])
    const pings = () => opened[0]!.sent.filter((text) => text.includes('"ping"')).length
    // Silence for three seconds with a call unanswered: the host is asked whether it still answers.
    await vi.advanceTimersByTimeAsync(3000)
    expect(pings()).toBe(1)
    // It answers the ping, so the call is only long.
    host(0, { t: 'pong' })
    await vi.advanceTimersByTimeAsync(2500)
    expect(late).toEqual([])
    // Silent again, and this time the ping goes unanswered too: the host is busy, not gone.
    await vi.advanceTimersByTimeAsync(3000)
    expect(pings()).toBe(2)
    expect(late).toEqual([true])
    expect(socket.state).toBe('ready')
    host(0, { t: 'result', id: 1, value: [] })
    await call
    await vi.advanceTimersByTimeAsync(1000)
    expect(late).toEqual([true, false])
    socket.close()
  } finally {
    vi.useRealTimers()
  }
})

function connected(extra: Parameters<typeof make>[0] = {}) {
  const made = make(extra)
  made.socket.start()
  made.host(0, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  const sent = (index = 0) => made.calls(index).map(({ method }) => method)
  const answer = (at: number, value: unknown, index = 0) =>
    made.host(index, { t: 'result', id: made.calls(index)[at]!.id, value })
  return { ...made, sent, answer }
}

it('sends an identical read once, however often a host that never answers is asked, and never shares a change', async () => {
  const { socket, sent, answer } = connected()
  const reads = Array.from({ length: 50 }, () => socket.invoke('projects.icons', []))
  void socket.invoke('projects.icon', ['p1']).catch(() => {})
  expect(sent()).toEqual(['projects.icons', 'projects.icon'])
  void socket.invoke('tasks.pin', ['t1', true]).catch(() => {})
  void socket.invoke('tasks.pin', ['t1', true]).catch(() => {})
  expect(sent().filter((method) => method === 'tasks.pin')).toHaveLength(2)
  answer(0, {})
  for (const value of await Promise.all(reads)) expect(value).toEqual({})
  socket.close()
})

it('reads once more, not once per caller, when something changed after a read was sent', async () => {
  const { socket, host, sent, answer } = connected()
  const before = socket.invoke('projects.icons', [])
  host(0, { t: 'event', channel: 'workspace:changed', payload: {} })
  const after = Array.from({ length: 18 }, () => socket.invoke('projects.icons', []))
  host(0, { t: 'event', channel: 'workspace:changed', payload: {} })
  after.push(socket.invoke('projects.icons', []))
  expect(sent()).toEqual(['projects.icons'])
  const old = { p1: { source: 'custom', key: 'old' } }
  const fresh = { p1: { source: 'custom', key: 'new' } }
  answer(0, old)
  expect(await before).toEqual(old)
  await vi.advanceTimersByTimeAsync(0)
  expect(sent()).toEqual(['projects.icons', 'projects.icons'])
  answer(1, fresh)
  for (const value of await Promise.all(after)) expect(value).toEqual(fresh)
  socket.close()
})

it('a read after a change of its own never answers with what was there before', async () => {
  const { socket, sent, answer } = connected()
  void socket.invoke('projects.icons', []).catch(() => {})
  const change = socket.invoke('test.setIcon', [])
  answer(1, null)
  await change
  void socket.invoke('projects.icons', []).catch(() => {})
  answer(0, {})
  await vi.advanceTimersByTimeAsync(0)
  expect(sent()).toEqual(['projects.icons', 'test.setIcon', 'projects.icons'])
  socket.close()
})

it('keeps places for what a person does, and sends it before the reads that wait', () => {
  const { socket, host, calls, sent } = connected({ maxInFlight: 8 })
  for (let n = 0; n < 40; n++) void socket.invoke('projects.icon', [`p${n}`]).catch(() => {})
  // A quarter of the places stays free of background reads.
  expect(sent()).toHaveLength(6)
  void socket.invoke('agent.stop', ['t1']).catch(() => {})
  void socket.invoke('agent.submit', ['t1', 'hello']).catch(() => {})
  expect(sent().slice(6)).toEqual(['agent.stop', 'agent.submit'])
  void socket.invoke('agent.tail', ['t1']).catch(() => {})
  void socket.invoke('agent.interrupt', ['t1']).catch(() => {})
  for (let n = 0; n < 3; n++) host(0, { t: 'error', id: calls(0)[n]!.id, error: 'no' })
  // The action first, then what was opened, then the lists.
  expect(sent().slice(8, 9)).toEqual(['agent.interrupt'])
  host(0, { t: 'error', id: calls(0)[3]!.id, error: 'no' })
  expect(sent()).toContain('agent.tail')
  socket.close()
})

it('puts off the oldest background reads when they pile up, says which, and never refuses an action', async () => {
  const lines: string[] = []
  const { socket, sent } = connected({ maxInFlight: 1, maxWaitingReads: 5, onCrowded: (line) => lines.push(line) })
  const errors: unknown[] = []
  for (let n = 0; n < 9; n++) socket.invoke('projects.icon', [`p${n}`]).catch((error) => errors.push(error))
  const actions = Array.from({ length: 30 }, (_, n) => socket.invoke('agent.submit', ['t1', `m${n}`]))
  actions.forEach((action) => action.catch(() => {}))
  expect(lines[0]).toBe('projects.icon 6')
  expect(errors).toEqual([])
  expect(sent()).toEqual(['projects.icon'])
  await vi.advanceTimersByTimeAsync(60_000)
  // What still found no place fails as never sent, which every caller may try again.
  expect(errors.length).toBeGreaterThan(0)
  for (const error of errors) expect(error).toMatchObject({ notSent: true })
  socket.close()
})

it('gives up a waiting read when its screen is left, but lets one already sent, or wanted by another, finish', async () => {
  const { socket, sent, answer } = connected({ maxInFlight: 1 })
  const left = new AbortController()
  const running = socket.invoke('usage.accounts', [], { unsent: left.signal })
  const waiting = socket.invoke('projects.icons', [], { unsent: left.signal })
  const wanted = socket.invoke('projects.icon', ['p1'], { unsent: left.signal })
  void socket.invoke('projects.icon', ['p1']).catch(() => {})
  wanted.catch(() => {})
  running.catch(() => {})
  left.abort()
  await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
  answer(0, [])
  await vi.advanceTimersByTimeAsync(0)
  expect(sent()).toEqual(['usage.accounts', 'projects.icon'])
  socket.close()
})

it('ends every shared and waiting read at once when the host disconnects, and answers them when it is back', async () => {
  const { socket, opened, host, sent } = connected({ maxInFlight: 1 })
  const results = Promise.allSettled([
    socket.invoke('projects.icons', []),
    socket.invoke('projects.icons', []),
    socket.invoke('projects.icon', ['p1']),
  ])
  opened[0]!.handlers.onclose({})
  expect((await results).map(({ status }) => status)).toEqual(['rejected', 'rejected', 'rejected'])
  await vi.advanceTimersByTimeAsync(1000)
  host(1, { t: 'ready', epoch: 'e1', protocol: PROTOCOL_VERSION })
  void socket.invoke('projects.icons', []).catch(() => {})
  expect(sent(1)).toEqual(['projects.icons'])
  socket.close()
})

it('answers a read at once while the host is known to be away, and still waits for an action', async () => {
  const { socket, opened } = connected()
  opened[0]!.handlers.onclose({})
  const early = socket.whenReady(5000, undefined, { read: true }).catch((error: Error) => error.message)
  await vi.advanceTimersByTimeAsync(11_000)
  expect(await early).toBe('The host did not answer in time')
  await expect(socket.whenReady(5000, undefined, { read: true })).rejects.toMatchObject({ notSent: true })
  let settled = false
  socket.whenReady(5000).then(
    () => (settled = true),
    () => (settled = true),
  )
  await vi.advanceTimersByTimeAsync(100)
  expect(settled).toBe(false)
  socket.close()
})

it('says when a host’s address could not be looked up, and when the host was only silent', async () => {
  const { socket, opened } = make()
  socket.start()
  const waiting = socket.whenReady(5000).catch((error: unknown) => error)
  opened[0]!.handlers.onclose({ code: 'ENOTFOUND' })
  await vi.advanceTimersByTimeAsync(5001)
  expect(await waiting).toMatchObject({
    message: 'This host is not reachable yet: its address could not be looked up',
    notSent: true,
  })
  expect(isTransportFailure(await waiting)).toBe(true)
  opened.at(-1)!.handlers.onclose({ code: 'ETIMEDOUT' })
  const silent = socket.whenReady(100).catch((error: Error) => error.message)
  await vi.advanceTimersByTimeAsync(101)
  expect(await silent).toBe('The host did not answer in time')
  socket.close()
})

it('a host that never answers does not slow another host', async () => {
  const silent = connected({ maxInFlight: 2 })
  const quick = connected({ maxInFlight: 2 })
  for (let n = 0; n < 30; n++) void silent.socket.invoke('projects.icon', [`p${n}`]).catch(() => {})
  const read = quick.socket.invoke('projects.icons', [])
  quick.answer(0, {})
  await expect(read).resolves.toEqual({})
  silent.socket.close()
  quick.socket.close()
})

it('puts an answer sent in parts together, for as long as its parts keep coming', async () => {
  const { socket, host, calls } = make()
  socket.start()
  host(0, { t: 'ready', epoch: 'e', protocol: PROTOCOL_VERSION, parts: true })
  const answer = socket.invoke('files.modelViewer', [], { timeoutMs: 1000 })
  const id = calls(0)[0]!.id
  const text = encodeSocketFrame({ t: 'result', id, value: 'a "page" 😀' })
  const cut = text.indexOf('😀') + 1
  host(0, { t: 'part', id, text: text.slice(0, 5) })
  vi.advanceTimersByTime(900)
  host(0, { t: 'part', id, text: text.slice(5, cut) })
  vi.advanceTimersByTime(900)
  host(0, { t: 'part', id, text: text.slice(cut), last: true })
  await expect(answer).resolves.toBe('a "page" 😀')
})

it('frees the slot of a call nobody waits for once its last part is in', async () => {
  const { socket, host, calls } = make({ maxInFlight: 1 })
  socket.start()
  host(0, { t: 'ready', epoch: 'e', protocol: PROTOCOL_VERSION, parts: true })
  const controller = new AbortController()
  const left = socket.invoke('files.modelViewer', [], { signal: controller.signal })
  const next = socket.invoke('files.info')
  host(0, { t: 'part', id: 1, text: '{"t":"res' })
  controller.abort()
  await expect(left).rejects.toMatchObject({ name: 'AbortError' })
  host(0, { t: 'part', id: 1, text: 'ult"' })
  expect(calls(0)).toHaveLength(1)
  host(0, { t: 'part', id: 1, text: '}', last: true })
  expect(calls(0)).toHaveLength(2)
  host(0, { t: 'result', id: calls(0)[1]!.id, value: { size: 1 } })
  await expect(next).resolves.toEqual({ size: 1 })
})

it('refuses a call too large for a host that takes no parts, and keeps the connection', async () => {
  const { socket, opened, host } = make()
  socket.start()
  host(0, { t: 'ready', epoch: 'e', protocol: PROTOCOL_VERSION })
  await expect(socket.invoke('files.write', ['x'.repeat(17_000_000)])).rejects.toThrow('too large to send')
  expect(opened[0]).toMatchObject({ closed: false, sent: [] })
  expect(socket.state).toBe('ready')
})

/** A host whose places are all taken, with actions and reads waiting behind them, and a note of how each one ends. */
function crowded() {
  const made = connected({ maxInFlight: 2, maxWaitingReads: 5 })
  const ended: string[] = []
  const all = Array.from({ length: 24 }, (_, n) =>
    n % 2 ? made.socket.invoke('mcpConnectors.turnOn', [`c${n}`]) : made.socket.invoke('projects.icon', [`p${n}`]),
  )
  for (const call of all)
    call.then(
      () => ended.push('answered'),
      (error: Error) => ended.push(error.message),
    )
  return { ...made, all, ended }
}

it('never leaves a call waiting for good behind a host that answers none of them', async () => {
  const { socket, ended, all } = crowded()
  await vi.advanceTimersByTimeAsync(179_000)
  // Calls that are only long are left alone.
  expect(ended.filter((end) => end === 'Background service request timed out')).toEqual([])
  await vi.advanceTimersByTimeAsync(2_000)
  expect(ended).toHaveLength(all.length)
  expect(ended).not.toContain('answered')
  socket.close()
})

it('ends every call, sent or waiting, when the connection is lost', async () => {
  const { opened, ended, all, socket } = crowded()
  opened[0]!.handlers.onclose({})
  await vi.advanceTimersByTimeAsync(0)
  expect(ended).toHaveLength(all.length)
  expect(new Set(ended)).toEqual(new Set(['Connection lost before the host answered', 'The socket is not connected']))
  socket.close()
})

it('sends every waiting call once the host answers again', async () => {
  const { host, calls, ended, all, socket } = crowded()
  for (let answered = 0; ended.length < all.length && answered < 100;) {
    for (const { id } of calls(0).slice(answered)) {
      answered++
      host(0, { t: 'error', id, error: 'answered' })
    }
    await vi.advanceTimersByTimeAsync(1_000)
  }
  expect(ended).toEqual(all.map(() => 'answered'))
  socket.close()
})
