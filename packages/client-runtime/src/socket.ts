import { PUSH_CALL_TIMEOUT_MS, PUSHING_METHODS } from '@ramu/shared/pushHook'
import {
  AUTH_SCHEME,
  decodeSocketFrame,
  encodeSocketFrame,
  MAX_ANSWER_CHARS,
  MAX_CALL_CHARS,
  MAX_REQUEST_BYTES,
  MAX_SOCKET_CALLS,
  OLDER_HOST_METHODS,
  PROTOCOL_HEADER,
  PROTOCOL_VERSION,
  protocolMatch,
  SOCKET_PATH,
  RESUME_HEADER,
  socketPart,
  SocketParts,
  UPDATE_APP_MESSAGE,
  UPDATE_HOST_MESSAGE,
} from '@ramu/contracts'
import { CallQueue } from './callQueue'
import { SharedReads } from './sharedReads'
import { StreamedTexts } from './streamedTexts'
import { PROOF_HEADER } from '@ramu/shared/deviceProof'
import { callRank, isReadMethod } from '@ramu/shared/readMethods'
import { checkRpcResult } from '@ramu/shared/rpcResults'
import type { Prover } from './deviceProver'
import { RPC_RESULTS } from '@ramu/shared/rpcResults.generated'

/** What a platform's WebSocket must give back: text frames out, and a way to close. */
export interface SocketLike {
  send(text: string): void
  close(): void
}
export interface SocketHandlers {
  onopen(): void
  onmessage(text: string): void
  /** `status` is the HTTP status of a refused upgrade and `code` the connection error (ENOENT, ECONNREFUSED), when the platform reports them. */
  onclose(info: { status?: number; code?: string }): void
}
/** Opens one socket with the given headers. Platform adapters live with the platform: Node here, React Native in the phone. */
export type SocketFactory = (url: string, headers: Record<string, string>, handlers: SocketHandlers) => SocketLike

/**
 * `connecting` and `ready` are the transport's own readiness; whether the app has finished synchronizing is a separate
 * question the caller answers. `rejected` (credentials refused), `unsupported` (no WebSocket on this host) and
 * `appOutdated` (the host refused this protocol, or runs a newer one) stop reconnecting: none is cured by waiting, and
 * none may be hidden by falling back silently. `hostOutdated`: the host runs an older protocol; the socket stays open
 * for `OLDER_HOST_METHODS` alone, so the host can still be updated, and delivers no events.
 */
/** How many heartbeats of silence end a connection. */
export const SILENT_BEATS = 3.5
/** With calls unanswered, silence this long makes the client ask the host whether it is still answering. */
export const LATE_SILENCE_MS = 3000
/** A ping unanswered this long means the host is busy: the connection is open, but nothing comes back. */
export const LATE_PING_MS = 2000

/** Without a connection this long a host counts as away, and reads no longer wait for it. */
const AWAY_MS = 10_000
/** Channels that carry a stream rather than say that something a read returns has changed. */
const STREAMED_CHANNELS = new Set(['agent:event', 'agent:pointer', 'term:data', 'term:behind'])

export type SocketState =
  'connecting' | 'ready' | 'closed' | 'rejected' | 'unsupported' | 'appOutdated' | 'hostOutdated'

export interface RuntimeSocketOptions {
  /** The host's base URL, http(s). */
  url: string
  token: string
  factory: SocketFactory
  onEvent(channel: string, payload: unknown): void
  /** `resumed`: this connection took up where the last one stopped, and the events missed in between were replayed. */
  onState?(state: SocketState, resumed?: boolean): void
  /** The host's run identity changed: it restarted and every cursor held is void. */
  onRestart?(): void
  /**
   * Events were held back while this client was behind, on a connection that stayed open: fetch current state again.
   * Giving it asks the host to hold events back rather than disconnect a client that falls behind.
   */
  onCatchUp?(): void
  /** The run an earlier socket to this host last saw, when this one replaces it, so a restart in between is still told. */
  epoch?: string | null
  /**
   * Ask the host to hold back terminal output this client has not processed, and acknowledge each `term:data` chunk
   * once `onEvent` has returned. A `term:behind` event then means chunks were withheld: fetch `term.snapshot(id, since)`.
   */
  flowControl?: boolean
  /** Ask the host to send a streaming reply's updates as what they added; listeners still get each event whole. */
  textDeltas?: boolean
  /** False asks the host for calls only, for a client whose events already arrive on another stream. */
  events?: boolean
  /** Extra upgrade headers (for example the desktop's presence port). */
  headers?: Record<string, string>
  /** Proves this device holds the key its token is bound to. A host that bound no key ignores the proof. */
  prover?: Prover
  /** Longest wait between reconnects; the local connection to this machine's own service keeps it short. */
  maxBackoffMs?: number
  connectTimeoutMs?: number
  heartbeatMs?: number
  /**
   * Told when the host stops answering while the connection stays open, and when it answers again: a host that is busy
   * is not a host that is gone, and the views say so instead of showing it unreachable.
   */
  onLate?(late: boolean): void
  /** Told why a ready connection ended without being closed here, for a debug log. Never carries the address or token. */
  onDrop?(reason: string): void
  random?: () => number
  /** Calls sent and not yet answered before further ones wait here; the host's own limit by default. */
  maxInFlight?: number
  /** Reads that may wait before the oldest gives way. */
  maxWaitingReads?: number
  /** Told which calls wait, by method, when reads pile up behind a host that answers slowly. */
  onCrowded?(counts: string): void
}

export interface SocketSubscription {
  channels: string[]
  keys?: Record<string, string[]>
  skip?: Record<string, string[]>
  everything?: boolean
  later?: boolean
}
export interface SocketInvokeOptions {
  operationKey?: string
  timeoutMs?: number
  signal?: AbortSignal
  /** Gives up a read only while it still waits to be sent. */
  unsent?: AbortSignal
}

/** The failure a view or an agent reads when a host's name was not found. It says "not reachable" so it counts as offline. */
const ADDRESS_NOT_FOUND = 'This host is not reachable yet: its address could not be looked up'

/** Shaped like a socket-level failure so `isTransportFailure` treats it as one: the outcome of the call is unknown. */
const lost = (message: string, notSent = false) =>
  Object.assign(new Error(message), { code: 'ECONNRESET', ...(notSent ? { notSent: true } : {}) })
/** Counted in bytes only when it could matter: a character is at most three. */
const fitsOneMessage = (text: string) =>
  text.length <= MAX_REQUEST_BYTES / 3 || new TextEncoder().encode(text).length <= MAX_REQUEST_BYTES
const refused = (message: string) => Object.assign(new Error(message), { status: 426 })

/**
 * One authenticated WebSocket to a host, kept connected with bounded, jittered reconnects. Calls are matched to answers by
 * a correlation id that has nothing to do with an `operationKey`: after a lost connection a pending call is settled as an
 * unknown outcome (a transport failure), and only a call that carries an operation key may be retried safely.
 */
export class RuntimeSocket {
  private socket: SocketLike | null = null
  private ready = false
  /** The connected host runs an older protocol: only `OLDER_HOST_METHODS` are sent to it. */
  private olderHost = false
  /** The connected host puts together a call sent in parts. */
  private hostReadsParts = false
  /** The host runs a newer protocol: this client has to update before it can connect. */
  private appOutdated = false
  private closed = false
  private failures = 0
  private epoch: string | null = null
  private nextId = 1
  private readonly pending = new Map<
    number,
    { resolve(value: unknown): void; reject(error: Error): void; heard?(): void }
  >()
  /**
   * Calls the host is still running on this connection. A call the caller stopped waiting for (aborted or timed out)
   * keeps its place until the host answers, since the host's slot is only freed then.
   */
  private readonly running = new Set<number>()
  /** Calls held until the host has a free slot, and calls waiting out the host's refusal of a burst. */
  private readonly held: CallQueue
  /** Identical reads on their way to the host. */
  private readonly reads = new SharedReads()
  /** When the connection was last lost or first tried; 0 while it is up. */
  private downSince = 0
  private readonly backingOff = new Set<() => void>()
  private timers = new Set<ReturnType<typeof setTimeout>>()
  private subscription: SocketSubscription | null = null
  private beat: ReturnType<typeof setInterval> | undefined
  private lateWatch: ReturnType<typeof setInterval> | undefined
  private probedAt = 0
  /** The host has calls it has not answered and did not answer a ping either; the connection itself is open. */
  late = false
  private lastHeard = 0
  private connectedAt = 0
  private suspended = false
  /** The proof for the next connection is being signed; `start` waits for it instead of opening a second one. */
  private signing = false
  private everReady = false
  /** The host's clock was read for this run of refusals; the next refusal is final. */
  private resynced = false
  private lastCode: string | undefined
  /** Why this side is closing the current connection; null when the host or the network ended it. */
  private dropReason: string | null = null
  private readonly waiters = new Set<() => void>()
  /** This connection's place on the host's event stream, and the last event received on it. */
  private resumeId: string | null = null
  private lastEvent = 0
  /** The host said it held events back, so the jump in their numbers that follows is already being read again. */
  private heldBack = false
  /** The texts streaming replies had on this stream, for the updates that carry only what they added. */
  private readonly texts = new StreamedTexts()
  state: SocketState = 'closed'

  constructor(private readonly options: RuntimeSocketOptions) {
    this.epoch = options.epoch ?? null
    this.held = new CallQueue(
      options.maxInFlight ?? MAX_SOCKET_CALLS,
      () => this.running.size,
      options.maxWaitingReads,
      options.onCrowded,
    )
  }

  /** The host run this socket last connected to, or null before its first connection. */
  get runId(): string | null {
    return this.epoch
  }

  private set(state: SocketState, resumed = false) {
    if (this.state === state) return
    this.state = state
    if (state === 'ready') this.downSince = 0
    else if (!this.downSince) this.downSince = Date.now()
    this.options.onState?.(state, resumed)
    for (const wake of [...this.waiters]) wake()
  }

  private after(ms: number, work: () => void, unref = false) {
    const timer = setTimeout(() => {
      this.timers.delete(timer)
      work()
    }, ms)
    // A pooled socket's reconnect must not keep a client process alive; a pending call keeps its own timer.
    if (unref) (timer as { unref?: () => void }).unref?.()
    this.timers.add(timer)
    return timer
  }

  start() {
    if (this.closed || this.suspended || this.socket || this.signing) return
    this.appOutdated = false
    this.set('connecting')
    // A local service is reached over its unix socket or named pipe (`ws+unix:`); a remote host over ws(s).
    let target: string
    if (this.options.url.startsWith('ws+unix:'))
      target = `${this.options.url}:${SOCKET_PATH}?parts=1${this.options.onCatchUp ? '&catchup=1' : ''}`
    else {
      const url = new URL(SOCKET_PATH, this.options.url)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      url.searchParams.set('parts', '1')
      if (this.options.events === false) url.searchParams.set('events', 'none')
      if (this.options.onCatchUp) url.searchParams.set('catchup', '1')
      target = url.toString()
    }
    const prover = this.options.prover
    const headers = {
      ...this.options.headers,
      Authorization: `${AUTH_SCHEME} ${this.options.token}`,
      [PROTOCOL_HEADER]: String(PROTOCOL_VERSION),
      // Asks for the events missed since the last one received; a host that cannot replay them starts a new stream.
      ...(this.options.events === false
        ? {}
        : { [RESUME_HEADER]: this.resumeId ? `${this.resumeId}:${this.lastEvent}` : 'new' }),
    }
    const proof = prover?.header(this.options.token, 'socket')
    if (typeof proof === 'object') {
      this.signing = true
      // A key that cannot sign connects without a proof: a host that bound it says no, as to any other device.
      void proof
        .catch(() => undefined)
        .then((signed) => {
          this.signing = false
          if (!this.closed && !this.suspended && !this.socket)
            this.open(target, signed ? { ...headers, [PROOF_HEADER]: signed } : headers)
        })
      return
    }
    this.open(target, proof ? { ...headers, [PROOF_HEADER]: proof } : headers)
  }

  private open(target: string, headers: Record<string, string>) {
    const prover = this.options.prover
    this.dropReason = null
    const deadline = this.after(this.options.connectTimeoutMs ?? 10_000, () => socket.close())
    const answers = new SocketParts(MAX_ANSWER_CHARS)
    const socket: SocketLike = this.options.factory(target, headers, {
      onopen: () => {
        this.lastHeard = Date.now()
      },
      onmessage: (text) => {
        let frame = decodeSocketFrame(text, 'server')
        if (!frame) return
        this.lastHeard = Date.now()
        if (frame.t === 'part') {
          const { id, last } = frame
          const call = this.pending.get(id)
          // Nobody waits for it any more; its slot on the host is free once the last part is in.
          if (!call) {
            answers.drop(id)
            if (last) this.release(id)
            return
          }
          call.heard?.()
          const whole = answers.add(frame)
          if (whole === null) return
          frame = whole === 'too-large' ? null : decodeSocketFrame(whole, 'server')
          if (frame?.t !== 'result' || frame.id !== id)
            frame = { t: 'error', id, error: 'The answer was too large to read.' }
        }
        if (frame.t === 'ready') {
          clearTimeout(deadline)
          this.timers.delete(deadline)
          const match = protocolMatch(frame.protocol)
          if (match === 'newer-host') {
            this.appOutdated = true
            socket.close()
            return
          }
          this.olderHost = match === 'older-host'
          this.hostReadsParts = frame.parts === true
          this.ready = true
          this.resynced = false
          this.everReady = true
          this.connectedAt = Date.now()
          if (this.epoch !== null && this.epoch !== frame.epoch) this.options.onRestart?.()
          this.epoch = frame.epoch
          const resumed = frame.resumed === true && !!this.resumeId && frame.resume === this.resumeId
          this.heldBack = false
          if (!resumed) {
            this.lastEvent = 0
            this.texts.clear()
          }
          this.resumeId = frame.resume ?? null
          this.startHeartbeat(socket)
          if (this.olderHost) return this.set('hostOutdated')
          this.set('ready', resumed)
          // A new connection starts unfiltered; the interest the caller declared is restored before it matters.
          if (this.subscription) void this.sendSubscription(this.subscription).catch(() => {})
        } else if (frame.t === 'event') {
          // An older host's events have shapes this client does not read.
          if (this.olderHost) return
          const streamed = frame.channel === 'agent:event'
          const payload = streamed ? this.texts.expand(frame.payload) : frame.payload
          // Many events only say that something changed, with a null payload; only a streamed reply's null is a loss.
          if (streamed && payload === null) {
            // A piece of a reply is missing here: a new stream, whose ready says nothing was replayed, reads it again.
            this.resumeId = null
            this.dropReason = 'a piece of a streaming reply was missing'
            socket.close()
            return
          }
          let missed = false
          if (typeof frame.n === 'number') {
            // Events are numbered one by one, so a jump means the host left one out. Nothing else would send it again.
            missed = !this.heldBack && frame.n > this.lastEvent + 1
            this.heldBack = false
            this.lastEvent = frame.n
          }
          if (missed && !this.options.onCatchUp) {
            this.resumeId = null
            this.dropReason = 'an event was missing'
            socket.close()
            return
          }
          if (!STREAMED_CHANNELS.has(frame.channel)) this.reads.changed()
          this.options.onEvent(frame.channel, payload)
          if (missed) this.options.onCatchUp?.()
          if (this.options.flowControl && frame.channel === 'term:data') this.acknowledge(socket, frame.payload)
        } else if (frame.t === 'resync') {
          this.heldBack = true
          this.reads.changed()
          this.options.onCatchUp?.()
        } else if (frame.t === 'result') {
          this.settle(frame.id, (call) => call.resolve(frame.value))
          this.release(frame.id)
        } else if (frame.t === 'error') {
          this.settle(frame.id, (call) =>
            call.reject(
              Object.assign(
                new Error(frame.error),
                frame.status ? { status: frame.status } : {},
                typeof frame.code === 'string' ? { code: frame.code } : {},
              ),
            ),
          )
          this.release(frame.id)
        }
      },
      onclose: ({ status, code }) => {
        this.lastCode = code
        clearTimeout(deadline)
        this.timers.delete(deadline)
        if (this.socket !== socket) return
        const wasReady = this.ready
        this.socket = null
        this.ready = false
        this.olderHost = false
        clearInterval(this.beat)
        this.stopLateWatch()
        for (const [id, call] of this.pending) {
          this.pending.delete(id)
          call.reject(lost('Connection lost before the host answered'))
        }
        this.releaseAll()
        if (this.closed) return
        if (wasReady) this.options.onDrop?.(this.dropReason ?? `the connection closed (${code ?? status ?? 'no code'})`)
        // A proof is refused when this device's clock is far from the host's. The host's clock is read once and the
        // connection tried again before the refusal is taken as final; where the refusal cannot be seen (a phone's
        // socket reports no status) the clock is read before the usual retry.
        if (prover && !wasReady) {
          const resync = prover.sync(this.options.url)
          if (status === 401 && !this.resynced) {
            this.resynced = true
            this.set('closed')
            void resync.finally(() => this.start())
            return
          }
        }
        if (status === 401 || status === 403) return this.set('rejected')
        if (status === 426 || this.appOutdated) return this.set('appOutdated')
        if (status === 404 || status === 400) return this.set('unsupported')
        // A connection that held for a while was healthy; a flapping host keeps its growing delay.
        if (this.connectedAt && Date.now() - this.connectedAt >= 30_000) this.failures = 0
        this.connectedAt = 0
        this.set('closed')
        const base = Math.min(this.options.maxBackoffMs ?? 30_000, 1000 * 2 ** this.failures++)
        this.after(base / 2 + (this.options.random?.() ?? Math.random()) * (base / 2), () => this.start(), true)
      },
    })
    this.socket = socket
  }

  /** Tells the host this much of a terminal's output has been handled, in the characters of its chunks. */
  private acknowledge(socket: SocketLike, payload: unknown) {
    const { id, data } = (payload ?? {}) as { id?: unknown; data?: unknown }
    if (typeof id !== 'string' || typeof data !== 'string' || !data.length) return
    try {
      socket.send(encodeSocketFrame({ t: 'ack', id, bytes: data.length }))
    } catch {
      // A socket that cannot send is closing; the reconnect resynchronizes from the terminal's cursor.
    }
  }

  private setLate(late: boolean) {
    if (this.late === late) return
    this.late = late
    this.options.onLate?.(late)
  }

  private stopLateWatch() {
    clearInterval(this.lateWatch)
    this.lateWatch = undefined
    this.probedAt = 0
    this.setLate(false)
  }

  /**
   * While calls wait for answers, checks each second that the host still answers at all. A call may simply be long, so
   * silence alone proves nothing: after `LATE_SILENCE_MS` without a frame the host is pinged, and only a ping left
   * unanswered for `LATE_PING_MS` means it is not answering. Any frame clears it. Runs only while calls are in flight,
   * so an idle phone's radio sleeps.
   */
  private watchLate() {
    if (this.lateWatch) return
    this.lateWatch = setInterval(() => {
      const socket = this.socket
      if (!socket || !this.ready || (!this.running.size && !this.late)) return this.stopLateWatch()
      const now = Date.now()
      if (this.probedAt && this.lastHeard >= this.probedAt) {
        this.probedAt = 0
        this.setLate(false)
        if (!this.running.size) return this.stopLateWatch()
      }
      if (!this.probedAt) {
        if (now - this.lastHeard < LATE_SILENCE_MS) return
        this.probedAt = now
        try {
          socket.send(encodeSocketFrame({ t: 'ping' }))
        } catch {
          // A socket that cannot send is closing; its close ends the watch.
        }
        return
      }
      if (now - this.probedAt >= LATE_PING_MS) this.setLate(true)
    }, 1000)
    ;(this.lateWatch as { unref?: () => void }).unref?.()
  }

  private startHeartbeat(socket: SocketLike) {
    const every = this.options.heartbeatMs ?? 25_000
    clearInterval(this.beat)
    let lastBeat = Date.now()
    this.beat = setInterval(() => {
      // After a pause of this process, frames that arrived meanwhile are still unread: judge the host on the next beat.
      const late = Date.now() - lastBeat > every * 1.5
      lastBeat = Date.now()
      // Three beats and a half of silence: a host held up by its own work for a minute keeps its connection (it is
      // shown busy meanwhile), and a route that really died is still noticed within a little over that.
      if (!late && Date.now() - this.lastHeard > every * SILENT_BEATS) {
        this.dropReason = 'the host stopped answering'
        socket.close()
        return
      }
      // Anything heard within the beat already shows the route works; a ping then would only keep a phone's radio awake.
      if (Date.now() - this.lastHeard >= every) socket.send(encodeSocketFrame({ t: 'ping' }))
    }, every)
    ;(this.beat as { unref?: () => void }).unref?.()
  }

  private settle(id: number, finish: (call: NonNullable<ReturnType<typeof this.pending.get>>) => void) {
    const call = this.pending.get(id)
    if (!call) return
    this.pending.delete(id)
    finish(call)
  }

  /** A slot on the host was freed: the next held call goes out. */
  private release(id: number) {
    if (!this.running.delete(id)) return
    this.held.next()
  }

  /** The connection is gone: every slot with it, and each held call fails as never sent, which callers may retry. */
  private releaseAll() {
    this.running.clear()
    const waiting = [...this.held.clear(), ...this.backingOff]
    this.backingOff.clear()
    for (const send of waiting) send()
  }

  /**
   * Rejects at once when the socket is not ready, so the caller can use HTTP instead of waiting on a connection. Past
   * the host's limit of running calls a call waits here for a free slot, and a call the host still refused for a burst
   * is sent again shortly: the host refuses it before running it, so sending it again cannot repeat its work.
   */
  invoke(method: string, args: unknown[] = [], options: SocketInvokeOptions = {}): Promise<unknown> {
    if (!this.socket || !this.ready) return Promise.reject(lost('The socket is not connected', true))
    if (this.olderHost && !OLDER_HOST_METHODS.has(method)) return Promise.reject(refused(UPDATE_HOST_MESSAGE))
    if (options.signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'))
    if (options.operationKey || !isReadMethod(method))
      return this.send(method, args, options).finally(() => this.reads.changed())
    return this.shareRead(method, args, options)
  }

  /** The same read for everyone who asks; each caller keeps its own limit and may stop waiting on its own. */
  private shareRead(method: string, args: unknown[], options: SocketInvokeOptions): Promise<unknown> {
    const own = new AbortController()
    const leave = () => own.abort()
    let timedOut = false
    const timer = options.timeoutMs
      ? this.after(options.timeoutMs, () => {
          timedOut = true
          leave()
        })
      : undefined
    options.signal?.addEventListener('abort', leave, { once: true })
    return this.reads
      .read(`${method} ${JSON.stringify(args)}`, ({ signal, sent }) => this.send(method, args, { signal }, sent), {
        signal: own.signal,
        ...(options.unsent ? { unsent: options.unsent } : {}),
      })
      .catch((error: unknown) => {
        throw timedOut ? lost('Background service request timed out') : error
      })
      .finally(() => {
        options.signal?.removeEventListener('abort', leave)
        if (timer === undefined) return
        clearTimeout(timer)
        this.timers.delete(timer)
      })
  }

  private send(
    method: string,
    args: unknown[],
    options: SocketInvokeOptions,
    onSent: () => void = () => {},
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      let id = 0
      let putOff = 0
      let sent = false
      let settled = false
      let refusals = 0
      const finish = (error: Error | null, value?: unknown) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        this.timers.delete(timer)
        options.signal?.removeEventListener('abort', onAbort)
        this.held.remove(send)
        this.backingOff.delete(send)
        if (id) this.pending.delete(id)
        if (error) reject(error)
        else resolve(value)
      }
      // Aborting the wait does not stop the work on the host; the call's outcome stays unknown.
      const onAbort = () => finish(new DOMException('Aborted', 'AbortError'))
      const send = () => {
        if (settled) return
        const socket = this.socket
        // The connection dropped while this call waited: it never reached the host.
        if (!socket || !this.ready) return finish(lost('The socket is not connected', !sent))
        id = this.nextId++
        const mine = id
        this.pending.set(mine, {
          resolve: (value) => {
            // The answer must have the shape the method declares; a host on another version may not.
            try {
              checkRpcResult(RPC_RESULTS, method, value)
            } catch (error) {
              finish(error as Error)
              return
            }
            finish(null, value)
          },
          reject: (error) => {
            // A host whose calls were all busy refused this one before running it; send it again once a slot frees.
            if ((error as { status?: number }).status === 429 && !settled) {
              id = 0
              sent = false
              return again(Math.min(2000, 250 * 2 ** refusals++))
            }
            finish(error)
          },
          // A large answer on a slow connection is on its way for as long as its parts keep coming.
          heard: () => {
            clearTimeout(timer)
            this.timers.delete(timer)
            timer = this.after(waitMs, timedOut)
          },
        })
        this.running.add(mine)
        this.watchLate()
        try {
          const text = encodeSocketFrame({
            t: 'invoke',
            id: mine,
            method,
            args,
            ...(options.operationKey ? { operationKey: options.operationKey } : {}),
          })
          // Past its limit a host closes the whole connection, so a call it cannot take is refused here.
          const inOne = fitsOneMessage(text)
          if (!inOne && (!this.hostReadsParts || text.length > MAX_CALL_CHARS)) {
            this.running.delete(mine)
            return finish(new Error('This is too large to send to the host.'))
          }
          if (inOne) socket.send(text)
          else
            for (let from: number | null = 0; from !== null;) {
              const part = socketPart(mine, text, from)
              socket.send(part.frame)
              from = part.next
            }
          sent = true
          onSent()
        } catch (error) {
          this.running.delete(mine)
          finish(lost(error instanceof Error ? error.message : 'The socket could not send', !sent))
        }
      }
      const queue = () =>
        this.held.add({
          method,
          rank: callRank(method),
          send,
          // Too many reads wait: this one steps back and is asked again shortly, and only then fails as never sent.
          putOff: () => (putOff < 2 ? again(2000 * 3 ** putOff++) : finish(lost('The host is not answering', true))),
        })
      const again = (wait: number) => {
        this.backingOff.add(send)
        this.after(wait, () => {
          if (this.backingOff.delete(send)) queue()
        })
      }
      options.signal?.addEventListener('abort', onAbort, { once: true })
      // A push may install dependencies and run hooks first, so it outlasts a caller's shorter limit.
      const waitMs = Math.max(options.timeoutMs ?? 180_000, PUSHING_METHODS.has(method) ? PUSH_CALL_TIMEOUT_MS : 0)
      // A call that waited the whole time for a slot never reached the host, so trying it again is safe.
      const timedOut = () => finish(lost('Background service request timed out', !sent))
      let timer = this.after(waitMs, timedOut)
      queue()
    })
  }

  private sendSubscription(subscription: SocketSubscription) {
    const socket = this.socket
    if (!socket || !this.ready) return Promise.reject(lost('The socket is not connected', true))
    const id = this.nextId++
    return new Promise<unknown>((resolve, reject) => {
      // A host that does not know `subscribe` never answers; the caller must not wait forever.
      const timer = this.after(10_000, () => {
        this.pending.delete(id)
        reject(lost('The host did not answer the subscription'))
      })
      this.pending.set(id, {
        resolve: (value) => (clearTimeout(timer), this.timers.delete(timer), resolve(value)),
        reject: (error) => (clearTimeout(timer), this.timers.delete(timer), reject(error)),
      })
      try {
        socket.send(
          encodeSocketFrame({
            t: 'subscribe',
            id,
            ...subscription,
            ...(this.options.flowControl ? { flow: true } : {}),
            ...(this.options.textDeltas ? { deltas: true } : {}),
          }),
        )
      } catch (error) {
        this.pending.delete(id)
        reject(lost(error instanceof Error ? error.message : 'The socket could not send'))
      }
    })
  }

  /**
   * Narrows the events this connection delivers to `channels` and, for resource channels (agent transcripts, terminals),
   * to the listed ids. Replaces any earlier subscription, and is restored after a reconnect. Without a subscription every
   * event arrives, as on the SSE stream.
   */
  subscribe(
    channels: string[],
    keys?: Record<string, string[]>,
    skip?: Record<string, string[]>,
    everything?: boolean,
    later?: boolean,
  ): Promise<unknown> {
    this.subscription = {
      channels,
      ...(keys ? { keys } : {}),
      ...(skip ? { skip } : {}),
      ...(everything ? { everything } : {}),
      ...(later ? { later } : {}),
    }
    return this.ready && !this.olderHost ? this.sendSubscription(this.subscription) : Promise.resolve()
  }

  /**
   * Resolves once the host has said `ready`, an older host included, whose calls `invoke` then limits. Rejects at once
   * when the credentials were refused, the host has no socket or this app is too old for it (none is cured by waiting),
   * and after `timeoutMs` (or an abort) when the connection never completes.
   */
  whenReady(
    timeoutMs = 10_000,
    signal?: AbortSignal,
    options: { failFast?: boolean; read?: boolean } = {},
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const wait: { timer?: ReturnType<typeof setTimeout> } = {}
      const finish = (error?: Error) => {
        this.waiters.delete(check)
        if (wait.timer) clearTimeout(wait.timer)
        signal?.removeEventListener('abort', onAbort)
        error ? reject(error) : resolve()
      }
      const check = () => {
        if (this.ready) finish()
        else if (this.state === 'rejected')
          finish(Object.assign(new Error('The server rejected the access token'), { status: 401 }))
        else if (this.state === 'unsupported')
          finish(
            Object.assign(new Error('Cannot connect to this host. Restart Ramu on the host and try again.'), {
              status: 426,
            }),
          )
        else if (this.state === 'appOutdated') finish(refused(UPDATE_APP_MESSAGE))
        else if (this.closed) finish(lost('The connection was closed', true))
        // A host known to be away answers a read at once; what is on screen stays, and it is read again when it is back.
        else if (options.read && this.downSince && Date.now() - this.downSince > AWAY_MS)
          finish(lost(this.away(), true))
        // A one-shot caller (the CLI, the app starting its service) wants to know at once that nothing is listening.
        else if (options.failFast && !this.everReady && this.state === 'closed')
          finish(
            Object.assign(lost('Could not connect to the service', true), { code: this.lastCode ?? 'ECONNREFUSED' }),
          )
      }
      const onAbort = () => finish(new DOMException('Aborted', 'AbortError'))
      if (signal?.aborted) return onAbort()
      signal?.addEventListener('abort', onAbort, { once: true })
      wait.timer = setTimeout(() => finish(lost(this.away(), true)), timeoutMs)
      this.waiters.add(check)
      check()
    })
  }

  /** Why the host could not be reached: its name was not found, which says nothing about the host, or it was silent. */
  private away(): string {
    return this.lastCode === 'ENOTFOUND' || this.lastCode === 'EAI_AGAIN'
      ? ADDRESS_NOT_FOUND
      : 'The host did not answer in time'
  }

  /** Drops the connection and stops reconnecting until `resume`, for a device with no usable network. */
  suspend() {
    this.suspended = true
    this.drop()
  }

  /**
   * Reconnects now, forgetting earlier failures: the network came back or the computer woke. An established connection
   * is left alone unless `force` says it may be stale (the device slept without its addresses changing).
   */
  resume(force = false) {
    if (this.closed) return
    this.suspended = false
    this.failures = 0
    // The network is back or the computer woke: time spent away before now says nothing about the host.
    if (this.downSince) this.downSince = Date.now()
    if (this.ready && !force) return
    this.drop()
    this.start()
  }

  private drop() {
    const socket = this.socket
    for (const timer of this.timers) clearTimeout(timer)
    this.timers.clear()
    clearInterval(this.beat)
    this.stopLateWatch()
    if (!socket) return
    this.socket = null
    this.ready = false
    socket.close()
    for (const [id, call] of this.pending) {
      this.pending.delete(id)
      call.reject(lost('Connection lost before the host answered'))
    }
    this.releaseAll()
    this.set('closed')
  }

  close() {
    this.closed = true
    clearInterval(this.beat)
    this.stopLateWatch()
    for (const timer of this.timers) clearTimeout(timer)
    this.timers.clear()
    const socket = this.socket
    this.socket = null
    this.ready = false
    socket?.close()
    for (const [id, call] of this.pending) {
      this.pending.delete(id)
      call.reject(lost('The connection was closed'))
    }
    this.releaseAll()
    this.set('closed')
  }
}
