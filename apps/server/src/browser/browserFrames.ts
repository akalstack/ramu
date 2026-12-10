import type { BrowserLiveFrame } from '@ramu/shared/browserBridge'

export interface CompositorFrame {
  data: string
  sessionId: number
  metadata: { deviceWidth: number; deviceHeight: number }
}
export interface FrameProtocol {
  send(method: string, params?: Record<string, unknown>): Promise<unknown>
  listen(receive: (frame: CompositorFrame) => void): () => void
}

const MAX_FRAME_CHARS = 180_000
const FRAME_INTERVAL_MS = 33
/** JPEG qualities to try in turn when a page's frames encode larger than a viewer can be sent. */
const QUALITIES = [60, 40, 25] as const

/** One private compositor feed per tab. Keep only the newest frame, never a video backlog. */
export class BrowserFrames {
  private latest: BrowserLiveFrame | null = null
  private sequence = 0
  /** Frames Chromium still waits on. They are acknowledged once a viewer has taken one, so capture keeps a viewer's pace. */
  private unacked: number[] = []
  private arrived = 0
  private quality = 0
  private running: Promise<void> | null = null
  private closed = false
  private requests = 0
  private failure: Error | null = null
  private stopping: Promise<void> | null = null
  private off: (() => void) | null = null
  private idle: ReturnType<typeof setTimeout> | undefined
  private readonly acks = new Set<ReturnType<typeof setTimeout>>()
  private readonly waiters = new Set<(error?: Error) => void>()
  constructor(private readonly protocol: FrameProtocol) {}

  async next(after: number): Promise<BrowserLiveFrame | null> {
    if (this.closed) throw new Error('That browser tab is closed.')
    if (this.requests >= 8) throw new Error('Too many viewers are watching this browser tab.')
    this.requests++
    clearTimeout(this.idle)
    try {
      await this.stopping
      if (this.closed) throw new Error('That browser tab is closed.')
      this.running ??= this.start()
      await this.running
      if (this.closed) throw new Error('That browser tab is closed.')
      if (this.failure) throw this.failure
      if (!this.latest || this.latest.sequence <= after) {
        await new Promise<void>((resolve, reject) => {
          const done = (error?: Error) => {
            clearTimeout(timer)
            this.waiters.delete(done)
            if (error) reject(error)
            else resolve()
          }
          const timer = setTimeout(done, 1000)
          this.waiters.add(done)
        })
      }
      if (this.failure) throw this.failure
      if (!this.latest || this.latest.sequence <= after) return null
      this.acknowledge()
      return this.latest
    } finally {
      // No viewer has asked again: stop capture, including when a client disappeared without disconnecting.
      clearTimeout(this.idle)
      if (--this.requests === 0 && !this.closed) {
        this.idle = setTimeout(() => void this.stop(), 1500)
        this.idle.unref?.()
      }
    }
  }

  private async start() {
    this.failure = null
    this.quality = 0
    this.off = this.protocol.listen((frame) => {
      if (this.closed) return
      const { deviceWidth: width, deviceHeight: height } = frame.metadata
      if (!frame.data || frame.data.length > MAX_FRAME_CHARS || !(width > 0 && height > 0)) {
        // A frame nobody is shown still holds Chromium's capture until it is acknowledged.
        this.ack([frame.sessionId], 0)
        if (frame.data && width > 0 && height > 0 && this.quality < QUALITIES.length - 1) {
          // A detailed page encodes too large: capture at a lower quality instead of losing the live view.
          this.quality++
          void this.protocol.send('Page.startScreencast', this.settings()).catch(() => {})
          return
        }
        this.failure = new Error('The live browser frame is unavailable.')
        for (const done of [...this.waiters]) done(this.failure)
        return
      }
      this.unacked.push(frame.sessionId)
      this.arrived = Date.now()
      this.latest = { mimeType: 'image/jpeg', data: frame.data, width, height, sequence: ++this.sequence }
      for (const done of [...this.waiters]) done()
    })
    try {
      await this.protocol.send('Page.startScreencast', this.settings())
    } catch (error) {
      this.off?.()
      this.off = null
      this.running = null
      throw error
    }
  }

  private settings() {
    return { format: 'jpeg', quality: QUALITIES[this.quality], maxWidth: 1280, maxHeight: 800, everyNthFrame: 1 }
  }

  /** A viewer took the newest frame: let Chromium capture the next, at most about 30 times a second. */
  private acknowledge() {
    if (!this.unacked.length) return
    this.ack(this.unacked.splice(0), Math.max(0, this.arrived + FRAME_INTERVAL_MS - Date.now()))
  }

  private ack(sessionIds: number[], delay: number) {
    const ack = setTimeout(() => {
      this.acks.delete(ack)
      for (const sessionId of sessionIds)
        void this.protocol.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    }, delay)
    this.acks.add(ack)
  }

  private async stop() {
    const running = this.running
    if (!running || this.stopping) return this.stopping
    this.running = null
    // Keep start/stop serialized. A returning viewer starts a fresh feed after the stop finishes.
    this.off?.()
    this.off = null
    for (const ack of this.acks) clearTimeout(ack)
    this.acks.clear()
    this.unacked = []
    this.latest = null
    for (const done of [...this.waiters]) done()
    const stopping = running
      .catch(() => {})
      .then(() => this.protocol.send('Page.stopScreencast'))
      .then(
        () => {},
        () => {},
      )
    this.stopping = stopping
    await stopping
    if (this.stopping === stopping) this.stopping = null
  }

  close() {
    this.closed = true
    clearTimeout(this.idle)
    for (const done of [...this.waiters]) done(new Error('That browser tab is closed.'))
    void this.stop()
  }
}
