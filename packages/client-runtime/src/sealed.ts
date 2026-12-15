// The device's end of the sealed channel (`@ramu/shared/sealed`). A platform supplies a socket that carries bytes and
// a secure random source; the socket and the few HTTP requests a device makes then travel inside, and nothing of them,
// the token included, is readable on the way. There is no falling back: a host whose key a device holds is only ever
// spoken to sealed, so whoever carries the connection cannot talk a device out of it.
import { AUTH_SCHEME, MAX_REQUEST_BYTES, PROTOCOL_HEADER, PROTOCOL_VERSION } from '@ramu/contracts'
import { inflateFrame, SEALED_DEFLATE, SEALED_PATH, sealedDevice, type SealedChannel } from '@ramu/shared/sealed'
import type { SocketFactory } from './socket'

/** A WebSocket that carries bytes, as each platform opens one. */
export type ByteSocketFactory = (
  url: string,
  handlers: {
    onopen(): void
    onbytes(bytes: Uint8Array): void
    onclose(info: { status?: number; code?: string }): void
  },
) => { send(bytes: Uint8Array): void; close(): void }

export interface SealedDevice {
  sockets: ByteSocketFactory
  random: (bytes: number) => Uint8Array
}

interface Opening {
  method: 'GET' | 'POST'
  path: string
  headers: Record<string, string>
  body?: string
}

interface Answer {
  status: number
  headers?: Record<string, string>
  body?: string
}

const encode = (text: string) => new TextEncoder().encode(text)
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

/** The host's sealed address and the path asked of it, from any of its addresses. */
function split(url: string): { sealed: string; path: string } {
  const parts = /^(https?|wss?):\/\/([^/?#]+)([^#]*)/.exec(url)
  if (!parts) throw new Error('Invalid host address')
  const [, scheme, host, rest] = parts
  return { sealed: `${scheme!.replace('http', 'ws')}://${host}${SEALED_PATH}`, path: rest || '/' }
}

/** Opens the channel, says `asked`, and hands each frame that answers to `receive`. */
function connect(
  url: string,
  hostKey: string,
  device: SealedDevice,
  asked: Omit<Opening, 'path'>,
  handlers: {
    answer(answer: Answer): void
    frame(kind: number, payload: Uint8Array): void
    closed(info: { status?: number; code?: string }): void
  },
) {
  const { sealed, path } = split(url)
  const exchange = sealedDevice(hostKey, device.random)
  let channel: SealedChannel | null = null
  let answered = false
  let failed: string | undefined
  const socket = device.sockets(sealed, {
    onopen: () => socket.send(exchange.hello),
    onbytes: (bytes) => {
      try {
        if (!channel) {
          channel = exchange.finish(bytes)
          socket.send(channel.seal(encode(JSON.stringify({ ...asked, path, inflate: true }))))
          return
        }
        const { kind, payload } = channel.open(bytes)
        if (answered) handlers.frame(kind, payload)
        else {
          answered = true
          handlers.answer(JSON.parse(decode(payload)) as Answer)
        }
      } catch {
        // Not the host this device knows, or something changed on the way.
        failed = 'ESEALED'
        socket.close()
      }
    },
    onclose: (info) => handlers.closed(failed ? { code: failed } : info),
  })
  return {
    send: (text: string) => {
      if (channel) socket.send(channel.seal(encode(text)))
    },
    close: () => socket.close(),
  }
}

/** The host socket, sealed: what `RuntimeSocket` sends and hears is unchanged. */
export function sealedSocketFactory(hostKey: string, device: SealedDevice): SocketFactory {
  return (url, headers, handlers) => {
    let status: number | undefined
    const socket = connect(
      url,
      hostKey,
      device,
      { method: 'GET', headers: lower(headers) },
      {
        answer: (answer) => {
          if (answer.status === 101) return handlers.onopen()
          status = answer.status
          socket.close()
        },
        frame: (kind, payload) =>
          handlers.onmessage(decode(kind === SEALED_DEFLATE ? inflateFrame(payload, MAX_REQUEST_BYTES) : payload)),
        closed: (info) => handlers.onclose(status ? { status } : info),
      },
    )
    return socket
  }
}

const lower = (headers: Record<string, string>) =>
  Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]))

export interface SealedRequest {
  method: 'GET' | 'POST'
  token?: string
  headers?: Record<string, string>
  body?: string
  signal?: AbortSignal
  timeoutMs?: number
}

/** One request to a host and its answer, such as pairing or renewal, which carry a code or a token. */
export function sealedRequest(
  url: string,
  hostKey: string,
  device: SealedDevice,
  request: SealedRequest,
): Promise<{ status: number; headers: Record<string, string>; body: string }> {
  return new Promise((resolve, reject) => {
    const fail = (message: string) => {
      finish()
      reject(new Error(message))
    }
    const timer = setTimeout(() => fail('The request timed out'), request.timeoutMs ?? 15_000)
    const aborted = () => fail('The request was aborted')
    let done = false
    const finish = () => {
      done = true
      clearTimeout(timer)
      request.signal?.removeEventListener('abort', aborted)
      socket.close()
    }
    const socket = connect(
      url,
      hostKey,
      device,
      {
        method: request.method,
        headers: {
          [PROTOCOL_HEADER]: String(PROTOCOL_VERSION),
          ...(request.token ? { authorization: `${AUTH_SCHEME} ${request.token}` } : {}),
          ...(request.body ? { 'content-type': 'application/json' } : {}),
          ...lower(request.headers ?? {}),
        },
        ...(request.body ? { body: request.body } : {}),
      },
      {
        answer: (answer) => {
          finish()
          resolve({ status: answer.status, headers: answer.headers ?? {}, body: answer.body ?? '' })
        },
        frame: () => {},
        closed: () => {
          if (!done) fail('The host closed the sealed connection')
        },
      },
    )
    request.signal?.addEventListener('abort', aborted)
    if (request.signal?.aborted) aborted()
  })
}
