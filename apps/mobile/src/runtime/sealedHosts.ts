// Which device tokens belong to a host this phone seals to. Every request and socket that carries such a token goes
// inside the sealed channel (`@ramu/client-runtime/sealed`); there is no unsealed second try, so whoever carries the
// connection cannot talk the phone into sending a token in the clear. No React Native in here, so it is unit tested.
import { sealedRequest, sealedSocketFactory, type ByteSocketFactory } from '@ramu/client-runtime/sealed'
import type { SocketFactory } from '@ramu/client-runtime/socket'

type Random = (bytes: number) => Uint8Array

const keys = new Map<string, string>()

/** Call with every token of a sealed host before it is used: a saved one, a paired one, a renewed one. */
export function holdSealKey(token: string, sealKey: string | undefined) {
  if (sealKey) keys.set(token, sealKey)
}

const bytesSocket: ByteSocketFactory = (url, handlers) => {
  const WS = globalThis.WebSocket as unknown as new (
    url: string,
    protocols: string | string[] | null,
    options: { headers: Record<string, string> },
  ) => WebSocket
  const ws = new WS(url, null, { headers: { origin: '' } })
  ws.binaryType = 'arraybuffer'
  ws.onopen = () => handlers.onopen()
  ws.onmessage = (event) => {
    if (typeof event.data !== 'string') handlers.onbytes(new Uint8Array(event.data as ArrayBuffer))
  }
  ws.onerror = () => {}
  ws.onclose = () => handlers.onclose({})
  return { send: (bytes) => ws.send(bytes), close: () => ws.close() }
}

export interface SealedDependencies {
  /** The system's secure random source, or null on a build without one. */
  random(): Promise<Random | null>
  sockets?: ByteSocketFactory
}

export function sealedHosts({ random, sockets = bytesSocket }: SealedDependencies) {
  /** One request inside the channel to `sealKey`'s host, answered like a `fetch`. */
  async function fetchSealed(url: string, sealKey: string, init: RequestInit = {}): Promise<Response> {
    const source = await random()
    if (!source) throw new Error('This app is too old to connect securely. Update Ramu.')
    const { Authorization, ...headers } = (init.headers ?? {}) as Record<string, string>
    const answer = await sealedRequest(
      url,
      sealKey,
      { sockets, random: source },
      {
        method: init.method === 'POST' ? 'POST' : 'GET',
        headers,
        ...(Authorization ? { token: Authorization.replace(/^Bearer /, '') } : {}),
        ...(typeof init.body === 'string' ? { body: init.body } : {}),
        ...(init.signal ? { signal: init.signal } : {}),
      },
    )
    return {
      ok: answer.status >= 200 && answer.status < 300,
      status: answer.status,
      headers: { get: (name: string) => answer.headers[name.toLowerCase()] ?? null },
      json: async () => JSON.parse(answer.body) as unknown,
      text: async () => answer.body,
    } as unknown as Response
  }

  const keyFor = (authorization: string | undefined) =>
    authorization ? keys.get(authorization.replace(/^Bearer /, '')) : undefined

  return {
    fetchSealed,
    /** `plain`, except that a request carrying a sealed host's token travels sealed. */
    fetch:
      (plain: typeof globalThis.fetch): typeof globalThis.fetch =>
      (input, init) => {
        const sealKey = keyFor((init?.headers as Record<string, string> | undefined)?.Authorization)
        return sealKey ? fetchSealed(String(input), sealKey, init) : plain(input, init)
      },
    /** `plain`, except that a socket for a sealed host's token is opened sealed. */
    sockets:
      (plain: SocketFactory): SocketFactory =>
      (url, headers, handlers) => {
        const sealKey = keyFor(headers.Authorization)
        if (!sealKey) return plain(url, headers, handlers)
        let open: ReturnType<SocketFactory> | null = null
        let closed = false
        void random().then((source) => {
          if (closed) return
          if (!source) return handlers.onclose({ code: 'ESEALED' })
          open = sealedSocketFactory(sealKey, { sockets, random: source })(url, headers, handlers)
        })
        return {
          send: (text) => open?.send(text),
          close: () => {
            closed = true
            open?.close()
          },
        }
      },
  }
}
