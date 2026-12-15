import { randomBytes } from 'node:crypto'
import { createServer, request as httpRequest, type Server } from 'node:http'
import { connect, createServer as createTcp, type AddressInfo } from 'node:net'
import { afterEach, expect, it } from 'vitest'
import { closeHostSockets, nodeSealed, runtimeInvoke, sealedRequest } from '@ramu/client-runtime'
import { sealPublicKey } from '@ramu/shared/sealed'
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
    attach: () => {},
    detach: () => {},
    sealed: {
      secret: async () => secret,
      request: async (req, res) => {
        const chunks: Buffer[] = []
        for await (const chunk of req) chunks.push(chunk as Buffer)
        res
          .writeHead(200, { 'Content-Type': 'application/json' })
          .end(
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
  return { url, port, seen: () => Buffer.concat(seen).toString('latin1') }
}

it('carries calls without the carrier seeing the token or the words', async () => {
  const { url, seen } = await start()
  const words = `private words ${'x'.repeat(10_000)}`
  await expect(runtimeInvoke({ kind: 'http', url, token: TOKEN, sealKey }, 'echo', [words])).resolves.toEqual([words])
  expect(seen()).toContain('/sealed')
  expect(seen()).not.toContain(TOKEN)
  expect(seen()).not.toContain('private words')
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
