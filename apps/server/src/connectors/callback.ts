// The loopback callback a connector's sign-in returns to: listening on this computer only while one sign-in is open, so
// the service redirects the person's browser back to Ramu with the code, which never passes through a connector.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { CONNECTOR_CALLBACK_PORT } from '@ramu/shared/connectors'

export interface CallbackListener {
  redirectUri: string
  /** The sign-in's `state`. Until it is set, and for any other state, a request is answered and ignored. */
  expect(state: string): void
  /** Resolves with the state and code the browser came back with. */
  received: Promise<{ state: string; code: string }>
  stop(): void
}

export function listenForCallback(
  options: { port?: number; timeoutMs?: number; service?: string } = {},
): Promise<CallbackListener> {
  const port = options.port ?? CONNECTOR_CALLBACK_PORT
  let redirectUri = `http://localhost:${port}/plugin/callback`
  return new Promise((ready, refuse) => {
    let finish: (value: { state: string; code: string }) => void = () => {}
    let fail: (error: Error) => void = () => {}
    const received = new Promise<{ state: string; code: string }>((resolve, reject) => {
      finish = resolve
      fail = reject
    })
    void received.catch(() => {})
    let expected: string | null = null
    const server: Server = createServer((req, res) => {
      const at = new URL(req.url ?? '/', redirectUri)
      if (at.pathname !== '/plugin/callback') return void res.writeHead(404).end()
      const code = at.searchParams.get('code')
      const state = at.searchParams.get('state')
      // Any page in the person's browser can reach this address; only the service, which got the state, may end the
      // sign-in, so a request without it can neither finish nor cancel it.
      if (expected === null || state !== expected)
        return void res
          .writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
          .end('This sign-in was not started here.')
      if (!code) {
        const reason = at.searchParams.get('error_description') ?? at.searchParams.get('error') ?? 'No code came back.'
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end(`The sign-in did not finish: ${reason}`)
        fail(new Error(`The sign-in did not finish: ${reason.slice(0, 200)}`))
        server.close()
        return
      }
      res
        .writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
        .end(`Signed in${options.service ? ` to ${options.service}` : ''}. You can close this tab and return to Ramu.`)
      finish({ state, code })
      server.close()
    })
    const timer = setTimeout(
      () => {
        server.close()
        fail(new Error('The sign-in timed out. Start it again.'))
      },
      options.timeoutMs ?? 10 * 60_000,
    )
    timer.unref()
    void received.finally(() => clearTimeout(timer)).catch(() => {})
    server.once('error', () =>
      refuse(new Error(`Port ${port} on this computer is in use, and the sign-in's callback needs it.`)),
    )
    server.listen(port, 'localhost', () => {
      redirectUri = `http://localhost:${(server.address() as AddressInfo).port}/plugin/callback`
      ready({
        redirectUri,
        expect: (state) => {
          expected = state
        },
        received,
        stop: () => {
          server.close()
          fail(new Error('Cancelled.'))
        },
      })
    })
  })
}
