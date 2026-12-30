import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { connect, createServer as createTcp, type AddressInfo, type Socket } from 'node:net'
import { runtimeInvoke, type RuntimeEndpoint } from '@ramu/client-runtime'
import { sealPublicKey } from '@ramu/shared/sealed'
import type { registerMcpConnectorHandlers } from '../src/ipc/handlers/mcpConnectors'
import { serveSockets } from '../src/remote/socket'

const TOKEN = 'a'.repeat(64)
const listen = (server: Server | ReturnType<typeof createTcp>) =>
  new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)))

/**
 * Another host's handlers called through the client runtime, reached directly or sealed through a carrier that only
 * passes bytes on, as Ramu Link does.
 */
export async function remoteHost(
  route: 'direct' | 'relay',
  handlers: ReturnType<typeof registerMcpConnectorHandlers>,
  cleanup: (() => void | Promise<void>)[],
) {
  const secret = new Uint8Array(randomBytes(32))
  const web = createServer((_request, response) => response.writeHead(404).end())
  const sockets = serveSockets(web, {
    accept: async () => ({ id: 'device-1', name: 'Mac', role: 'owner' }) as never,
    invoke: async (_device, { method, args = [] }) => {
      try {
        const entry = handlers[method]!
        return { ok: true, value: await entry.run(...entry.args.parse(args)) }
      } catch (error) {
        return { ok: false, status: 400, error: (error as Error).message }
      }
    },
    epoch: 'epoch-1',
    attach: () => {},
    detach: () => {},
    sealed: { secret: async () => secret, browserOrigins: [], request: async () => {} },
  })
  const port = await listen(web)
  const links = new Set<Socket>()
  const carrier = createTcp((from) => {
    const to = connect(port, '127.0.0.1')
    links.add(from)
    from.pipe(to).pipe(from)
    from.on('error', () => to.destroy())
    from.on('close', () => to.destroy())
    to.on('error', () => from.destroy())
  })
  const through = await listen(carrier)
  cleanup.push(async () => {
    carrier.close()
    sockets.close()
    web.closeAllConnections()
    web.close()
  })
  const endpoint: RuntimeEndpoint = {
    kind: 'http',
    url: `http://127.0.0.1:${through}`,
    token: TOKEN,
    ...(route === 'relay' ? { sealKey: sealPublicKey(secret) } : {}),
  }
  const call = <T>(method: string, ...args: unknown[]) => runtimeInvoke(endpoint, method, args) as Promise<T>
  return { call, cut: () => links.forEach((link) => link.destroy()) }
}
