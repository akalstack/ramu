import { performance } from 'node:perf_hooks'
import { ServerResponse, type IncomingMessage, type Server } from 'node:http'
import type { Socket } from 'node:net'
import { randomBytes } from 'node:crypto'
import { WebSocketServer, type WebSocket } from 'ws'
import {
  decodeSocketFrame,
  encodeSocketFrame,
  MAX_ANSWER_CHARS,
  MAX_CALL_CHARS,
  MAX_REQUEST_BYTES,
  socketPart,
  SocketParts,
  MAX_SOCKET_CALLS,
  PROTOCOL_VERSION,
  RESUME_HEADER,
  SOCKET_EVENT_KEYS,
  SOCKET_PATH,
  TERMINAL_FLOW_WINDOW,
  type InvokeRequest,
  type SocketServerFrame,
} from '@ramu/contracts'
import { OutputWindow } from '@ramu/shared/sync/streamSync'
import type { DeviceInfo } from './devices'
import type { StreamedText } from './eventStream'
import { sealedUpgrades, type SealedHost } from './sealedSocket'
import { SEALED_PATH } from '@ramu/shared/sealed'

/** What the event broadcast needs from a connected client; an SSE response and a WebSocket both fit. */
export interface EventSink {
  write(chunk: string): boolean
  /** Writes `later`, the event with its large content left out, for a client that asked for that, else `chunk`. */
  writeLater?(chunk: string, later: string): boolean
  /** Writes a streamed reply's update as only what it added when this client has the text before it, else `chunk`. */
  writeStreamed?(chunk: string, streamed: StreamedText): boolean
  readonly writableLength: number
  readonly destroyed: boolean
  destroy(): void
  end(): void
}

export type SocketInvokeResult =
  { ok: true; value: unknown; after?: () => void } | { ok: false; status: number; error: string; code?: string }

export interface SocketHost {
  /** The same authentication every remote request gets. `undefined` means it already answered the upgrade. */
  accept(req: IncomingMessage, res: ServerResponse): Promise<DeviceInfo | null | undefined>
  /** Runs one call exactly as `POST /invoke` would for this device. Must not throw. */
  invoke(device: DeviceInfo | undefined, request: InvokeRequest, req: IncomingMessage): Promise<SocketInvokeResult>
  /** Identifies this server run, so a client that sees it change knows every cursor it held is void. */
  epoch: string
  /** Registers the client for broadcast events (and presence, revocation) until `close`. */
  attach(sink: EventSink, req: IncomingMessage, device: DeviceInfo | undefined): void
  detach(sink: EventSink): void
  /** The client's connection closed. It is kept for a return, which calls `attach` again, or `detach` when it stays away. */
  away?(sink: EventSink): void
  /** Also takes connections sealed to this host's key. */
  sealed?: SealedHost
}

export interface SocketOptions {
  /** How often an idle connection is probed; a peer that never answers is dropped after one more interval. */
  heartbeatMs?: number
  /** Calls one connection may have running at once; more are refused rather than queued without bound. */
  maxInFlight?: number
  /**
   * Unsent event bytes at which a client is behind. One that can catch up stops receiving events until it has read what
   * is queued, then is told to fetch what it missed; any other is disconnected, as slow event streams are.
   */
  maxBuffered?: number
  /** Notes a connection the host ended and why, for the service log. */
  log?: (message: string) => void
  /** Called as each call starts; the returned function as it ends. */
  track?: (method: string) => () => void
  /**
   * Told how long a call kept the service from doing anything else, in milliseconds: the part of it that ran before it
   * first waited, and writing out its answer. That is what makes every other window wait.
   */
  held?: (what: string, ms: number) => void
  /** How long a dropped connection's events are kept for it to come back and take them. */
  resumeGraceMs?: number
  /** The most recent events kept per connection for a replay, in count and in bytes. */
  resumeEvents?: number
  resumeBytes?: number
}

/**
 * Events that ask the client to do something and wait for its answer (a native dialog, a browser operation). Kept for
 * a client that is not there, they would only time out; refusing them at once lets the host say nobody is connected.
 */
const NEEDS_LIVE_CLIENT = /^\{"channel":"(?:host:request|browser:operation)"/
/** Terminal output recovers from the terminal's own cursor after any reconnect, so it is never kept for a replay. */
const TERMINAL_STREAM = /^\{"channel":"term:(?:data|behind)"/

/** What a client's filter reads from a keyed event: the resource it belongs to and, for a thread's event, its kind. */
interface EventRouting {
  key: string
  kind: string
}

const ROUTING_HEAD =
  /^\{"channel":"(?:[^"\\]|\\.)*","payload":\{"(sessionId|id)":"([^"\\]*)",(?:"event":\{"kind":"([^"\\]*)")?/
let lastParsed: { json: string; field: string; routing: EventRouting | null } | undefined

/**
 * An event's resource and kind, read from the front of its text when it is written as the host writes it (the resource
 * first, then the event with its kind first), and otherwise from the whole of it. Each filtering client asks about the
 * same event in turn, and parsing it whole for every phone made a tool's megabyte of output cost a parse per client,
 * so the last whole parse is kept.
 */
function eventRouting(json: string, field: string): EventRouting | null {
  const head = ROUTING_HEAD.exec(json)
  if (head && head[1] === field && head[3] !== undefined) return { key: head[2]!, kind: head[3] }
  if (lastParsed?.field === field && lastParsed.json === json) return lastParsed.routing
  let routing: EventRouting | null
  try {
    const event = JSON.parse(json) as { payload?: Record<string, unknown> & { event?: { kind?: unknown } } }
    routing = { key: String(event.payload?.[field]), kind: String(event.payload?.event?.kind) }
  } catch {
    routing = null
  }
  lastParsed = { json, field, routing }
  return routing
}

/**
 * One client's place on the event stream, kept across a short loss of its connection. Its events are numbered and the
 * latest are held, so a client that returns within the grace period names the last one it received and is sent the
 * rest, in order, instead of reading everything again. While it is away it stays attached to the host, so every event
 * meant for it (broadcast, or sent to that device or desktop alone) still reaches the same filters.
 */
interface Seat {
  id: string
  /** Who may take the seat back: the paired device, or the desktop client on this computer. */
  owner: string
  ws: WebSocket | null
  next: number
  recent: { n: number; json: string }[]
  recentBytes: number
  timer?: ReturnType<typeof setTimeout>
  /** Nothing more is delivered or kept: the grace period ended, the host closed it, or it was taken over. */
  gone: boolean
  /** The host ended this connection itself (a revoked device, a reader too slow); it is not kept for a return. */
  ended: boolean
  /** A returning client takes the seat with its new connection and is sent what followed event `last`. */
  take(ws: WebSocket, req: IncomingMessage, device: DeviceInfo | undefined, last: number): void
  leave(): void
}

/**
 * Serves `SOCKET_PATH` as a WebSocket carrying the same calls and events as `POST /invoke` and `GET /events`. The
 * upgrade is authenticated with the Authorization header before it is accepted, so no credential is ever in a URL and
 * an unauthenticated peer never gets a socket. Every call goes through `host.invoke`: this adds a transport, not a
 * second API.
 */
export function serveSockets(server: Server, host: SocketHost, options: SocketOptions = {}) {
  const heartbeatMs = options.heartbeatMs ?? 30_000
  const maxInFlight = options.maxInFlight ?? MAX_SOCKET_CALLS
  const maxBuffered = options.maxBuffered ?? 8 * 1024 * 1024
  const log = options.log ?? (() => {})
  const track = options.track ?? (() => () => {})
  const tookLoop = options.held ?? (() => {})
  const resumeGraceMs = options.resumeGraceMs ?? 45_000
  const resumeEvents = options.resumeEvents ?? 1000
  const resumeBytes = options.resumeBytes ?? 512 * 1024
  const seats = new Map<string, Seat>()
  // Transcripts and lists are repetitive JSON, and a phone or tunnel pays for every byte. Small frames (tokens, acks)
  // skip the deflate, and no shared context means an idle connection holds no compression memory.
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_REQUEST_BYTES,
    perMessageDeflate: {
      threshold: 4096,
      serverNoContextTakeover: true,
      clientNoContextTakeover: true,
      zlibDeflateOptions: { level: 1 },
    },
  })
  const open = new Set<WebSocket>()

  // The same authentication and seats for a socket that arrives sealed.
  const sealed =
    host.sealed &&
    sealedUpgrades(
      host.sealed,
      {
        async socket(req, res, ws) {
          const device = await host.accept(req, res)
          if (device !== undefined) arrive(ws(), req, device ?? undefined)
        },
      },
      log,
    )

  server.on('upgrade', (req, socket, head) => {
    // A reachability probe may cancel while authentication is still pending, before ws owns the connection.
    socket.on('error', () => socket.destroy())
    const path = (req.url ?? '/').split('?')[0]
    if (path === SEALED_PATH && sealed) {
      sealed.upgrade(req, socket, head)
      return
    }
    if (path !== SOCKET_PATH) {
      socket.destroy()
      return
    }
    // A response bound to the upgrade's socket lets the ordinary authentication answer 401/429 itself.
    const res = new ServerResponse(req)
    res.on('error', () => socket.destroy())
    res.assignSocket(socket as Socket)
    // A refusal ends the connection once it is written; an upgrade request has no further use for the socket.
    res.once('finish', () => socket.end())
    void host
      .accept(req, res)
      .then((device) => {
        if (device === undefined) return
        res.removeAllListeners('finish')
        res.detachSocket(socket as Socket)
        wss.handleUpgrade(req, socket, head, (ws) => arrive(ws, req, device ?? undefined))
      })
      .catch(() => socket.destroy())
  })

  /** A connection arrives: it takes back the seat it names when that can still be replayed, else it gets a new one. */
  const arrive = (ws: WebSocket, req: IncomingMessage, device: DeviceInfo | undefined) => {
    // A client that already has an event stream asks for calls only, so nothing is delivered twice.
    // A paired host only makes calls; it never receives this host's events, whatever it asks for.
    const callsOnly =
      device?.kind === 'host' || new URL(req.url ?? '/', 'http://host').searchParams.get('events') === 'none'
    const header = callsOnly ? undefined : req.headers[RESUME_HEADER]
    const asked = typeof header === 'string' ? /^([a-f0-9]{32}):(\d{1,15})$/.exec(header) : null
    const owner = device ? `device:${device.id}` : `local:${String(req.headers['x-ramu-desktop-client'] ?? '')}`
    const seat = asked ? seats.get(asked[1]!) : undefined
    if (seat && asked && seat.owner === owner && !seat.gone) {
      const last = Number(asked[2])
      // Everything after the last event the client holds must still be here, or it has to read again anyway.
      const newest = seat.next - 1
      const replayable = last === newest || (last < newest && seat.recent.length > 0 && seat.recent[0]!.n <= last + 1)
      if (replayable) return seat.take(ws, req, device, last)
      seat.leave()
    }
    connect(ws, req, device, callsOnly, typeof header === 'string' ? owner : null)
  }

  const connect = (
    first: WebSocket,
    firstReq: IncomingMessage,
    device: DeviceInfo | undefined,
    callsOnly: boolean,
    /** Who may take this connection's seat back; null for a client that does not ask for replays. */
    owner: string | null,
  ) => {
    // Until a client subscribes it receives every event, as an SSE client does. A subscription narrows delivery to the
    // listed channels, and for resource channels to the listed ids; it is replaced whole by the next one.
    let filter: {
      channels: Set<string> | null
      keys: Map<string, Set<string>>
      skip: Map<string, Set<string>>
    } | null = null
    // The channel is read from the front of the event text, so an unwanted or unkeyed event is never fully parsed; only
    // a keyed channel the client narrowed to particular ids, or whose event kinds it skips, is.
    const wanted = (json: string) => {
      if (!filter) return true
      const channel = /^\{"channel":"((?:[^"\\]|\\.)*)"/.exec(json)?.[1]
      if (channel === undefined || (filter.channels && !filter.channels.has(channel))) return false
      const keys = filter.keys.get(channel)
      const skip = filter.skip.get(channel)
      const field = SOCKET_EVENT_KEYS[channel]
      if ((!keys && !skip) || !field) return true
      const event = eventRouting(json, field)
      if (!event) return false
      // A resource the client named is delivered in full; any other loses the kinds it asked to skip, or all of it
      // when it named resources and skipped nothing.
      if (keys?.has(event.key)) return true
      if (skip) return !skip.has(event.kind)
      return !keys
    }
    // With flow control on, terminal output the client has not acknowledged is bounded: past the window further chunks are
    // withheld, and one `term:behind` tells the client to fetch the gap from the terminal's own cursor once it has caught up.
    let flow = false
    // Whether this client reads tools' large pictures and long output only once their row is opened.
    let later = false
    // Whether this client takes a streamed reply's updates as what they added, and the length of each reply's text it
    // was last written (or kept for its return), newest last.
    let deltas = false
    const texts = new Map<string, number>()
    // Whether the last event `sink.write` was given reached the client or was kept for its return.
    let delivered = false
    const windows = new Map<string, OutputWindow>()
    const behind = new Set<string>()
    const held = (json: string) => {
      if (!flow || !json.startsWith('{"channel":"term:data"')) return false
      try {
        const { payload } = JSON.parse(json) as { payload?: { id?: unknown; data?: unknown } }
        if (typeof payload?.id !== 'string' || typeof payload.data !== 'string') return false
        // Once a chunk was withheld, every later one is too: the client then fetches one contiguous gap, never a hole.
        if (behind.has(payload.id)) return true
        let window = windows.get(payload.id)
        if (!window) windows.set(payload.id, (window = new OutputWindow(TERMINAL_FLOW_WINDOW)))
        if (window.canSend(payload.data.length)) {
          window.sent(payload.data.length)
          return false
        }
        behind.add(payload.id)
        return true
      } catch {
        return false
      }
    }

    const seat: Seat | null = owner
      ? {
          id: randomBytes(16).toString('hex'),
          owner,
          ws: first,
          next: 1,
          recent: [],
          recentBytes: 0,
          gone: false,
          ended: false,
          take: (ws, req, taker, last) => bind(ws, req, taker, last),
          leave: () => leave(),
        }
      : null
    if (seat) seats.set(seat.id, seat)
    // The connection events go out on now; null while the client is away and its seat is kept.
    let current: WebSocket | null = first
    let queued = () => 0
    let gone = false
    // A client that can fetch what it missed is never dropped for falling behind, as a thread subscription in T3 Code
    // is reset rather than its socket: dropping it showed the window reconnecting while several threads streamed.
    let canCatchUp = false
    let catchingUp: ReturnType<typeof setInterval> | null = null
    let tell: (frame: SocketServerFrame) => void = () => {}
    /** An event this client should have had was left out: nothing before it can be replayed past it. */
    const leftOut = () => {
      if (!seat) return
      seat.next++
      seat.recent = []
      seat.recentBytes = 0
    }
    const fellBehind = () => {
      log(`A client fell ${Math.round(queued() / 1024)} KB behind on events; it catches up once it has read them.`)
      catchingUp = setInterval(() => {
        if (!current || current.readyState !== current.OPEN || queued() > maxBuffered / 4) return
        clearInterval(catchingUp!)
        catchingUp = null
        tell({ t: 'resync' })
      }, 250)
      catchingUp.unref()
    }

    /** Numbers an event and keeps it among the latest, for a client that returns and names the last one it has. */
    const keep = (json: string): number => {
      const n = seat!.next++
      // One event larger than the whole allowance is not kept, and nothing before it can be replayed past it.
      if (json.length > resumeBytes) {
        seat!.recent = []
        seat!.recentBytes = 0
        return n
      }
      seat!.recent.push({ n, json })
      seat!.recentBytes += json.length
      while (seat!.recent.length > resumeEvents || seat!.recentBytes > resumeBytes)
        seat!.recentBytes -= seat!.recent.shift()!.json.length
      return n
    }
    /** Ends the seat for good: nothing more is kept, and the host stops sending to it. */
    const leave = () => {
      if (gone) return
      gone = true
      if (seat) {
        seat.gone = true
        clearTimeout(seat.timer)
        seats.delete(seat.id)
      }
      host.detach(sink)
    }

    const sink: EventSink = {
      // Chosen before the event is kept for a return, so a large one leaves room for those around it.
      writeLater: (chunk, without) => sink.write(later ? without : chunk),
      writeStreamed(chunk, streamed) {
        if (!deltas) return sink.write(chunk)
        const known = streamed.delta !== undefined && texts.get(streamed.key) === streamed.from
        const result = sink.write(known ? streamed.delta! : chunk)
        if (delivered) {
          texts.delete(streamed.key)
          texts.set(streamed.key, streamed.to)
          // Fewer than the client keeps (see `StreamedTexts`), so a text this side remembers is never one it forgot.
          if (texts.size > 64) texts.delete(texts.keys().next().value!)
        }
        return result
      },
      write(chunk) {
        delivered = false
        // Only data lines are events; SSE comments (keep-alives) have no meaning here.
        if (gone || !chunk.startsWith('data: ')) return true
        const json = chunk.slice(6).trimEnd()
        // Away, or closing before the close is reported: kept for the client's return, or it would come back to be told
        // it missed nothing.
        if (!current || current.readyState !== current.OPEN) {
          // Kept through the same filter it had when it left.
          if (!seat || !wanted(json) || TERMINAL_STREAM.test(json)) return true
          if (NEEDS_LIVE_CLIENT.test(json)) leave()
          else {
            keep(json)
            delivered = true
          }
          return true
        }
        if (!wanted(json)) return true
        // Held back while the client reads what is queued; it fetches what it missed once told to.
        if (catchingUp) {
          leftOut()
          return true
        }
        if (held(json)) return true
        if (json.length > (MAX_REQUEST_BYTES - 1024) / 3 && Buffer.byteLength(json) > MAX_REQUEST_BYTES - 1024) {
          log(`An event on ${/^\{"channel":"([^"]*)"/.exec(json)?.[1] ?? 'a channel'} was too large to send.`)
          leftOut()
          return true
        }
        if (seat && !TERMINAL_STREAM.test(json)) current.send(`{"t":"event","n":${keep(json)},${json.slice(1)}`)
        else current.send(`{"t":"event",${json.slice(1)}`)
        delivered = true
        if (queued() < maxBuffered) return true
        if (!canCatchUp) return false
        fellBehind()
        return true
      },
      get writableLength() {
        return current && !catchingUp ? queued() : 0
      },
      get destroyed() {
        // A closing connection whose seat can be taken back still takes events, to replay them.
        const closed = !!current && (current.readyState === current.CLOSED || current.readyState === current.CLOSING)
        return gone || (closed && (!seat || seat.ended))
      },
      // The host ends it (a revoked device, a reader too slow, shutdown): the seat is not kept for a return.
      destroy: () => {
        if (seat) seat.ended = true
        if (current) current.terminate()
        else leave()
      },
      end: () => {
        if (seat) seat.ended = true
        if (current) current.close(1000)
        else leave()
      },
    }

    /** Wires one WebSocket to this seat: the first, or the one a returning client takes it back with. */
    function bind(ws: WebSocket, req: IncomingMessage, taker: DeviceInfo | undefined, resumeAfter: number | null) {
      open.add(ws)
      // A client that reconnected before the host noticed its old connection die: the old one ends without a say.
      const replaced = current
      current = ws
      if (seat) {
        seat.ws = ws
        clearTimeout(seat.timer)
      }
      if (replaced && replaced !== ws) replaced.terminate()
      // Answers still on their way, which the event limit leaves out: a long thread being sent must not make the next
      // event look like a client that fell behind.
      let answersQueued = 0
      queued = () => Math.max(0, ws.bufferedAmount - answersQueued)
      // One part follows another as the connection takes them, so a large file is not all queued ahead of the rest.
      const sendPart = (id: number, text: string, from: number) => {
        if (ws.readyState !== ws.OPEN) return
        const { frame, next } = socketPart(id, text, from)
        const bytes = Buffer.byteLength(frame)
        answersQueued += bytes
        ws.send(frame, (error) => {
          answersQueued -= bytes
          if (!error && next !== null) sendPart(id, text, next)
        })
      }
      // Answers are sent whatever is queued: the client asked for each, and calls in flight are capped. Only events,
      // which a client never asked for one by one, end a connection that falls too far behind (see `sink.write`).
      // Ending it here dropped a desktop that opened a long thread from several places at once, and it asked again.
      const send = (frame: SocketServerFrame, method?: string) => {
        if (ws.readyState !== ws.OPEN) return
        let text = encodeSocketFrame(frame)
        let bytes = Buffer.byteLength(text)
        // A client closes its whole connection on a message over its limit, and asks again once reconnected: one answer
        // over it goes in parts, and one no client reads fails alone, named in the log so the method can be fixed.
        if (bytes > MAX_REQUEST_BYTES && frame.t === 'result') {
          if (readsParts && text.length <= MAX_ANSWER_CHARS) return sendPart(frame.id, text, 0)
          const size = Math.round(bytes / 1_000_000)
          log(`${method ?? 'A call'} answered ${size} MB, more than a client accepts; it was refused.`)
          text = encodeSocketFrame({
            t: 'error',
            id: frame.id,
            error: `The answer was too large to send (${size} MB).`,
            status: 500,
          })
          bytes = Buffer.byteLength(text)
        }
        answersQueued += bytes
        ws.send(text, () => (answersQueued -= bytes))
      }
      tell = send
      const asked = new URL(req.url ?? '/', 'http://host').searchParams
      canCatchUp = asked.get('catchup') === '1'
      const readsParts = asked.get('parts') === '1'
      send({
        t: 'ready',
        epoch: host.epoch,
        protocol: PROTOCOL_VERSION,
        parts: true,
        ...(seat ? { resume: seat.id, ...(resumeAfter !== null ? { resumed: true } : {}) } : {}),
      })
      // A calls-only connection is attached too, listening to nothing, so revoking its device closes it like any stream.
      if (callsOnly) filter = { channels: new Set(), keys: new Map(), skip: new Map() }
      if (seat && resumeAfter !== null) {
        // Terminal windows start over, as on any new connection; the client fetches each terminal's own gap.
        windows.clear()
        behind.clear()
        for (const event of seat.recent)
          if (event.n > resumeAfter) ws.send(`{"t":"event","n":${event.n},${event.json.slice(1)}`)
      }
      // Attached again on a return: the device's address and token may have changed with its network.
      host.attach(sink, req, taker)
      let inFlight = 0
      const calls = new SocketParts(MAX_CALL_CHARS)
      let alive = true
      let lastProbe = Date.now()
      ws.on('pong', () => (alive = true))
      const probe = setInterval(() => {
        // A probe that ran late means this service was busy, and the peer's answer may still be unread behind it: the
        // peer gets another interval rather than being dropped for this service's own pause.
        const late = Date.now() - lastProbe > heartbeatMs * 1.5
        lastProbe = Date.now()
        if (!alive && !late) {
          log(`A client did not answer for ${Math.round((2 * heartbeatMs) / 1000)} s; its connection was closed.`)
          ws.terminate()
          return
        }
        alive = false
        ws.ping()
      }, heartbeatMs)
      probe.unref()
      ws.on('message', (data, binary) => {
        alive = true
        let frame = binary ? null : decodeSocketFrame(data.toString(), 'client')
        if (frame?.t === 'part') {
          const whole = calls.add(frame)
          if (whole === null) return
          if (whole === 'too-large') {
            send({ t: 'error', id: frame.id, error: 'The request is too large.', status: 413 })
            return
          }
          frame = decodeSocketFrame(whole, 'client')
          if (frame?.t !== 'invoke') frame = null
        }
        if (!frame) {
          ws.close(1008, 'Invalid frame')
          return
        }
        if (frame.t === 'ping') {
          send({ t: 'pong' })
          return
        }
        if (frame.t === 'ack') {
          const window = windows.get(frame.id)
          if (!flow || !window) return
          window.ack(frame.bytes)
          if (window.pending > 0) return
          windows.delete(frame.id)
          if (behind.delete(frame.id)) send({ t: 'event', channel: 'term:behind', payload: { id: frame.id } })
          return
        }
        if (frame.t === 'subscribe') {
          if (callsOnly) {
            send({ t: 'error', id: frame.id, error: 'This connection carries no events.', status: 400 })
            return
          }
          flow = frame.flow === true
          later = frame.later === true
          // What this client was written before starts over with what it now asks for.
          deltas = frame.deltas === true
          texts.clear()
          windows.clear()
          behind.clear()
          filter = {
            // `everything` names the event kinds to thin without having to list each channel this client uses.
            channels: frame.everything ? null : new Set(frame.channels),
            keys: new Map(Object.entries(frame.keys ?? {}).map(([channel, list]) => [channel, new Set(list)])),
            skip: new Map(Object.entries(frame.skip ?? {}).map(([channel, list]) => [channel, new Set(list)])),
          }
          send({ t: 'result', id: frame.id, value: { channels: frame.channels.length } })
          return
        }
        if (inFlight >= maxInFlight) {
          send({ t: 'error', id: frame.id, error: 'Too many calls are running on this connection.', status: 429 })
          return
        }
        inFlight++
        const done = track(frame.method)
        const began = performance.now()
        const call = host.invoke(
          taker,
          { method: frame.method, args: frame.args, operationKey: frame.operationKey },
          req,
        )
        tookLoop(frame.method, performance.now() - began)
        void call
          .then((result) => {
            if (result.ok) {
              const writing = performance.now()
              send({ t: 'result', id: frame.id, value: result.value }, frame.method)
              tookLoop(`${frame.method} answer`, performance.now() - writing)
              result.after?.()
            } else
              send({
                t: 'error',
                id: frame.id,
                error: result.error,
                status: result.status,
                ...(result.code ? { code: result.code } : {}),
              })
          })
          .catch((error: unknown) =>
            send({
              t: 'error',
              id: frame.id,
              error: error instanceof Error ? error.message : String(error),
              status: 400,
            }),
          )
          .finally(() => {
            inFlight--
            done()
          })
      })
      ws.on('close', () => {
        clearInterval(probe)
        open.delete(ws)
        // Taken over by the client's next connection: this one has nothing left to end.
        if (current !== ws) return
        current = null
        if (catchingUp) clearInterval(catchingUp)
        catchingUp = null
        if (!seat || seat.ended || closing) return leave()
        seat.ws = null
        host.away?.(sink)
        seat.timer = setTimeout(leave, resumeGraceMs)
        seat.timer.unref()
      })
      ws.on('error', () => ws.terminate())
    }
    bind(first, firstReq, device, null)
  }

  let closing = false
  return {
    connections: () => open.size,
    close() {
      closing = true
      for (const seat of [...seats.values()]) if (!seat.ws) seat.leave()
      for (const ws of open) ws.close(1001)
      wss.close()
    },
  }
}
