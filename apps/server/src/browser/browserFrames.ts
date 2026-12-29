import type { BrowserLayout, BrowserLiveFrame } from '@ramu/shared/browserBridge'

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
const MAX_WIDTH = 1280
const MAX_HEIGHT = 800
/** When a page laid out again has shown no picture of its new size: ask once more, then take what comes. */
const RELAYOUT_RETRY_MS = 400
/** Pictures left out in a row before one is shown as it is, so a view can never stay still for good. */
const MAX_SKIPPED = 8

/** A JPEG's own size, read from its header; null when it does not say in its first bytes. */
function jpegSize(data: string): { width: number; height: number } | null {
  const bytes = Buffer.from(data.slice(0, 4096), 'base64')
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  for (let at = 2; at + 9 <= bytes.length && bytes[at] === 0xff; at += 2 + bytes.readUInt16BE(at + 2)) {
    const marker = bytes[at + 1]!
    if (marker >= 0xc0 && marker <= 0xc3)
      return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) }
  }
  return null
}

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
  private shown: BrowserLayout
  /** The page is being laid out at `shown`'s size: pictures of any other size are of the page before it. */
  private expecting = false
  private skipped = 0
  private retry: ReturnType<typeof setTimeout> | undefined
  /** `exact` when a frame's picture is known to have one pixel per page pixel, before it is made to fit. */
  constructor(
    private readonly protocol: FrameProtocol,
    private readonly options: { size?: { width: number; height: number }; exact?: boolean } = {},
  ) {
    this.shown = { layout: 1, ...(options.size ?? { width: 0, height: 0 }) }
  }

  /** The layout the page has now, which its next frame shows. */
  get page(): BrowserLayout {
    return this.shown
  }

  /** The page is about to be laid out at this size: from now on no frame of the old layout is given out. */
  relayout(size: { width: number; height: number }) {
    if (size.width === this.shown.width && size.height === this.shown.height) return
    clearTimeout(this.retry)
    this.shown = { layout: this.shown.layout + 1, width: size.width, height: size.height }
    this.expecting = true
    this.latest = null
  }

  /** The page has its new layout: asks for a picture at once, rather than when the page next changes by itself. */
  refresh() {
    clearTimeout(this.retry)
    if (!this.expecting || this.closed) return
    this.restart()
    this.retry = setTimeout(() => {
      if (!this.expecting || this.closed) return
      this.expecting = false
      this.restart()
    }, RELAYOUT_RETRY_MS)
    this.retry.unref?.()
  }

  private restart() {
    if (!this.off) return
    this.unacked = []
    void this.protocol.send('Page.startScreencast', this.settings()).catch(() => {})
  }

  /** Whether the picture shows the page at the size Chromium reports with it: right after a resize it can be older. */
  private current(data: string, width: number, height: number): boolean {
    if (this.expecting && (Math.abs(width - this.shown.width) > 1 || Math.abs(height - this.shown.height) > 1))
      return false
    const picture = jpegSize(data)
    if (!picture) return true
    const scale = Math.min(1, MAX_WIDTH / width, MAX_HEIGHT / height)
    return this.options.exact
      ? Math.abs(picture.width - width * scale) <= 2 && Math.abs(picture.height - height * scale) <= 2
      : Math.abs(picture.width * height - picture.height * width) <= 2 * Math.max(width, height)
  }

  async next(after: number): Promise<BrowserLiveFrame | null> {
    if (this.closed) throw new Error('That browser tab is closed.')
    if (this.requests >= 8) throw new Error('Too many viewers are watching this browser tab.')
    this.requests++
    clearTimeout(this.idle)
    try {
      await this.stopping
      if (this.closed) throw new Error('That browser tab is closed.')
      // Asked by a viewer of the page that was here before this one, whose pictures were numbered on their own.
      if (after > this.sequence) after = 0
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
      if (!this.current(frame.data, width, height) && ++this.skipped < MAX_SKIPPED)
        return this.ack([frame.sessionId], 0)
      this.skipped = 0
      if (this.expecting) {
        this.expecting = false
        clearTimeout(this.retry)
      } else if (Math.abs(width - this.shown.width) > 1 || Math.abs(height - this.shown.height) > 1)
        // Resized without being asked here, such as a pane on the computer.
        this.shown = { layout: this.shown.layout + 1, width, height }
      this.unacked.push(frame.sessionId)
      this.arrived = Date.now()
      this.latest = {
        mimeType: 'image/jpeg',
        data: frame.data,
        width,
        height,
        page: this.shown,
        sequence: ++this.sequence,
      }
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
    return {
      format: 'jpeg',
      quality: QUALITIES[this.quality],
      maxWidth: MAX_WIDTH,
      maxHeight: MAX_HEIGHT,
      everyNthFrame: 1,
    }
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
    clearTimeout(this.retry)
    for (const done of [...this.waiters]) done(new Error('That browser tab is closed.'))
    void this.stop()
  }
}

/** How long a page may take to say where something is; one that shows a dialog or still loads may never answer. */
const PAGE_ANSWER_MS = 700
/** What the page answered, or null once it took too long or could not. Its layout and a person's taps go on without. */
export function pageAnswer<T>(asked: Promise<T> | undefined): Promise<T | null> {
  if (!asked) return Promise.resolve(null)
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), PAGE_ANSWER_MS)
    timer.unref?.()
    void asked.then(resolve, () => resolve(null)).finally(() => clearTimeout(timer))
  })
}
