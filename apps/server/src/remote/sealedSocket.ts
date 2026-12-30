// The host's end of the sealed channel (`@ramu/shared/sealed`). What a device says inside it, its headers included, is
// handed to the same authentication and routes as an ordinary request, so this adds a wrapping and no second API.
import { EventEmitter } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import { Readable } from 'node:stream'
import { randomBytes } from 'node:crypto'
import { deflateRawSync } from 'node:zlib'
import { WebSocketServer, type WebSocket } from 'ws'
import { z } from 'zod'
import { BANNERS_HEADER, MAX_REQUEST_BYTES, PROTOCOL_HEADER, RESUME_HEADER, SOCKET_PATH } from '@ramu/contracts'
import { PROOF_HEADER } from '@ramu/shared/deviceProof'
import {
  frameBytes,
  SEALED_DEFLATE,
  SEALED_MORE,
  SEALED_PART_BYTES,
  SEALED_VERSION,
  sealedHost,
  type SealedChannel,
} from '@ramu/shared/sealed'

/** A hello and the first words after it; nobody has proved anything yet, so nothing larger is read. */
const OPENING_BYTES = 8192
const OPENING_MS = 10_000
const MAX_OPENING = 64
/** Smaller answers and events cost more to compress than they save. */
const DEFLATE_FROM = 4096

/** The headers a device may name from inside; where it came from is the carrier's to say, never its own. */
const INNER_HEADERS = [
  'authorization',
  'content-type',
  PROTOCOL_HEADER,
  PROOF_HEADER,
  RESUME_HEADER,
  BANNERS_HEADER,
  'x-ramu-presence-port',
]

const opening = z.object({
  /** `GET` with `SOCKET_PATH` opens the socket; anything else is one request and its answer. */
  method: z.enum(['GET', 'POST']),
  path: z.string().startsWith('/').max(2048),
  headers: z.record(z.string(), z.string().max(2048)),
  body: z.string().max(OPENING_BYTES).optional(),
  /** The device can read compressed frames. */
  inflate: z.boolean().optional(),
  /** The device puts a long message back together from several frames. */
  parts: z.boolean().optional(),
})

/** What the authentication and routes write their answer to, kept to be sealed. */
class RecordedResponse extends EventEmitter {
  statusCode = 200
  headersSent = false
  body = ''
  readonly headers: Record<string, string> = {}
  private done!: () => void
  readonly finished = new Promise<void>((resolve) => (this.done = resolve))

  setHeader(name: string, value: string | number) {
    this.headers[name.toLowerCase()] = String(value)
    return this
  }

  writeHead(status: number, headers: Record<string, string | number> = {}) {
    this.statusCode = status
    for (const [name, value] of Object.entries(headers)) this.setHeader(name, value)
    this.headersSent = true
    return this
  }

  end(body?: string | Buffer) {
    if (body) this.body += body.toString()
    this.headersSent = true
    this.done()
    this.emit('close')
    return this
  }
}

/** The parts of a WebSocket the socket server uses, over frames sealed both ways. */
class SealedSocket extends EventEmitter {
  readonly OPEN = 1
  readonly CLOSING = 2
  readonly CLOSED = 3

  constructor(
    private ws: WebSocket,
    private channel: SealedChannel,
    private reads: { inflate: boolean; parts: boolean },
  ) {
    super()
    ws.on('message', (data: Buffer) => {
      let text: Uint8Array
      try {
        text = channel.open(data).payload
      } catch {
        // Changed, replayed or out of order: nothing after it can be trusted.
        ws.terminate()
        return
      }
      this.emit('message', Buffer.from(text), false)
    })
    ws.on('pong', () => this.emit('pong'))
    ws.on('close', (code, reason) => this.emit('close', code, reason))
    ws.on('error', (error) => this.emit('error', error))
  }

  get readyState() {
    return this.ws.readyState
  }

  get bufferedAmount() {
    return this.ws.bufferedAmount
  }

  send(text: string, sent?: () => void) {
    const bytes = Buffer.from(text)
    // One after the other, so nothing else of this connection comes between the parts of a message.
    const size = this.reads.parts ? SEALED_PART_BYTES : bytes.length
    let at = 0
    for (; bytes.length - at > size; at += size) this.ws.send(this.frame(bytes.subarray(at, at + size), SEALED_MORE))
    this.ws.send(this.frame(bytes.subarray(at), 0), sent)
  }

  private frame(bytes: Buffer, more: number): Uint8Array {
    return this.reads.inflate && bytes.length >= DEFLATE_FROM
      ? this.channel.seal(frameBytes(bytes.length, deflateRawSync(bytes, { level: 1 })), SEALED_DEFLATE | more)
      : this.channel.seal(bytes, more)
  }

  ping() {
    this.ws.ping()
  }

  terminate() {
    this.ws.terminate()
  }

  close(code?: number, reason?: string) {
    this.ws.close(code, reason)
  }
}

export interface SealedHost {
  /** The host's sealing secret. */
  secret(): Promise<Uint8Array>
  /** Answers one request that arrived sealed. */
  request(req: IncomingMessage, res: ServerResponse): Promise<void>
  /** The browser pages that may open a channel. A page anywhere else is refused before it says anything. */
  browserOrigins?: readonly string[]
}

export interface SealedRoutes {
  /** Authenticates a socket upgrade and takes the socket, or answers on `res` why not. */
  socket(req: IncomingMessage, res: ServerResponse, ws: () => WebSocket): Promise<void>
}

/** The request as the routes read it: the device's own headers, from where the carrier says it came. */
function innerRequest(outer: IncomingMessage, asked: z.infer<typeof opening>): IncomingMessage {
  const headers = { ...outer.headers }
  for (const name of INNER_HEADERS) delete headers[name]
  delete headers.origin
  for (const [name, value] of Object.entries(asked.headers))
    if (INNER_HEADERS.includes(name.toLowerCase())) headers[name.toLowerCase()] = value
  const { remoteAddress, localAddress } = outer.socket
  return Object.assign(Readable.from(asked.body ? [Buffer.from(asked.body)] : []), {
    method: asked.method,
    url: asked.path,
    headers,
    socket: { remoteAddress, localAddress, encrypted: true, sealed: true },
  }) as unknown as IncomingMessage
}

/** Takes `SEALED_PATH` upgrades. */
export function sealedUpgrades(host: SealedHost, routes: SealedRoutes, log: (message: string) => void) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_REQUEST_BYTES + 64, perMessageDeflate: false })
  let pending = 0

  function open(ws: WebSocket, req: IncomingMessage) {
    const limit = (bytes: number) => {
      const receiver = (ws as unknown as { _receiver?: { _maxPayload: number } })._receiver
      if (receiver) receiver._maxPayload = bytes
    }
    limit(OPENING_BYTES)
    pending++
    let waiting = true
    const settle = () => {
      if (!waiting) return
      waiting = false
      pending--
      clearTimeout(timer)
      ws.off('message', first)
    }
    const timer = setTimeout(() => ws.terminate(), OPENING_MS)
    timer.unref()
    ws.on('error', () => ws.terminate())
    ws.once('close', settle)

    let channel: SealedChannel | null = null
    let greeted = false
    const first = (data: Buffer, binary: boolean) =>
      void (async () => {
        if (!binary) throw new Error('Not sealed')
        if (!channel) {
          // One hello: a second one while the first is answered would replace its keys.
          if (greeted) throw new Error('Not sealed')
          greeted = true
          const answer = sealedHost(await host.secret(), data, (bytes) => new Uint8Array(randomBytes(bytes)))
          channel = answer.channel
          ws.send(answer.hello)
          return
        }
        const asked = opening.parse(JSON.parse(Buffer.from(channel.open(data).payload).toString()))
        settle()
        const inner = innerRequest(req, asked)
        const res = new RecordedResponse()
        // The version this host speaks goes with every answer. Nobody in between can change or remove it, so a device
        // that had to try version 1 learns here whether the host is older or something on the way cut version 2 off.
        const answer = (value: object) =>
          ws.send(channel!.seal(Buffer.from(JSON.stringify({ ...value, sealed: SEALED_VERSION }))))
        const refuse = () => {
          answer({ status: res.statusCode, headers: res.headers, body: res.body })
          ws.close(1000)
        }
        if (asked.method === 'GET' && asked.path.split('?')[0] === SOCKET_PATH) {
          await routes.socket(inner, res as unknown as ServerResponse, () => {
            limit(MAX_REQUEST_BYTES + 64)
            answer({ status: 101 })
            return new SealedSocket(ws, channel!, {
              inflate: asked.inflate === true,
              parts: asked.parts === true,
            }) as unknown as WebSocket
          })
          if (res.headersSent) refuse()
          return
        }
        await host.request(inner, res as unknown as ServerResponse)
        await res.finished
        refuse()
      })().catch((error: unknown) => {
        log(`A sealed connection was refused: ${error instanceof Error ? error.message : String(error)}`)
        ws.terminate()
      })
    ws.on('message', first)
  }

  return {
    upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
      // Only a browser names an origin, and always the true one; Ramu’s apps send none, or an empty one.
      const { origin } = req.headers
      if (origin && !host.browserOrigins?.includes(origin)) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
        return
      }
      if (pending >= MAX_OPENING) {
        socket.destroy()
        return
      }
      wss.handleUpgrade(req, socket, head, (ws) => open(ws, req))
    },
  }
}
