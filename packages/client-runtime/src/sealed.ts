// The device's end of the sealed channel (`@ramu/shared/sealed`). A platform supplies a socket that carries bytes and
// a secure random source; the socket and the few HTTP requests a device makes then travel inside, and nothing of them,
// the token included, is readable on the way. There is no falling back: a host whose key a device holds is only ever
// spoken to sealed, so whoever carries the connection cannot talk a device out of it.
//
// Nor out of version 2, which a host from before it closes the connection on, as anyone in between could. So a device
// whose version 2 was cut off asks the host itself, in a version 1 channel that carries nothing private: only the holder
// of the host's key can answer, and every host that speaks version 2 says so in its answers. Version 1 is used only
// after a host's own answer did not.
import {
  AUTH_SCHEME,
  MAX_REQUEST_BYTES,
  PAIR_NEEDS_LINK_MESSAGE,
  PROTOCOL_HEADER,
  PROTOCOL_VERSION,
  type HealthResponse,
} from '@ramu/contracts'
import {
  isSealKey,
  messageJoiner,
  onOwnNetwork,
  SEALED_PATH,
  sealedDevice,
  type SealedChannel,
  type SealedVersion,
} from '@ramu/shared/sealed'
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
  /** The newest version the host speaks; absent from a host that knows only version 1. */
  sealed?: number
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

interface Handlers {
  answer(answer: Answer): void
  frame(kind: number, payload: Uint8Array): void
  /** `cut`: the connection opened and ended before the host answered the hello. */
  closed(info: { status?: number; code?: string }, cut: boolean): void
}

/** Opens one channel in one version, says `asked`, and hands each frame that answers to `receive`. */
function open(
  sealed: string,
  hostKey: string,
  device: SealedDevice,
  version: SealedVersion,
  asked: Opening,
  handlers: Handlers,
) {
  const exchange = sealedDevice(hostKey, device.random, version)
  let channel: SealedChannel | null = null
  let opened = false
  let answered = false
  let failed: string | undefined
  /** Set once this side ends the connection. A phone still hands over what arrives until the close is through. */
  let over = false
  const end = () => {
    over = true
    socket.close()
  }
  const socket = device.sockets(sealed, {
    onopen: () => {
      opened = true
      socket.send(exchange.hello)
    },
    onbytes: (bytes) => {
      if (over) return
      let frame: { kind: number; payload: Uint8Array }
      let answer: Answer | null = null
      try {
        if (!channel) {
          channel = exchange.finish(bytes)
          socket.send(channel.seal(encode(JSON.stringify({ ...asked, inflate: true, parts: true }))))
          return
        }
        frame = channel.open(bytes)
        if (!answered) answer = JSON.parse(decode(frame.payload)) as Answer
      } catch {
        // Not the host this device knows, or something changed on the way.
        failed = 'ESEALED'
        end()
        return
      }
      try {
        if (!answer) return handlers.frame(frame.kind, frame.payload)
        answered = true
        handlers.answer(answer)
      } catch {
        // The app failed on a frame: this connection ends, as any lost one does, and nothing calls it tampering.
        end()
      }
    },
    onclose: (info) => handlers.closed(failed ? { code: failed } : info, opened && !channel && !failed),
  })
  return {
    send: (text: string) => {
      if (channel) socket.send(channel.seal(encode(text)))
    },
    close: end,
  }
}

/** How long a host that proved it knows only version 1 is read from in it straight away. */
const OLDER_HOST_MS = 10 * 60_000
/** Those hosts by key, with when they last proved it. A restart of this app asks again. */
const olderHosts = new Map<string, number>()

const speaksV2 = (answer: Answer) => typeof answer.sealed === 'number' && answer.sealed >= 2

/** `open` in the version the host speaks: version 2, unless the host itself showed it knows only version 1. */
function connect(
  url: string,
  hostKey: string,
  device: SealedDevice,
  asked: Omit<Opening, 'path'>,
  handlers: {
    answer: Handlers['answer']
    frame: Handlers['frame']
    closed(info: Parameters<Handlers['closed']>[0]): void
  },
) {
  const { sealed, path } = split(url)
  let current: ReturnType<typeof open> | null = null
  let ended = false
  /** Each try replaces the one before; what a replaced one still says is ignored. */
  const start = (version: SealedVersion, asking: Opening, steps: Handlers) => {
    if (ended) return
    let mine: ReturnType<typeof open> | null = null
    const live = () => !mine || current === mine
    mine = open(sealed, hostKey, device, version, asking, {
      answer: (answer) => live() && steps.answer(answer),
      frame: (kind, payload) => live() && steps.frame(kind, payload),
      closed: (info, cut) => live() && steps.closed(info, cut),
    })
    current = mine
  }
  const finish = (info: { status?: number; code?: string }) => {
    ended = true
    handlers.closed(info)
  }
  const v2 = (mayAsk: boolean) =>
    start(
      2,
      { ...asked, path },
      {
        ...handlers,
        closed: (info, cut) => {
          if (!cut || ended) finish(info)
          else if (mayAsk) ask()
          // The host speaks version 2, yet it never gets through: something on the way stops it.
          else finish({ code: 'ESEALED' })
        },
      },
    )
  const ask = () =>
    start(
      1,
      { method: 'GET', path: '/health', headers: {} },
      {
        answer: (answer) => {
          const before = current
          if (speaksV2(answer)) v2(false)
          else {
            olderHosts.set(hostKey, Date.now())
            v1()
          }
          before?.close()
        },
        frame: () => {},
        closed: finish,
      },
    )
  const v1 = () =>
    start(
      1,
      { ...asked, path },
      {
        ...handlers,
        answer: (answer) => {
          if (speaksV2(answer)) olderHosts.delete(hostKey)
          if (!speaksV2(answer) || answer.status !== 101) return handlers.answer(answer)
          // The host was updated since it showed its age, and a socket would go on in version 1: it ends here, and the
          // caller connects again, with a fresh proof of its device key.
          const before = current
          current = null
          before?.close()
          finish({})
        },
        closed: finish,
      },
    )
  // A change hands over a code or a new token, so the host's age is asked again each time.
  const older = asked.method === 'GET' && Date.now() - (olderHosts.get(hostKey) ?? -Infinity) < OLDER_HOST_MS
  if (older) v1()
  else v2(true)
  return {
    send: (text: string) => current?.send(text),
    close: () => {
      ended = true
      current?.close()
    },
  }
}

/** The host socket, sealed: what `RuntimeSocket` sends and hears is unchanged. */
export function sealedSocketFactory(hostKey: string, device: SealedDevice): SocketFactory {
  return (url, headers, handlers) => {
    let status: number | undefined
    const join = messageJoiner(MAX_REQUEST_BYTES)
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
        frame: (kind, payload) => {
          let text: string | null
          try {
            const message = join(kind, payload)
            text = message && decode(message)
          } catch {
            return socket.close()
          }
          if (text !== null) handlers.onmessage(text)
        },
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

type Get = (url: string, init: { signal: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }>

/**
 * What a host's health says about sealing at this address; nothing from a host older than it, which says neither. No
 * answer, or one that cannot be read, is an error: it is not an older host's word.
 */
export async function hostSealing(address: string, get: Get, timeoutMs = 8000): Promise<Partial<HealthResponse>> {
  const response = await get(`${address.replace(/\/+$/, '')}/health`, { signal: AbortSignal.timeout(timeoutMs) })
  const health = (response.ok ? await response.json().catch(() => null) : null) as Partial<HealthResponse> | null
  if (!health || typeof health !== 'object') throw new Error('No Ramu host answers at this address')
  return {
    ...(isSealKey(health.sealKey) ? { sealKey: health.sealKey } : {}),
    ...(health.sealedOnly === true ? { sealedOnly: true } : {}),
  }
}

/**
 * The key to seal a typed code to, asked before the code is sent. On the person's own network the host's word is
 * taken, so nobody listening there reads the code or the token; someone who can change traffic there at that moment
 * could still pose as the host, which a link or QR code rules out. Anywhere else the answer could be a tunnel's own, so
 * it is not even asked, and the code is not sent. Undefined on the own network means a host too old to tell its key.
 */
export async function typedCodeKey(address: string, get: Get): Promise<string | undefined> {
  if (!onOwnNetwork(address)) throw new Error(PAIR_NEEDS_LINK_MESSAGE)
  const { sealKey, sealedOnly } = await hostSealing(address, get)
  if (!sealKey && sealedOnly) throw new Error(PAIR_NEEDS_LINK_MESSAGE)
  return sealKey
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
        closed: ({ code }) => {
          if (done) return
          fail(
            code === 'ESEALED'
              ? 'The encrypted connection to the host was changed or blocked on the way. Try another network.'
              : 'The host closed the sealed connection',
          )
        },
      },
    )
    request.signal?.addEventListener('abort', aborted)
    if (request.signal?.aborted) aborted()
  })
}
