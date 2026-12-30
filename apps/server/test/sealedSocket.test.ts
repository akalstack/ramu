import { randomBytes } from 'node:crypto'
import { deflateRawSync } from 'node:zlib'
import { createServer, request as httpRequest, type Server } from 'node:http'
import { connect, createServer as createTcp, type AddressInfo } from 'node:net'
import { afterEach, expect, it } from 'vitest'
import { WebSocketServer, type WebSocket } from 'ws'
import { BANNERS_HEADER, SOCKET_PATH } from '@ramu/contracts'
import {
  closeHostSockets,
  nodeSealed,
  runtimeInvoke,
  subscribeRuntime,
  sealedRequest,
  sealedSocketFactory,
  type ByteSocketFactory,
} from '@ramu/client-runtime'
import {
  frameBytes,
  messageJoiner,
  SEALED_DEFLATE,
  SEALED_MORE,
  SEALED_PART_BYTES,
  sealedDevice,
  sealedHost,
  sealPublicKey,
} from '@ramu/shared/sealed'
import { serveSockets, type SocketHost } from '../src/remote/socket'

const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => {
  closeHostSockets()
  for (const fn of cleanup.splice(0).reverse()) await fn()
})

const DEVICE = { id: 'device-1', name: 'Phone', role: 'owner' } as never
const TOKEN = 'a'.repeat(64)
const secret = new Uint8Array(randomBytes(32))
const sealKey = sealPublicKey(secret)

/** A host behind a carrier that keeps every byte it passes, as a tunnel could. */
async function start() {
  const seen: Buffer[] = []
  const banners: unknown[] = []
  const host: SocketHost = {
    accept: async (req, res) => {
      if (req.headers.authorization !== `Bearer ${TOKEN}`) {
        res.writeHead(401).end()
        return undefined
      }
      return DEVICE
    },
    invoke: async (_device, request) => ({ ok: true, value: request.args }),
    epoch: 'epoch-1',
    attach: (_sink, req) => void banners.push(req.headers[BANNERS_HEADER]),
    detach: () => {},
    sealed: {
      secret: async () => secret,
      browserOrigins: ['https://app.example'],
      request: async (req, res) => {
        const chunks: Buffer[] = []
        for await (const chunk of req) chunks.push(chunk as Buffer)
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(
          JSON.stringify({
            path: req.url,
            authorization: req.headers.authorization,
            body: String(Buffer.concat(chunks)),
          }),
        )
      },
    },
  }
  const server: Server = createServer((_req, res) => res.writeHead(404).end())
  const sockets = serveSockets(server, host)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  const carrier = createTcp((from) => {
    const to = connect(port, '127.0.0.1')
    from.on('data', (data: Buffer) => seen.push(data))
    to.on('data', (data: Buffer) => seen.push(data))
    from.pipe(to).pipe(from)
    from.on('error', () => to.destroy())
    to.on('error', () => from.destroy())
  })
  await new Promise<void>((resolve) => carrier.listen(0, '127.0.0.1', resolve))
  cleanup.push(async () => {
    sockets.close()
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    carrier.close()
  })
  const url = `http://127.0.0.1:${(carrier.address() as AddressInfo).port}`
  return { url, port, banners, seen: () => Buffer.concat(seen).toString('latin1') }
}

it('carries calls without the carrier seeing the token or the words', async () => {
  const { url, seen } = await start()
  const words = `private words ${'x'.repeat(10_000)}`
  await expect(runtimeInvoke({ kind: 'http', url, token: TOKEN, sealKey }, 'echo', [words])).resolves.toEqual([words])
  expect(seen()).toContain('/sealed')
  expect(seen()).not.toContain(TOKEN)
  expect(seen()).not.toContain('private words')
})

it('lets a desktop say inside the channel that it answers for its banners', async () => {
  const { url, banners } = await start()
  const stop = subscribeRuntime({ kind: 'http', url, token: TOKEN, sealKey }, () => {}, undefined, { banners: true })
  cleanup.push(stop)
  await expect.poll(() => banners).toEqual(['1'])
})

it('carries a file larger than one message both ways', async () => {
  const { url } = await start()
  const file = 'x'.repeat(28_000_000)
  const [back] = (await runtimeInvoke({ kind: 'http', url, token: TOKEN, sealKey }, 'echo', [file])) as [string]
  expect(back === file).toBe(true)
}, 20_000)

/** Asks the host over the channel as a device would, saying it reads `asks`, and gives the frames that answer. */
async function framesFor(url: string, asks: object, words: string) {
  const exchange = sealedDevice(sealKey, nodeSealed.random)
  const frames: { kind: number; payload: Uint8Array }[] = []
  await new Promise<void>((resolve, reject) => {
    let channel: ReturnType<typeof exchange.finish> | undefined
    const say = (value: object) => socket.send(channel!.seal(new TextEncoder().encode(JSON.stringify(value))))
    const socket = nodeSealed.sockets(`${url.replace('http', 'ws')}/sealed`, {
      onopen: () => socket.send(exchange.hello),
      onbytes: (bytes) => {
        if (!channel) {
          channel = exchange.finish(bytes)
          return say({ method: 'GET', path: SOCKET_PATH, headers: { authorization: `Bearer ${TOKEN}` }, ...asks })
        }
        const frame = channel.open(bytes)
        const text = new TextDecoder().decode(frame.payload)
        if (frame.kind === 0 && text.includes('"status":101')) return
        if (frame.kind === 0 && text.includes('"t":"ready"'))
          return say({ t: 'invoke', id: 1, method: 'echo', args: [words] })
        frames.push(frame)
        if (!(frame.kind & SEALED_MORE)) {
          resolve()
          socket.close()
        }
      },
      onclose: () => reject(new Error('Closed')),
    })
  })
  return frames
}

it('sends a long answer in parts to a device that reads them, and whole to one that does not', async () => {
  const { url } = await start()
  // Letters of several bytes, so a part ends inside one.
  const words = 'Pesan panjang – ✓ 你好 '.repeat(20_000)
  await expect(runtimeInvoke({ kind: 'http', url, token: TOKEN, sealKey }, 'echo', [words])).resolves.toEqual([words])

  const parts = await framesFor(url, { inflate: true, parts: true }, words)
  expect(parts.length).toBeGreaterThan(5)
  for (const { kind, payload } of parts) {
    expect(kind & SEALED_DEFLATE).toBeTruthy()
    expect(new DataView(payload.buffer, payload.byteOffset).getUint32(0)).toBeLessThanOrEqual(SEALED_PART_BYTES)
  }
  const older = await framesFor(url, { inflate: true }, words)
  expect(older.map((frame) => frame.kind)).toEqual([SEALED_DEFLATE])
  const oldest = await framesFor(url, {}, words)
  expect(oldest.map((frame) => frame.kind)).toEqual([0])
  const read = (frames: typeof parts) => {
    const join = messageJoiner(10_000_000)
    return frames.map((frame) => join(frame.kind, frame.payload)).at(-1)!
  }
  const whole = new TextDecoder().decode(read(parts))
  expect(whole).toBe(new TextDecoder().decode(read(oldest)))
  expect(whole).toContain(words)
})

it('refuses a message whose parts add up to more than one may hold', () => {
  const part = (bytes: number) => frameBytes(bytes, deflateRawSync(Buffer.alloc(bytes)))
  const join = messageJoiner(10_000)
  expect(join(SEALED_DEFLATE | SEALED_MORE, part(6000))).toBeNull()
  expect(() => join(SEALED_DEFLATE, part(4001))).toThrow('too large')
  const plain = messageJoiner(10_000)
  expect(plain(SEALED_MORE, new Uint8Array(9000))).toBeNull()
  expect(() => plain(SEALED_MORE, new Uint8Array(1025))).toThrow('too large')
  const next = messageJoiner(10_000)
  expect(next(SEALED_MORE, new Uint8Array(9000))).toBeNull()
  expect(next(0, new Uint8Array(1000))).toHaveLength(10_000)
  expect(next(0, new Uint8Array(10_000)), 'the next message starts from nothing').toHaveLength(10_000)
})

it('refuses parts that would hold memory the limit does not count', () => {
  const states = (length: number, holds: number) => frameBytes(length, deflateRawSync(Buffer.alloc(holds)))
  expect(() => messageJoiner(10_000)(SEALED_DEFLATE | SEALED_MORE, states(9000, 0))).toThrow('states')
  expect(() => messageJoiner(10_000)(SEALED_DEFLATE, states(9000, 5000))).toThrow('states')
  expect(() => messageJoiner(10_000)(SEALED_MORE, new Uint8Array(0))).toThrow('too small')
  expect(() => messageJoiner(10_000)(SEALED_DEFLATE | SEALED_MORE, states(1, 1))).toThrow('too small')
})

it('reads nothing more once a part was spoiled on the way, though the rest still arrives', async () => {
  const { url } = await start()
  let received = 0
  let after = 0
  let closing = false
  // Whoever carries it changes one part of the answer, passes on the rest, and is slow to let the connection close.
  const sockets: ByteSocketFactory = (to, handlers) => {
    const socket = nodeSealed.sockets(to, {
      ...handlers,
      onbytes: (bytes) => {
        // The hello, the answer and "ready" come first; the long answer's second part is the one changed.
        if (++received === 5) bytes = bytes.map((byte, at) => (at === 9 ? byte ^ 1 : byte))
        if (closing) after++
        handlers.onbytes(bytes)
      },
    })
    return {
      send: (bytes) => socket.send(bytes),
      close: () => {
        closing = true
        setTimeout(() => socket.close(), 200)
      },
    }
  }
  const messages: string[] = []
  const info = await new Promise<{ code?: string }>((resolve) => {
    const socket = sealedSocketFactory(sealKey, { ...nodeSealed, sockets })(
      `${url.replace('http', 'ws')}${SOCKET_PATH}`,
      { authorization: `Bearer ${TOKEN}` },
      {
        onopen: () => {},
        onmessage: (text) => {
          messages.push(text)
          if (text.includes('"t":"ready"'))
            socket.send(JSON.stringify({ t: 'invoke', id: 1, method: 'echo', args: ['long '.repeat(100_000)] }))
        },
        onclose: resolve,
      },
    )
  })
  expect(info.code).toBe('ESEALED')
  expect(after, 'the rest of the answer did arrive').toBeGreaterThan(1)
  expect(messages.filter((text) => text.includes('long'))).toEqual([])
})

it('carries a request that hands over a token, sealed', async () => {
  const { url, seen } = await start()
  const answer = await sealedRequest(`${url}/renew`, sealKey, nodeSealed, {
    method: 'POST',
    token: TOKEN,
    body: '{"key":"mine"}',
  })
  expect(answer.status).toBe(200)
  expect(JSON.parse(answer.body)).toEqual({
    path: '/renew',
    authorization: `Bearer ${TOKEN}`,
    body: '{"key":"mine"}',
  })
  expect(seen()).not.toContain(TOKEN)
  expect(seen()).not.toContain('mine')
})

it('says nothing to a host that does not hold the key the device knows', async () => {
  const { url } = await start()
  const other = sealPublicKey(new Uint8Array(randomBytes(32)))
  await expect(
    sealedRequest(`${url}/renew`, other, nodeSealed, { method: 'POST', token: TOKEN, timeoutMs: 2000 }),
  ).rejects.toThrow()
})

it('opens a channel for the browser page it knows and for an app, and for no other page', async () => {
  const { port } = await start()
  const answer = (origin?: string) =>
    new Promise<number>((resolve, reject) => {
      const req = httpRequest({
        port,
        path: '/sealed',
        headers: {
          connection: 'Upgrade',
          upgrade: 'websocket',
          'sec-websocket-version': '13',
          'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
          ...(origin ? { origin } : {}),
        },
      })
      req.on('upgrade', (res, socket) => {
        socket.destroy()
        resolve(res.statusCode!)
      })
      req.on('response', (res) => {
        res.resume()
        resolve(res.statusCode!)
      })
      req.on('error', reject)
      req.end()
    })
  expect(await answer('https://app.example')).toBe(101)
  expect(await answer()).toBe(101)
  for (const origin of [
    'https://app.example.evil.test',
    'http://app.example',
    'https://ramu-abc.akalstack.com',
    'null',
  ])
    expect(await answer(origin)).toBe(403)
})

it('refuses a wrong token the way an ordinary socket does, and drops what is not sealed', async () => {
  const { url, port } = await start()
  await expect(
    runtimeInvoke({ kind: 'http', url, token: 'b'.repeat(64), sealKey }, 'echo', [], { timeoutMs: 2000 }),
  ).rejects.toThrow()
  const closed = await new Promise<boolean>((resolve) => {
    const req = httpRequest({
      port,
      path: '/sealed',
      headers: {
        connection: 'Upgrade',
        upgrade: 'websocket',
        'sec-websocket-version': '13',
        'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
      },
    })
    req.on('upgrade', (_res, socket) => {
      socket.on('close', () => resolve(true))
      // A masked text frame: not the hello the host waits for.
      socket.write(Buffer.from([0x81, 0x82, 0, 0, 0, 0, 0x68, 0x69]))
    })
    req.end()
  })
  expect(closed).toBe(true)
})

const random = (bytes: number) => new Uint8Array(randomBytes(bytes))
/** A key of its own for each test: what a device learnt about a host's age is kept by key. */
const newKey = () => {
  const own = random(32)
  return { own, sealKey: sealPublicKey(own) }
}

/** A host from before version 2: it closes on a hello it does not know and names no version in its answers. */
async function olderHost(own: Uint8Array) {
  const asked: { path: string; authorization?: string }[] = []
  const hellos: number[] = []
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1', path: '/sealed' })
  await new Promise((resolve) => wss.once('listening', resolve))
  wss.on('connection', (ws: WebSocket) => {
    let channel: ReturnType<typeof sealedHost>['channel'] | null = null
    ws.on('message', (data: Buffer) => {
      if (!channel) {
        hellos.push(data[0]!)
        if (data.length !== 33 || data[0] !== 1) return ws.terminate()
        const answer = sealedHost(own, data, random)
        channel = answer.channel
        return ws.send(answer.hello)
      }
      const request = JSON.parse(Buffer.from(channel.open(data).payload).toString())
      asked.push({ path: request.path, authorization: request.headers.authorization })
      ws.send(channel.seal(Buffer.from(JSON.stringify({ status: 200, headers: {}, body: '{"old":true}' }))))
      ws.close(1000)
    })
  })
  cleanup.push(
    () => new Promise<void>((resolve) => (wss.clients.forEach((ws) => ws.terminate()), wss.close(() => resolve()))),
  )
  return { url: `http://127.0.0.1:${(wss.address() as AddressInfo).port}`, asked, hellos }
}

/** Byte sockets through someone who closes every connection whose hello is version 2, before the host sees it. */
function cuttingV2(times = Infinity) {
  const tried: number[] = []
  const sockets: ByteSocketFactory = (url, handlers) => {
    const socket = nodeSealed.sockets(url, handlers)
    let first = true
    return {
      close: () => socket.close(),
      send: (bytes) => {
        if (first) tried.push(bytes[0]!)
        if (first && bytes[0] === 2 && times-- > 0) return socket.close()
        first = false
        socket.send(bytes)
      },
    }
  }
  return { device: { ...nodeSealed, sockets }, tried }
}

it('connects to a host from before version 2, only after that host itself showed its age', async () => {
  const { own, sealKey } = newKey()
  const host = await olderHost(own)
  const ask = () => sealedRequest(`${host.url}/renew`, sealKey, nodeSealed, { method: 'POST', token: TOKEN })
  await expect(ask()).resolves.toMatchObject({ status: 200, body: '{"old":true}' })
  // Version 2, then the question that names nobody, then the request.
  expect(host.hellos).toEqual([2, 1, 1])
  expect(host.asked).toEqual([
    { path: '/health', authorization: undefined },
    { path: '/renew', authorization: `Bearer ${TOKEN}` },
  ])
  // It is remembered for a while, so reading from it needs one connection; what hands over a token asks again.
  await sealedRequest(`${host.url}/identity`, sealKey, nodeSealed, { method: 'GET' })
  expect(host.hellos.splice(0)).toEqual([2, 1, 1, 1])
  await ask()
  expect(host.hellos).toEqual([2, 1, 1])
})

it('answers a device from before version 2 as before', async () => {
  const { port } = await start()
  const { default: WebSocket } = await import('ws')
  const ws = new WebSocket(`ws://127.0.0.1:${port}/sealed`)
  const exchange = sealedDevice(sealKey, random, 1)
  const answer = await new Promise<Record<string, unknown>>((resolve, reject) => {
    let channel: ReturnType<typeof exchange.finish> | null = null
    ws.on('open', () => ws.send(exchange.hello))
    ws.on('error', reject)
    ws.on('message', (data: Buffer) => {
      if (channel) return resolve(JSON.parse(Buffer.from(channel.open(data).payload).toString()))
      channel = exchange.finish(data)
      const asked = { method: 'POST', path: '/renew', headers: { authorization: `Bearer ${TOKEN}` }, body: '{}' }
      ws.send(channel.seal(Buffer.from(JSON.stringify(asked))))
    })
  })
  expect(answer).toMatchObject({ status: 200, sealed: 2 })
})

it('cannot be talked down to version 1: the host says it knows better, and no token leaves', async () => {
  const { url, seen } = await start()
  const cut = cuttingV2()
  await expect(sealedRequest(`${url}/renew`, sealKey, cut.device, { method: 'POST', token: TOKEN })).rejects.toThrow(
    /changed or blocked on the way/,
  )
  expect(cut.tried).toEqual([2, 1, 2])
  // A host cut off only for a moment, as while it restarts, is reached in version 2.
  const blink = cuttingV2(1)
  await expect(
    sealedRequest(`${url}/renew`, sealKey, blink.device, { method: 'POST', token: TOKEN }),
  ).resolves.toMatchObject({ status: 200 })
  expect(blink.tried).toEqual([2, 1, 2])
  expect(seen()).not.toContain(TOKEN)
})

it('gives up when someone else answers the question of the host’s age', async () => {
  const { url } = await start()
  const { sealKey: other } = newKey()
  const cut = cuttingV2()
  await expect(sealedRequest(`${url}/renew`, other, cut.device, { method: 'POST', token: TOKEN })).rejects.toThrow()
  expect(cut.tried).toEqual([2, 1])
})

it('moves to version 2 as soon as a host it knew as older was updated', async () => {
  // The same key first on an older host, then on this one.
  const host = await olderHost(secret)
  await sealedRequest(`${host.url}/renew`, sealKey, nodeSealed, { method: 'POST', token: TOKEN })
  expect(host.hellos).toEqual([2, 1, 1])
  const { url } = await start()
  const watched = cuttingV2(0)
  // One answer still arrives in version 1, and it says what the host now speaks.
  await sealedRequest(`${url}/identity`, sealKey, watched.device, { method: 'GET' })
  await sealedRequest(`${url}/identity`, sealKey, watched.device, { method: 'GET' })
  expect(watched.tried).toEqual([1, 2])

  // A socket does not go on in version 1: it ends, and the next one, with its own proof, is in version 2.
  await sealedRequest(`${host.url}/renew`, sealKey, nodeSealed, { method: 'POST', token: TOKEN })
  const connect = () =>
    new Promise<string>((resolve) => {
      const socket = sealedSocketFactory(sealKey, watched.device)(
        `${url}/socket`,
        { Authorization: `Bearer ${TOKEN}` },
        { onopen: () => (resolve('open'), socket.close()), onmessage: () => {}, onclose: () => resolve('closed') },
      )
    })
  watched.tried.length = 0
  expect([await connect(), await connect()]).toEqual(['closed', 'open'])
  expect(watched.tried).toEqual([1, 2])
})

it('drops hellos cut short or oversized, and still serves the next device', async () => {
  const { url, port } = await start()
  const { default: WebSocket } = await import('ws')
  const { hello } = sealedDevice(sealKey, random)
  for (const wrong of [hello.slice(0, 33), hello.slice(0, 1216), new Uint8Array(9000).fill(2), new Uint8Array()]) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/sealed`)
    ws.on('error', () => {})
    let answers = 0
    ws.on('message', () => answers++)
    ws.on('open', () => ws.send(wrong))
    await new Promise((resolve) => ws.on('close', resolve))
    expect(answers).toBe(0)
  }
  await expect(runtimeInvoke({ kind: 'http', url, token: TOKEN, sealKey }, 'echo', ['ok'])).resolves.toEqual(['ok'])
})

it('ends the connection, and nothing else, when the app fails on what arrived', async () => {
  const { url } = await start()
  const info = await new Promise((resolve) => {
    const socket = sealedSocketFactory(sealKey, nodeSealed)(
      `${url}/socket`,
      { Authorization: `Bearer ${TOKEN}` },
      {
        onopen: () => {
          throw new Error('listener bug')
        },
        onmessage: () => {},
        onclose: (closed) => (resolve(closed), socket.close()),
      },
    )
  })
  expect(info).not.toMatchObject({ code: 'ESEALED' })
})
