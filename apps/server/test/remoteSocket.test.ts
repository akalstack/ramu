import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, expect, it } from 'vitest'
import WebSocket from 'ws'
import { closeHostSockets, listenToHost, nodeSocketFactory, RuntimeSocket, runtimeInvoke } from '@ramu/client-runtime'
import {
  decodeSocketFrame,
  encodeSocketFrame,
  PROTOCOL_VERSION,
  SOCKET_PATH,
  type SocketServerFrame,
} from '@ramu/contracts'
import { eventMessages, writeEvent } from '../src/remote/eventStream'
import { serveSockets, type EventSink, type SocketHost } from '../src/remote/socket'

const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn()
})

const DEVICE = { id: 'device-1', name: 'Phone', role: 'owner' } as never

async function start(overrides: Partial<SocketHost> = {}, options = {}) {
  const sinks = new Set<EventSink>()
  const invoked: { method: string; args: unknown[]; operationKey?: string }[] = []
  const host: SocketHost = {
    accept: async (req, res) => {
      if (req.headers.authorization !== 'Bearer good') {
        res.writeHead(401).end()
        return undefined
      }
      return DEVICE
    },
    invoke: async (_device, request) => {
      invoked.push(request)
      if (request.method === 'fail') return { ok: false, status: 400, error: 'nope' }
      if (request.method === 'viewer') return { ok: false, status: 403, error: 'viewer' }
      if (request.method === 'gone')
        return { ok: false, status: 400, error: "ENOENT: no such file or directory, stat '/a/b'", code: 'ENOENT' }
      if (request.method === 'slow') await new Promise((resolve) => setTimeout(resolve, 200))
      return { ok: true, value: request.method === 'echo' ? request.args : undefined }
    },
    epoch: 'epoch-1',
    attach: (sink) => sinks.add(sink),
    detach: (sink) => sinks.delete(sink),
    ...overrides,
  }
  const server: Server = createServer((_req, res) => res.writeHead(404).end())
  const sockets = serveSockets(server, host, { heartbeatMs: 50, ...options })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  cleanup.push(async () => {
    sockets.close()
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })
  const port = (server.address() as AddressInfo).port
  const connect = (path = SOCKET_PATH, token = 'good') => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers: { authorization: `Bearer ${token}` } })
    ws.on('error', () => {})
    cleanup.push(() => ws.terminate())
    // The host can hear a connection before this end has finished opening it: a frame sent then waits for the open.
    const sendNow = ws.send.bind(ws) as (data: string) => void
    ws.send = ((data: string) => {
      if (ws.readyState === ws.CONNECTING) ws.once('open', () => sendNow(data))
      else sendNow(data)
    }) as typeof ws.send
    const frames: SocketServerFrame[] = []
    ws.on('message', (data) => {
      const frame = decodeSocketFrame(data.toString(), 'server')
      if (frame) frames.push(frame)
    })
    const until = async (check: () => boolean) => {
      for (let i = 0; i < 500 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 10))
      expect(check()).toBe(true)
    }
    return { ws, frames, until }
  }
  return { connect, sinks, invoked, sockets, port }
}

it('answers several large calls at once instead of dropping the connection', async () => {
  const big = 'x'.repeat(600_000)
  const { connect } = await start(
    { invoke: async () => ({ ok: true, value: big }) },
    // Smaller than the answers together, as a long thread opened from several places is to the real limit. A slow
    // machine takes longer than the tests' quick heartbeat to read them, which would end the connection for silence.
    { maxBuffered: 1_000_000, heartbeatMs: 30_000 },
  )
  const { ws, frames, until } = connect()
  await until(() => frames.some((frame) => frame.t === 'ready'))
  for (const id of [1, 2, 3]) ws.send(encodeSocketFrame({ t: 'invoke', id, method: 'thread', args: [] }))
  await until(() => frames.filter((frame) => frame.t === 'result').length === 3)
  expect(ws.readyState).toBe(ws.OPEN)
})

it('does not count answers on their way as events a client fell behind on', async () => {
  // Random, so the connection's compression cannot shrink it below the limit.
  const big = randomBytes(9_000_000).toString('base64')
  const { connect, sinks } = await start(
    { invoke: async () => ({ ok: true, value: big }) },
    // A paused client answers no pings, so the heartbeat waits longer than the pause.
    { maxBuffered: 4_000_000, heartbeatMs: 10_000 },
  )
  const { ws, frames, until } = connect()
  await until(() => frames.some((frame) => frame.t === 'ready') && sinks.size === 1)
  const [sink] = [...sinks]
  // A client busy elsewhere reads nothing for a moment, so the answer stays queued on the host.
  const socket = (ws as unknown as { _socket: { pause(): void; resume(): void } })._socket
  socket.pause()
  ws.send(encodeSocketFrame({ t: 'invoke', id: 1, method: 'thread', args: [] }))
  await new Promise((resolve) => setTimeout(resolve, 300))
  // A small event arrives meanwhile, as terminal output does.
  expect(sink!.write(`data: ${JSON.stringify({ channel: 'term:changed', payload: {} })}\n\n`)).toBe(true)
  expect(sink!.writableLength).toBeLessThan(4_000_000)
  socket.resume()
  await until(() => frames.some((frame) => frame.t === 'result'))
  expect(ws.readyState).toBe(ws.OPEN)
})

it('holds events back from a client that can catch up, then tells it to, instead of dropping it', async () => {
  const big = randomBytes(1_500_000).toString('base64')
  const logged: string[] = []
  const { connect, sinks } = await start(
    {},
    { maxBuffered: 1_000_000, heartbeatMs: 10_000, log: (m: string) => logged.push(m) },
  )
  const { ws, frames, until } = connect(`${SOCKET_PATH}?catchup=1`)
  await until(() => frames.some((frame) => frame.t === 'ready') && sinks.size === 1)
  const [sink] = [...sinks]
  const socket = (ws as unknown as { _socket: { pause(): void; resume(): void } })._socket
  socket.pause()
  const event = (n: number) => `data: ${JSON.stringify({ channel: 'agent:event', payload: { n, text: big } })}\n\n`
  for (let n = 0; n < 4; n++) expect(sink!.write(event(n))).toBe(true)
  // The broadcast drops a client whose queue passes its limit; this one reports nothing queued while it is behind.
  expect(sink!.writableLength).toBe(0)
  expect(logged.some((line) => line.includes('fell'))).toBe(true)
  socket.resume()
  await until(() => frames.some((frame) => frame.t === 'resync'))
  expect(ws.readyState).toBe(ws.OPEN)
  // Events sent before it fell behind arrive; those after are left for the client to fetch.
  const delivered = frames.filter((frame) => frame.t === 'event').length
  expect(delivered).toBeGreaterThan(0)
  expect(delivered).toBeLessThan(4)
  sink!.write(event(9))
  await until(() => frames.some((frame) => frame.t === 'event' && (frame.payload as { n: number }).n === 9))
})

it('still drops a client that fell behind and cannot catch up', async () => {
  const big = randomBytes(1_500_000).toString('base64')
  const { connect, sinks } = await start({}, { maxBuffered: 1_000_000, heartbeatMs: 10_000 })
  const { ws, frames, until } = connect()
  await until(() => frames.some((frame) => frame.t === 'ready') && sinks.size === 1)
  const [sink] = [...sinks]
  ;(ws as unknown as { _socket: { pause(): void } })._socket.pause()
  const write = () => sink!.write(`data: ${JSON.stringify({ channel: 'agent:event', payload: { text: big } })}\n\n`)
  expect([write(), write()]).toContain(false)
})

it('does not drop a client for a pause of the service itself', async () => {
  const { connect, sinks } = await start({}, { heartbeatMs: 100 })
  const { ws, frames, until } = connect()
  await until(() => frames.some((frame) => frame.t === 'ready') && sinks.size === 1)
  // The client answers a probe, then the service (this same process) is busy for several heartbeats, so the answer
  // waits unread behind the pause when the next probe is due.
  let paused = false
  ws.once('ping', () => {
    const end = Date.now() + 450
    while (Date.now() < end);
    paused = true
  })
  await until(() => paused)
  await new Promise((resolve) => setTimeout(resolve, 150))
  expect(ws.readyState).toBe(ws.OPEN)
})

it('refuses one answer too large for a client that reads no parts instead of losing the connection to it', async () => {
  const logged: string[] = []
  const huge = 'x'.repeat(17_000_000)
  const { connect } = await start(
    { invoke: async (_device, request) => ({ ok: true, value: request.method === 'huge' ? huge : 'small' }) },
    { heartbeatMs: 10_000, log: (m: string) => logged.push(m) },
  )
  const { ws, frames, until } = connect()
  await until(() => frames.some((frame) => frame.t === 'ready'))
  ws.send(encodeSocketFrame({ t: 'invoke', id: 1, method: 'huge', args: [] }))
  ws.send(encodeSocketFrame({ t: 'invoke', id: 2, method: 'small', args: [] }))
  await until(() => frames.some((frame) => frame.t === 'result' && frame.id === 2))
  expect(frames.find((frame) => frame.t === 'error' && frame.id === 1)).toMatchObject({
    error: expect.stringContaining('too large'),
  })
  expect(logged.some((line) => line.startsWith('huge answered 17 MB'))).toBe(true)
  expect(ws.readyState).toBe(ws.OPEN)
})

it('sends a large answer in parts, with events and other answers passing between them', async () => {
  const huge = '“a”\n\\'.repeat(6_000_000)
  const { connect, sinks } = await start(
    { invoke: async (_device, request) => ({ ok: true, value: request.method === 'huge' ? huge : 'small' }) },
    { heartbeatMs: 10_000 },
  )
  const { ws, frames, until } = connect(`${SOCKET_PATH}?parts=1`)
  await until(() => frames.some((frame) => frame.t === 'ready'))
  ws.once('message', () => {
    for (const sink of sinks) writeEvent(sink, eventMessages('git:changed', { repoId: 'r' }).message)
    ws.send(encodeSocketFrame({ t: 'invoke', id: 2, method: 'small', args: [] }))
  })
  ws.send(encodeSocketFrame({ t: 'invoke', id: 1, method: 'huge', args: [] }))
  await until(() => frames.some((frame) => frame.t === 'part' && frame.last === true))
  const parts = frames.flatMap((frame) => (frame.t === 'part' ? [frame.text] : []))
  expect(decodeSocketFrame(parts.join(''), 'server')).toEqual({ t: 'result', id: 1, value: huge })
  const last = frames.findIndex((frame) => frame.t === 'part' && frame.last === true)
  expect(frames.findIndex((frame) => frame.t === 'result' && frame.id === 2)).toBeLessThan(last)
  expect(frames.findIndex((frame) => frame.t === 'event')).toBeLessThan(last)
}, 20_000)

it('takes a large call in parts, and refuses one past the limit without losing the connection', async () => {
  const { port, invoked, sockets } = await start({}, { heartbeatMs: 10_000 })
  cleanup.push(closeHostSockets)
  const endpoint = { kind: 'http' as const, url: `http://127.0.0.1:${port}`, token: 'good' }
  const text = 'é"'.repeat(9_000_000)
  await runtimeInvoke(endpoint, 'save', [text])
  expect(invoked[0]!.args[0] === text).toBe(true)
  await expect(runtimeInvoke(endpoint, 'save', ['x'.repeat(65_000_000)])).rejects.toThrow('too large to send')
  await runtimeInvoke(endpoint, 'small', [])
  expect(invoked.map(({ method }) => method)).toEqual(['save', 'small'])
  expect(sockets.connections()).toBe(1)
}, 20_000)

it('refuses an unauthenticated upgrade before any socket exists', async () => {
  const { connect, sockets } = await start()
  const { ws } = connect(SOCKET_PATH, 'bad')
  const status = await new Promise<number>((resolve) =>
    ws.on('unexpected-response', (_req, res) => resolve(res.statusCode!)),
  )
  expect(status).toBe(401)
  expect(sockets.connections()).toBe(0)
})

it('only upgrades the socket path', async () => {
  const { connect } = await start()
  const { ws } = connect('/events')
  await new Promise<void>((resolve) => ws.on('error', () => resolve()))
})

it('announces the server run, answers calls by id and keeps optional arguments in position', async () => {
  const { connect, invoked } = await start()
  const { ws, frames, until } = connect()
  await until(() => frames.length === 1)
  expect(frames[0]).toEqual({ t: 'ready', epoch: 'epoch-1', protocol: PROTOCOL_VERSION, parts: true })
  ws.send(
    encodeSocketFrame({ t: 'invoke', id: 7, method: 'echo', args: [undefined, 'x'], operationKey: 'operation-key-1' }),
  )
  ws.send(encodeSocketFrame({ t: 'invoke', id: 8, method: 'fail', args: [] }))
  ws.send(encodeSocketFrame({ t: 'invoke', id: 9, method: 'viewer', args: [] }))
  await until(() => frames.length === 4)
  expect(frames).toContainEqual({ t: 'result', id: 7, value: [undefined, 'x'] })
  expect(frames).toContainEqual({ t: 'error', id: 8, error: 'nope', status: 400 })
  expect(frames).toContainEqual({ t: 'error', id: 9, error: 'viewer', status: 403 })
  expect(invoked[0]).toMatchObject({ method: 'echo', operationKey: 'operation-key-1' })
})

it('delivers broadcast events as frames and stops after the socket closes', async () => {
  const { connect, sinks } = await start()
  const { ws, frames, until } = connect()
  await until(() => sinks.size === 1)
  const [sink] = [...sinks]
  sink!.write(': ping\n\n')
  sink!.write(`data: ${JSON.stringify({ channel: 'background:changed', payload: { a: 1 } })}\n\n`)
  await until(() => frames.some((frame) => frame.t === 'event'))
  expect(frames.filter((frame) => frame.t === 'event')).toEqual([
    { t: 'event', channel: 'background:changed', payload: { a: 1 } },
  ])
  ws.close()
  await until(() => sinks.size === 0)
})

it('answers pings, closes on a malformed frame and bounds calls in flight', async () => {
  const { connect } = await start({}, { maxInFlight: 2 })
  const ping = connect()
  await ping.until(() => ping.frames.length === 1)
  ping.ws.send(encodeSocketFrame({ t: 'ping' }))
  await ping.until(() => ping.frames.some((frame) => frame.t === 'pong'))

  const busy = connect()
  await busy.until(() => busy.frames.length === 1)
  for (const id of [1, 2, 3]) busy.ws.send(encodeSocketFrame({ t: 'invoke', id, method: 'slow', args: [] }))
  await busy.until(() => busy.frames.some((frame) => frame.t === 'error'))
  expect(busy.frames).toContainEqual({
    t: 'error',
    id: 3,
    error: 'Too many calls are running on this connection.',
    status: 429,
  })
  await busy.until(() => busy.frames.filter((frame) => frame.t === 'result').length === 2)

  const bad = connect()
  await bad.until(() => bad.frames.length === 1)
  const closed = new Promise<number>((resolve) => bad.ws.on('close', (code) => resolve(code)))
  bad.ws.send('{"t":"invoke","id":"nope"}')
  expect(await closed).toBe(1008)
})

it('works end to end with the client runtime over a real socket, and learns a refused token', async () => {
  const { port, sinks } = await start()
  const events: unknown[] = []
  const good = new RuntimeSocket({
    url: `http://127.0.0.1:${port}`,
    token: 'good',
    factory: nodeSocketFactory,
    onEvent: (channel, payload) => events.push([channel, payload]),
  })
  cleanup.push(() => good.close())
  good.start()
  for (let i = 0; i < 200 && good.state !== 'ready'; i++) await new Promise((resolve) => setTimeout(resolve, 10))
  expect(good.state).toBe('ready')
  await expect(good.invoke('echo', [1, undefined, 'x'])).resolves.toEqual([1, undefined, 'x'])
  await expect(good.invoke('fail', [])).rejects.toMatchObject({ message: 'nope', status: 400 })
  // A system error's code reaches the client beside its message, so it can be worded plainly.
  await expect(good.invoke('gone', [])).rejects.toMatchObject({
    message: "ENOENT: no such file or directory, stat '/a/b'",
    code: 'ENOENT',
  })
  ;[...sinks][0]!.write(`data: ${JSON.stringify({ channel: 'background:changed', payload: {} })}\n\n`)
  for (let i = 0; i < 200 && !events.length; i++) await new Promise((resolve) => setTimeout(resolve, 10))
  expect(events).toEqual([['background:changed', {}]])

  const bad = new RuntimeSocket({
    url: `http://127.0.0.1:${port}`,
    token: 'wrong',
    factory: nodeSocketFactory,
    onEvent: () => {},
  })
  cleanup.push(() => bad.close())
  bad.start()
  for (let i = 0; i < 200 && bad.state === 'connecting'; i++) await new Promise((resolve) => setTimeout(resolve, 10))
  expect(bad.state).toBe('rejected')
})

it('sends runtime calls over the one host socket, waiting for it, and shares it with event listeners', async () => {
  const { port, sinks, invoked } = await start()
  const endpoint = { kind: 'http' as const, url: `http://127.0.0.1:${port}`, token: 'good' }
  cleanup.push(() => closeHostSockets())
  // The first call waits for the socket to be ready rather than using another transport.
  expect(await runtimeInvoke(endpoint, 'echo', [1])).toEqual([1])
  expect(await runtimeInvoke(endpoint, 'echo', [2], { operationKey: 'operation-key-9' })).toEqual([2])
  expect(invoked.at(-1)).toMatchObject({ method: 'echo', args: [2], operationKey: 'operation-key-9' })
  // A listener on the same host reuses that socket: still one connection, and it hears the host's events.
  const heard: string[] = []
  const listening = listenToHost(endpoint, { event: (channel) => heard.push(channel) })
  expect(sinks.size).toBe(1)
  for (const sink of sinks) sink.write(`data: ${JSON.stringify({ channel: 'workspace:changed', payload: {} })}\n\n`)
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(heard).toEqual(['workspace:changed'])
  listening.stop()
})

const push = (sinks: Set<EventSink>, channel: string, payload: unknown) => {
  for (const sink of sinks) sink.write(`data: ${JSON.stringify({ channel, payload })}\n\n`)
}
const events = (frames: SocketServerFrame[]) =>
  frames.filter((f) => f.t === 'event').map((f) => `${(f as any).channel}:${JSON.stringify((f as any).payload)}`)

it('thins a keyed channel while leaving every other channel alone for a client that asks for everything', async () => {
  const { connect, sinks } = await start()
  const { ws, frames, until } = connect()
  // The host can hear the connection before this end has finished opening it.
  await until(() => sinks.size === 1 && ws.readyState === ws.OPEN)
  ws.send(
    encodeSocketFrame({
      t: 'subscribe',
      id: 1,
      channels: ['agent:event'],
      keys: { 'agent:event': ['open'] },
      skip: { 'agent:event': ['text'] },
      everything: true,
    }),
  )
  await until(() => frames.some((f) => f.t === 'result' && f.id === 1))
  push(sinks, 'updates:changed', { ok: true })
  push(sinks, 'agent:event', { sessionId: 'hidden', event: { kind: 'text' }, seq: 1 })
  push(sinks, 'agent:event', { sessionId: 'open', event: { kind: 'text' }, seq: 1 })
  await until(() => events(frames).length === 2)
  expect(events(frames).map((e) => JSON.parse(e.slice(e.indexOf('{'))).sessionId)).toEqual([undefined, 'open'])
})

it('streams the skipped kinds only for the threads the client named, and everything else it follows in brief', async () => {
  const { connect, sinks } = await start()
  const { ws, frames, until } = connect()
  await until(() => sinks.size === 1)
  ws.send(
    encodeSocketFrame({
      t: 'subscribe',
      id: 1,
      channels: ['agent:event'],
      keys: { 'agent:event': ['open'] },
      skip: { 'agent:event': ['text', 'tool-use'] },
    }),
  )
  await until(() => frames.some((f) => f.t === 'result' && f.id === 1))
  const agent = (sessionId: string, kind: string) => push(sinks, 'agent:event', { sessionId, event: { kind }, seq: 1 })
  agent('open', 'text')
  agent('other', 'text')
  agent('other', 'tool-use')
  agent('other', 'state')
  agent('open', 'tool-use')
  await until(() => events(frames).length === 3)
  expect(events(frames).map((e) => JSON.parse(e.slice(e.indexOf('{'))).event.kind)).toEqual([
    'text',
    'state',
    'tool-use',
  ])
  // With no thread named, the skipped kinds are dropped for every thread.
  ws.send(encodeSocketFrame({ t: 'subscribe', id: 2, channels: ['agent:event'], skip: { 'agent:event': ['text'] } }))
  await until(() => frames.some((f) => f.t === 'result' && f.id === 2))
  agent('any', 'text')
  agent('any', 'question')
  await until(() => events(frames).length === 4)
  expect(events(frames).at(-1)).toContain('"question"')
})

it('filters an event written in another order, or with escaped text, as one written the usual way', async () => {
  const { connect, sinks } = await start()
  const { ws, frames, until } = connect()
  await until(() => sinks.size === 1)
  ws.send(
    encodeSocketFrame({
      t: 'subscribe',
      id: 1,
      channels: ['agent:event'],
      keys: { 'agent:event': ['open "1"'] },
      skip: { 'agent:event': ['text'] },
    }),
  )
  await until(() => frames.some((f) => f.t === 'result' && f.id === 1))
  push(sinks, 'agent:event', { sessionId: 'other', event: { at: 1, kind: 'text' } })
  push(sinks, 'agent:event', { event: { kind: 'text' }, sessionId: 'other' })
  push(sinks, 'agent:event', { sessionId: 'open "1"', event: { kind: 'text', text: 'named' } })
  push(sinks, 'agent:event', { seq: 2, sessionId: 'other', event: { kind: 'state' } })
  await until(() => events(frames).length === 2)
  expect(events(frames)[0]).toContain('named')
  expect(events(frames)[1]).toContain('"state"')
})

it('delivers every event until the client subscribes, then only what it asked for', async () => {
  const { connect, sinks } = await start()
  const { ws, frames, until } = connect()
  await until(() => sinks.size === 1)
  push(sinks, 'workspace:changed', {})
  await until(() => events(frames).length === 1)
  ws.send(
    encodeSocketFrame({
      t: 'subscribe',
      id: 1,
      channels: ['agent:event', 'term:data'],
      keys: { 'agent:event': ['s1'], 'term:data': ['t1'] },
    }),
  )
  await until(() => frames.some((f) => f.t === 'result' && f.id === 1))
  push(sinks, 'workspace:changed', {})
  push(sinks, 'agent:event', { sessionId: 's2', event: {} })
  push(sinks, 'term:data', { id: 't2', data: 'x' })
  push(sinks, 'agent:event', { sessionId: 's1', event: {} })
  push(sinks, 'term:data', { id: 't1', data: 'y' })
  await until(() => events(frames).length === 3)
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(events(frames).slice(1)).toEqual([
    'agent:event:{"sessionId":"s1","event":{}}',
    'term:data:{"id":"t1","data":"y"}',
  ])
  // A listed channel without ids delivers every resource.
  ws.send(encodeSocketFrame({ t: 'subscribe', id: 2, channels: ['term:data'] }))
  await until(() => frames.some((f) => f.t === 'result' && f.id === 2))
  push(sinks, 'term:data', { id: 't9', data: 'z' })
  await until(() => events(frames).length === 3)
})

it('refuses a malformed subscription and a subscription on a calls-only connection', async () => {
  const { connect, sinks } = await start()
  const calls = connect(`${SOCKET_PATH}?events=none`)
  await calls.until(() => calls.frames.some((f) => f.t === 'ready'))
  calls.ws.send(encodeSocketFrame({ t: 'subscribe', id: 1, channels: ['agent:event'] }))
  await calls.until(() => calls.frames.some((f) => f.t === 'error' && f.id === 1))
  // It is attached (so revocation reaches it) but is sent no events.
  expect(sinks.size).toBe(1)
  push(sinks, 'usage:changed', [])
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(calls.frames.some((f) => f.t === 'event')).toBe(false)
  const bad = connect()
  await bad.until(() => bad.frames.some((f) => f.t === 'ready'))
  bad.ws.send('{"t":"subscribe","id":1,"channels":[1]}')
  await new Promise<void>((resolve) => bad.ws.on('close', () => resolve()))
})

it('filters keyed channels by id without needing the id on unkeyed ones, and drops unlisted channels', async () => {
  const { connect, sinks } = await start()
  const { ws, frames, until } = connect()
  await until(() => sinks.size === 1)
  ws.send(
    encodeSocketFrame({
      t: 'subscribe',
      id: 1,
      channels: ['agent:event', 'usage:changed'],
      keys: { 'agent:event': ['s1'] },
    }),
  )
  await until(() => frames.some((f) => f.t === 'result' && f.id === 1))
  push(sinks, 'usage:changed', [])
  push(sinks, 'workspace:changed', {})
  push(sinks, 'agent:event', { event: {}, sessionId: 's1' })
  push(sinks, 'agent:event', { sessionId: 's2', event: { sessionId: 's1' } })
  await until(() => events(frames).length === 2)
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(events(frames).map((e) => e.split(':')[0] + ':' + e.split(':')[1])).toEqual(['usage:changed', 'agent:event'])
})

it('holds back terminal output a flow-controlled client has not acknowledged, then says it fell behind', async () => {
  const { connect, sinks } = await start()
  const { ws, frames, until } = connect()
  await until(() => frames.some((frame) => frame.t === 'ready'))
  ws.send(encodeSocketFrame({ t: 'subscribe', id: 1, channels: ['term:data', 'term:behind'], flow: true }))
  await until(() => frames.some((frame) => frame.t === 'result'))
  const [sink] = [...sinks]
  const chunk = (data: string) =>
    sink!.write(`data: ${JSON.stringify({ channel: 'term:data', payload: { id: 'a', data } })}\n\n`)
  const delivered = () => frames.filter((frame) => frame.t === 'event' && frame.channel === 'term:data').length

  chunk('x'.repeat(600_000))
  chunk('y'.repeat(600_000)) // would pass the 1,000,000 window: withheld
  chunk('z'.repeat(10)) // still behind: withheld
  await until(() => delivered() === 1)
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(delivered()).toBe(1)

  // A partial acknowledgement does not say it caught up; the full one does, exactly once.
  ws.send(encodeSocketFrame({ t: 'ack', id: 'a', bytes: 300_000 } as never))
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(frames.some((frame) => frame.t === 'event' && frame.channel === 'term:behind')).toBe(false)
  ws.send(encodeSocketFrame({ t: 'ack', id: 'a', bytes: 300_000 } as never))
  await until(() => frames.filter((frame) => frame.t === 'event' && frame.channel === 'term:behind').length === 1)

  // Output flows again afterwards.
  chunk('after')
  await until(() => delivered() === 2)
})

it('leaves terminal output unbounded for a client that did not ask for flow control', async () => {
  const { connect, sinks } = await start()
  const { ws, frames, until } = connect()
  await until(() => frames.some((frame) => frame.t === 'ready'))
  ws.send(encodeSocketFrame({ t: 'subscribe', id: 1, channels: ['term:data'] }))
  await until(() => frames.some((frame) => frame.t === 'result'))
  const [sink] = [...sinks]
  for (let i = 0; i < 3; i++)
    sink!.write(
      `data: ${JSON.stringify({ channel: 'term:data', payload: { id: 'a', data: 'x'.repeat(600_000) } })}\n\n`,
    )
  await until(() => frames.filter((frame) => frame.t === 'event').length === 3)
})

it('survives a reset while authenticating a cancelled connection probe and still accepts the next client', async () => {
  let received!: (socket: import('node:net').Socket) => void
  const waiting = new Promise<import('node:net').Socket>((resolve) => {
    received = resolve
  })
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let first = true
  const { connect, sockets } = await start({
    accept: async (_req, res) => {
      if (first) {
        first = false
        received(res.socket!)
        await gate
      }
      return DEVICE
    },
  })
  const aborted = connect()
  const closed = new Promise<void>((resolve) => aborted.ws.once('close', () => resolve()))
  const pending = await waiting
  expect(() =>
    pending.emit('error', Object.assign(new Error('connection reset'), { code: 'ECONNRESET' })),
  ).not.toThrow()
  release()
  await closed
  expect(sockets.connections()).toBe(0)
  const next = connect()
  await next.until(() => next.frames.some((frame) => frame.t === 'ready'))
  expect(sockets.connections()).toBe(1)
})

it('never sends events to a paired host, even when it subscribes or omits events=none', async () => {
  const { connect, sinks } = await start({
    accept: async () => ({ id: 'host-1', name: 'Build box', role: 'owner', kind: 'host' }) as never,
  })
  const host = connect()
  await host.until(() => host.frames.some((f) => f.t === 'ready'))
  host.ws.send(encodeSocketFrame({ t: 'subscribe', id: 1, channels: ['agent:event'] }))
  await host.until(() => host.frames.some((f) => f.t === 'error' && f.id === 1))
  push(sinks, 'agent:event', { sessionId: 's1', event: { kind: 'text', text: 'secret' } })
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(host.frames.some((f) => f.t === 'event')).toBe(false)
})

/** A client that can have missed events replayed, as the client runtime connects. */
function resumable(port: number, resume = 'new', headers: Record<string, string> = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${SOCKET_PATH}`, {
    headers: { authorization: 'Bearer good', 'x-ramu-resume': resume, ...headers },
  })
  ws.on('error', () => {})
  cleanup.push(() => ws.terminate())
  const frames: SocketServerFrame[] = []
  ws.on('message', (data) => {
    const frame = decodeSocketFrame(data.toString(), 'server')
    if (frame) frames.push(frame)
  })
  const until = async (check: () => boolean) => {
    for (let i = 0; i < 500 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 10))
    expect(check()).toBe(true)
  }
  const ready = () => frames.find((frame) => frame.t === 'ready') as Extract<SocketServerFrame, { t: 'ready' }>
  const events = () =>
    frames.flatMap((frame) => (frame.t === 'event' ? [[frame.n, (frame.payload as { i: number }).i]] : []))
  return { ws, frames, until, ready, events }
}
const note = (i: number, channel = 'workspace:changed') => `data: ${JSON.stringify({ channel, payload: { i } })}\n\n`
const settled = () => new Promise((resolve) => setTimeout(resolve, 60))

it('replays to a returning client exactly what it missed, in order, and keeps it attached meanwhile', async () => {
  const { sinks, port } = await start()
  const first = resumable(port)
  await first.until(() => !!first.ready() && sinks.size === 1)
  const [sink] = [...sinks]
  expect(first.ready().resume).toMatch(/^[a-f0-9]{32}$/)
  expect(first.ready().resumed).toBeUndefined()
  sink!.write(note(1))
  sink!.write(note(2))
  await first.until(() => first.events().length === 2)
  expect(first.events()).toEqual([
    [1, 1],
    [2, 2],
  ])
  first.ws.terminate()
  await settled()
  // Still attached: what the host sends now is kept for it.
  expect(sinks.size).toBe(1)
  expect(sink!.destroyed).toBe(false)
  sink!.write(note(3))
  sink!.write(note(4))

  // It received event 1 only; event 2 was sent and lost on the way.
  const back = resumable(port, `${first.ready().resume}:1`)
  await back.until(() => back.events().length === 3)
  expect(back.ready()).toMatchObject({ resume: first.ready().resume, resumed: true })
  expect(back.events()).toEqual([
    [2, 2],
    [3, 3],
    [4, 4],
  ])
  sink!.write(note(5))
  await back.until(() => back.events().length === 4)
  expect(back.events().at(-1)).toEqual([5, 5])
  expect(sinks.size).toBe(1)
})

it('says at once that a client is away, though its place is kept, and attaches it again on its return', async () => {
  const seen: string[] = []
  const { port } = await start({
    attach: () => void seen.push('here'),
    away: () => void seen.push('away'),
    detach: () => void seen.push('gone'),
  })
  const first = resumable(port)
  await first.until(() => !!first.ready())
  first.ws.terminate()
  await expect.poll(() => seen).toEqual(['here', 'away'])
  const back = resumable(port, `${first.ready().resume}:0`)
  await back.until(() => !!back.ready())
  expect(seen).toEqual(['here', 'away', 'here'])
})

it('keeps a row sent while the connection is closing, so the returning client is not told it missed nothing', async () => {
  const { sinks, port } = await start()
  const first = resumable(port)
  await first.until(() => !!first.ready() && sinks.size === 1)
  const [sink] = [...sinks]
  writeEvent(sink!, note(1))
  await first.until(() => first.events().length === 1)
  // The client says goodbye and then stops reading, so the host's side stays closing until the client is gone.
  const transport = (first.ws as unknown as { _socket: { pause(): void } })._socket
  first.ws.close()
  transport.pause()
  await settled()
  expect(writeEvent(sink!, note(2))).toBe(true)
  first.ws.terminate()
  await settled()

  const back = resumable(port, `${first.ready().resume}:1`)
  await back.until(() => !!back.ready())
  expect(back.ready().resumed).toBe(true)
  await back.until(() => back.events().length === 1)
  expect(back.events()).toEqual([[2, 2]])
})

it('leaves a tool’s picture out only for a client that asks for that, and replays around it after a drop', async () => {
  const { sinks, port } = await start()
  const picture = 'A'.repeat(700_000)
  const result = (seq: number) =>
    eventMessages('agent:event', {
      sessionId: 's1',
      seq,
      revision: seq,
      event: {
        kind: 'tool-result',
        toolUseId: `t${seq}`,
        summary: 'Took a screenshot',
        isError: false,
        content: [{ type: 'image', mimeType: 'image/png', data: picture }],
      },
    })
  const broadcast = ({ message, later }: { message: string; later?: string }) => {
    for (const sink of sinks) expect(writeEvent(sink, message, later)).toBe(true)
  }
  const texts = (client: ReturnType<typeof resumable>) =>
    client.frames.flatMap((frame) => (frame.t === 'event' ? [JSON.stringify(frame.payload)] : []))
  const asks = resumable(port)
  const full = resumable(port)
  const silent = resumable(port)
  for (const client of [asks, full, silent]) await client.until(() => !!client.ready())
  const subscribe = { t: 'subscribe' as const, id: 1, channels: ['agent:event', 'workspace:changed'] }
  asks.ws.send(encodeSocketFrame({ ...subscribe, later: true }))
  full.ws.send(encodeSocketFrame(subscribe))
  for (const client of [asks, full]) await client.until(() => client.frames.some((frame) => frame.t === 'result'))

  broadcast(result(7))
  for (const client of [asks, full, silent]) await client.until(() => texts(client).length === 1)
  expect(texts(asks)[0]).not.toContain(picture)
  expect(JSON.parse(texts(asks)[0]!)).toMatchObject({
    seq: 7,
    revision: 7,
    event: { summary: 'Took a screenshot', content: [{ type: 'image', uri: 'ramu-picture/s1/7/0/t7' }] },
  })
  // A released client, subscribed or not, is sent everything.
  expect(texts(full)[0]).toContain(picture)
  expect(texts(silent)[0]).toContain(picture)

  // The picture alone is more than is kept for a return, so it used to cost the events around it too.
  asks.ws.terminate()
  await settled()
  broadcast({ message: note(1) })
  broadcast(result(8))
  broadcast({ message: note(2) })
  const back = resumable(port, `${asks.ready().resume}:1`)
  await back.until(() => texts(back).length === 3)
  expect(back.ready().resumed).toBe(true)
  expect(texts(back).join()).not.toContain(picture)
  expect(texts(back).map((text) => /"(?:i|seq)":(\d+)/.exec(text)?.[1])).toEqual(['1', '8', '2'])
})

it('starts a new stream when what was missed is no longer kept, or the grace period has passed', async () => {
  const { sinks, port } = await start({}, { resumeEvents: 2, resumeGraceMs: 150 })
  const first = resumable(port)
  await first.until(() => !!first.ready() && sinks.size === 1)
  const [sink] = [...sinks]
  first.ws.terminate()
  await settled()
  for (const i of [1, 2, 3, 4]) sink!.write(note(i))
  const late = resumable(port, `${first.ready().resume}:0`)
  await late.until(() => !!late.ready())
  expect(late.ready().resumed).toBeUndefined()
  expect(late.ready().resume).not.toBe(first.ready().resume)
  await late.until(() => sinks.size === 1 && !sinks.has(sink!))

  late.ws.terminate()
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(sinks.size).toBe(0)
  const after = resumable(port, `${late.ready().resume}:0`)
  await after.until(() => !!after.ready())
  expect(after.ready().resumed).toBeUndefined()
})

it('gives a seat back only to the device that held it', async () => {
  let who = 'device-1'
  const { sinks, port } = await start({ accept: async () => ({ id: who, name: 'Phone', role: 'owner' }) as never })
  const first = resumable(port)
  await first.until(() => !!first.ready() && sinks.size === 1)
  const [sink] = [...sinks]
  first.ws.terminate()
  await settled()
  sink!.write(note(1))
  who = 'device-2'
  const other = resumable(port, `${first.ready().resume}:0`)
  await other.until(() => !!other.ready())
  expect(other.ready().resumed).toBeUndefined()
  await settled()
  expect(other.events()).toEqual([])
})

it('refuses at once an event that needs an answer while the client is away, and never keeps terminal output', async () => {
  const { sinks, port } = await start()
  const first = resumable(port)
  await first.until(() => !!first.ready() && sinks.size === 1)
  const [sink] = [...sinks]
  first.ws.terminate()
  await settled()
  sink!.write(note(1, 'term:data'))
  sink!.write(note(2))
  const back = resumable(port, `${first.ready().resume}:0`)
  await back.until(() => back.events().length === 1)
  expect(back.events()).toEqual([[1, 2]])

  back.ws.terminate()
  await settled()
  expect(sink!.destroyed).toBe(false)
  sink!.write(note(3, 'host:request'))
  // Nobody can answer a dialog from a connection that is gone: the host hears so immediately.
  expect(sink!.destroyed).toBe(true)
  expect(sinks.size).toBe(0)
})

it('does not keep a connection the host ended itself, and numbers nothing for a client that did not ask', async () => {
  const { sinks, port, connect } = await start()
  const first = resumable(port)
  await first.until(() => !!first.ready() && sinks.size === 1)
  const [sink] = [...sinks]
  // A revoked device is cut off: it must not be able to come back for what followed.
  sink!.destroy()
  await first.until(() => sinks.size === 0)

  const plain = connect()
  await plain.until(() => plain.frames.some((frame) => frame.t === 'ready') && sinks.size === 1)
  const ready = plain.frames.find((frame) => frame.t === 'ready') as { resume?: string }
  expect(ready.resume).toBeUndefined()
  ;[...sinks][0]!.write(note(1))
  await plain.until(() => plain.frames.some((frame) => frame.t === 'event'))
  expect((plain.frames.find((frame) => frame.t === 'event') as { n?: number }).n).toBeUndefined()
  plain.ws.terminate()
  await plain.until(() => sinks.size === 0)
})

it('gives the client runtime what it missed across a dropped connection, and says the connection resumed', async () => {
  const { port, sinks } = await start()
  const events: number[] = []
  const states: [string, boolean | undefined][] = []
  let live: { close(): void } | null = null
  const socket = new RuntimeSocket({
    url: `http://127.0.0.1:${port}`,
    token: 'good',
    // Lets the test cut the connection as a network would, without the client asking to close.
    factory: (url, headers, handlers) => (live = nodeSocketFactory(url, headers, handlers)),
    onEvent: (_channel, payload) => events.push((payload as { i: number }).i),
    onState: (state, resumed) => states.push([state, resumed]),
    random: () => 0,
  })
  cleanup.push(() => socket.close())
  socket.start()
  const until = async (check: () => boolean) => {
    for (let i = 0; i < 500 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 10))
    expect(check()).toBe(true)
  }
  await until(() => socket.state === 'ready' && sinks.size === 1)
  const [sink] = [...sinks]
  sink!.write(note(1))
  await until(() => events.length === 1)

  live!.close()
  await until(() => socket.state !== 'ready')
  sink!.write(note(2))
  sink!.write(note(3))
  await until(() => socket.state === 'ready')
  await until(() => events.length === 3)
  expect(events).toEqual([1, 2, 3])
  expect(states.filter(([state]) => state === 'ready')).toEqual([
    ['ready', false],
    ['ready', true],
  ])
  // The same place on the stream: the host still sends to the one sink.
  expect([...sinks]).toEqual([sink])
})

it('sends a streamed reply as what it added to a client that asks and has the text before it, else whole', async () => {
  const { sinks, port } = await start()
  const update = (seq: number, text: string) =>
    eventMessages('agent:event', {
      sessionId: 's-delta',
      seq,
      revision: 1,
      event: { kind: 'text', messageId: 'm', text },
    })
  const broadcast = ({ message, later, streamed }: ReturnType<typeof eventMessages>) => {
    for (const sink of sinks) expect(writeEvent(sink, message, later, streamed)).toBe(true)
  }
  const payloads = (client: ReturnType<typeof resumable>) =>
    client.frames.flatMap((frame) => (frame.t === 'event' ? [frame.payload as Record<string, unknown>] : []))
  const asks = resumable(port)
  const full = resumable(port)
  for (const client of [asks, full]) await client.until(() => !!client.ready())
  const subscribe = { t: 'subscribe' as const, id: 1, channels: ['agent:event'] }
  asks.ws.send(encodeSocketFrame({ ...subscribe, deltas: true }))
  full.ws.send(encodeSocketFrame(subscribe))
  for (const client of [asks, full]) await client.until(() => client.frames.some((frame) => frame.t === 'result'))

  const long = 'x'.repeat(5000)
  broadcast(update(3, long))
  broadcast(update(3, `${long} and more`))
  for (const client of [asks, full]) await client.until(() => payloads(client).length === 2)
  expect(payloads(asks)[0]).toMatchObject({ event: { text: long } })
  expect(payloads(asks)[1]).toEqual({
    sessionId: 's-delta',
    seq: 3,
    revision: 1,
    event: { kind: 'text', messageId: 'm', text: '' },
    append: { from: 5000, text: ' and more', tail: 'xxxxxxxx' },
  })
  // A client that did not ask gets every update whole.
  expect(payloads(full)[1]).toMatchObject({ event: { text: `${long} and more` } })
  expect(payloads(full)[1]).not.toHaveProperty('append')

  // A client that never had the text before an update, such as one that subscribes in the middle of a reply, gets it
  // whole, and only what follows as additions.
  const late = resumable(port)
  await late.until(() => !!late.ready())
  late.ws.send(encodeSocketFrame({ ...subscribe, deltas: true }))
  await late.until(() => late.frames.some((frame) => frame.t === 'result'))
  broadcast(update(3, `${long} and more!`))
  broadcast(update(3, `${long} and more!?`))
  await late.until(() => payloads(late).length === 2)
  expect(payloads(late)[0]).toMatchObject({ event: { text: `${long} and more!` } })
  expect(payloads(late)[1]).toMatchObject({ append: { from: 5010, text: '?' } })
  await asks.until(() => payloads(asks).length === 4)
  expect(payloads(asks)[2]).toMatchObject({ append: { from: 5009, text: '!' } })
})
