import type { BrowserHumanInput, BrowserLiveFrame, BrowserScreenshot } from './browserBridge'
import type { BrowserTabInfo } from './types/browser'

/** The host refused a person's input before running it: control moved to a new generation or was paused. */
export const BROWSER_INPUT_REFUSED = 'Browser control changed. Refresh before sending input.'
/** The host refused a person's input before running it while the agent's last action settles. */
export const BROWSER_INPUT_BUSY = 'Wait for the current browser action to finish.'
const QUEUE_CLOSED = 'Browser control changed. Take over to continue.'
const QUEUE_FULL = 'Wait for the browser to catch up.'

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Whether an input failed only because control changed or the page was still busy. The viewer's control line already
 * says who controls the page, so these are not shown as errors.
 */
export function browserControlNotice(error: unknown): boolean {
  const message = messageOf(error)
  return [BROWSER_INPUT_REFUSED, BROWSER_INPUT_BUSY, QUEUE_CLOSED, QUEUE_FULL, 'Browser control changed.'].some(
    (notice) => message.includes(notice),
  )
}

/** Refusals of a page read that ran nothing: the page was changing, or something else was reading or acting. */
const PAGE_CHANGING =
  /Wait for the (current )?browser|page or its controller changed|Cannot find context|context was destroyed/i

/** Reads the page, again after a moment when it changed meanwhile: the person asked for the page, whichever is there. */
export async function readSettled<T>(
  read: () => Promise<T>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await read()
    } catch (error) {
      if (attempt >= 12 || !PAGE_CHANGING.test(messageOf(error))) throw error
      await wait(Math.min(100 * attempt, 500))
    }
  }
}

/**
 * Counts what a viewer reads by itself, such as pictures and the list of tabs. One miss is a page that changed at that
 * moment and is read again quietly; only a second in a row is something to tell the person.
 */
export class QuietReads {
  private missed = false
  worked() {
    this.missed = false
  }
  /** Whether to say so. */
  failed(): boolean {
    const again = this.missed
    this.missed = true
    return again
  }
}

/** How long a viewer shows screenshots before it asks for live frames again. */
const LIVE_RETRY_MS = 10_000

/** One outstanding frame request: the host keeps the newest frame and slow connections skip older ones. */
export function watchBrowserFrames(options: {
  next(after: number): Promise<BrowserLiveFrame | null>
  fallback(): Promise<BrowserScreenshot>
  show(frame: BrowserScreenshot): void
  ready(value: boolean): void
  error(message: string): void
  /** The page is shown from slower screenshots because live frames were too heavy, or live again. */
  reduced?(value: boolean): void
}) {
  let stopped = false
  let after = 0
  let fallback = false
  let fallbackSince = 0
  let hasFrame = false
  const reads = new QuietReads()
  // Said once when screenshots take over, and once when a live frame comes back, so a retry that fails does not blink.
  let reduced = false
  let watchdog: ReturnType<typeof setTimeout>
  let timer: ReturnType<typeof setTimeout>
  const run = async () => {
    const start = Date.now()
    // A page that was too heavy to stream may have changed, and the host may have lowered its capture quality.
    if (fallback && start - fallbackSince >= LIVE_RETRY_MS) fallback = false
    let delay = fallback ? 750 : 33
    watchdog = setTimeout(() => {
      if (!stopped) {
        options.ready(false)
        options.error('The browser connection is slow. Waiting for a fresh frame…')
      }
    }, 5000)
    try {
      const frame = fallback ? await options.fallback() : await options.next(after)
      if (stopped) return
      reads.worked()
      if (frame) {
        if ('sequence' in frame && typeof frame.sequence === 'number') after = frame.sequence
        options.show(frame)
        hasFrame = true
        if (reduced && !fallback) options.reduced?.((reduced = false))
      }
      options.ready(hasFrame)
      options.error('')
    } catch (error) {
      if (stopped) return
      const message = error instanceof Error ? error.message : String(error)
      // A runtime without a compositor feed keeps the screenshot viewer.
      if (
        /Live browser frames are unavailable|live browser frame is unavailable|startScreencast.*(wasn't found|not found|not supported)/i.test(
          message,
        )
      ) {
        if (!fallback) fallbackSince = Date.now()
        if (!reduced) options.reduced?.((reduced = true))
        fallback = true
        delay = 750
      } else if (
        /Browser control changed|Wait for the (current browser (action|operation)|browser page to finish)/i.test(
          message,
        )
      ) {
        // Control changed hands mid-request, the agent is acting or the page is loading: the next frame comes in the new state.
        delay = 150
      } else if (!reads.failed()) delay = 150
      else {
        options.ready(false)
        options.error(message)
        delay = 750
      }
    } finally {
      clearTimeout(watchdog)
      if (!stopped) timer = setTimeout(() => void run(), Math.max(0, delay - (Date.now() - start)))
    }
  }
  void run()
  return () => {
    stopped = true
    clearTimeout(timer)
    clearTimeout(watchdog)
  }
}

interface PendingInput {
  input: BrowserHumanInput
  resolve(): void
  reject(error: Error): void
}

/** Serialize human input without disabling gestures. Merge only adjacent wheel deltas, preserving click/key order. */
export class BrowserInputQueue {
  private readonly pending: PendingInput[] = []
  private sending = false
  private queued = 0
  private closed = false
  constructor(private readonly send: (input: BrowserHumanInput) => Promise<void>) {}

  /** Stopped after a failed input, or closed: it takes nothing more. */
  get done() {
    return this.closed
  }

  push(input: BrowserHumanInput): Promise<void> {
    if (this.closed) return Promise.reject(new Error(QUEUE_CLOSED))
    if (this.queued >= 256) return Promise.reject(new Error(QUEUE_FULL))
    this.queued++
    return new Promise<void>((resolve, reject) => {
      const last = this.pending.at(-1)
      if (
        input.kind === 'scroll' &&
        last?.input.kind === 'scroll' &&
        Math.abs(input.x + last.input.x) <= 2000 &&
        Math.abs(input.y + last.input.y) <= 2000
      ) {
        // Where the finger is now, and the picture that place is on, go together.
        last.input = { ...(input.at ? input : last.input), x: last.input.x + input.x, y: last.input.y + input.y }
        const previousResolve = last.resolve,
          previousReject = last.reject
        last.resolve = () => {
          previousResolve()
          resolve()
        }
        last.reject = (error) => {
          previousReject(error)
          reject(error)
        }
      } else if (
        // Typing arrives a key at a time; adjacent text goes as one input, as the host takes it.
        input.kind === 'text' &&
        last?.input.kind === 'text' &&
        last.input.text.length + input.text.length <= 2000
      ) {
        last.input = { kind: 'text', text: last.input.text + input.text }
        const previousResolve = last.resolve,
          previousReject = last.reject
        last.resolve = () => {
          previousResolve()
          resolve()
        }
        last.reject = (error) => {
          previousReject(error)
          reject(error)
        }
      } else this.pending.push({ input, resolve, reject })
      void this.drain()
    }).finally(() => {
      this.queued--
    })
  }
  private async drain() {
    if (this.sending || this.closed) return
    this.sending = true
    try {
      while (!this.closed && this.pending.length) {
        const entry = this.pending.shift()!
        try {
          await this.send(entry.input)
          entry.resolve()
        } catch (error) {
          const failure = error instanceof Error ? error : new Error(String(error))
          entry.reject(failure)
          // An uncertain input is never replayed; stop the sequence so a failed click cannot redirect later typing.
          this.close(failure)
        }
      }
    } finally {
      this.sending = false
    }
  }
  close(error = new Error(QUEUE_CLOSED)) {
    this.closed = true
    for (const entry of this.pending.splice(0)) entry.reject(error)
  }
}

/**
 * A person's input to a tab they control, recovering from refusals that ran nothing: after a moment's busy it tries
 * again, and when the host moved control to a new generation that is still this device's (a dropped connection
 * pauses it) it takes that generation and sends the input once more. Control held by the agent or another device is
 * never taken back. A generation change this viewer did not make starts a new queue, so no input crosses into
 * another stretch of control.
 */
export class BrowserViewerInput {
  private queue: BrowserInputQueue
  constructor(
    private generation: number,
    private readonly host: {
      send(generation: number, input: BrowserHumanInput): Promise<void>
      /** The tab as the host sees it for this device now. */
      tab(): Promise<BrowserTabInfo | undefined>
      /** Takes this device's paused control back up. */
      resume(): Promise<BrowserTabInfo>
    },
    private readonly wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  ) {
    this.queue = new BrowserInputQueue((input) => this.send(input))
  }

  private async send(input: BrowserHumanInput) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.host.send(this.generation, input)
      } catch (error) {
        const message = messageOf(error)
        if (attempt >= 4) throw error
        if (message.includes(BROWSER_INPUT_BUSY)) {
          await this.wait(150 * (attempt + 1))
          continue
        }
        if (!message.includes(BROWSER_INPUT_REFUSED)) throw error
        const tab = await this.host.tab()
        if (tab?.pausedHere) this.generation = (await this.host.resume()).generation
        else if (tab?.controlledHere) this.generation = tab.generation
        else throw error
      }
    }
  }

  /** The generation the host reports. */
  sync(generation: number) {
    // Generations only grow: an answer read before this viewer took a newer one changes nothing.
    if (generation <= this.generation) return
    this.generation = generation
    this.queue.close()
    this.queue = new BrowserInputQueue((input) => this.send(input))
  }

  /** After an input failed, the inputs queued behind it were dropped; a new gesture starts afresh. */
  push(input: BrowserHumanInput): Promise<void> {
    if (this.queue.done && !this.closed) this.queue = new BrowserInputQueue((next) => this.send(next))
    return this.queue.push(input)
  }

  private closed = false
  close() {
    this.closed = true
    this.queue.close()
  }
}
