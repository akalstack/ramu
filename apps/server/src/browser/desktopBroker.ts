import { randomUUID } from 'node:crypto'
import type { BrowserAsk, BrowserBridgeCommand, BrowserBridgeRequest } from '@ramu/shared/browserBridge'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import type { HostedBrowserBackend } from './hostBrowser'

/** How long a run waits for the desktop app to come back, as after a dropped connection, before it moves on. */
const RECONNECT_GRACE_MS = 5000
const TABS_CLOSED =
  'That tab closed with the Ramu app on this computer. Nothing was done. Open the page again with browser_open.'
const BACKGROUND_NOTICE =
  "The Ramu app is closed on this computer, so this run uses Ramu's background browser. Its website sign-ins are separate from the app's: a site may ask to sign in again."
const RESTARTED_NOTICE =
  'The Ramu app on this computer restarted, and the tabs it had open closed with it. Open the pages you need again.'

/** Where one run's pages are. It stays there for the whole run, unless the app it used closes. */
interface RunRoute {
  browser: 'host' | 'desktop'
  /** The desktop app the run's tabs live in. A restarted app is another one, without those tabs. */
  clientId?: string
  /** Its tabs closed with the app and it opened none since, so no tab may stand in for the one it means. */
  lost: boolean
  /** What the agent is told once, with its next result. */
  notice?: string
}

const routeKey = (threadId: string, runId: string) => JSON.stringify([threadId, runId])

/** One explicitly attached local desktop. Disconnects fail pending work; operations are never replayed. */
export class DesktopBrowserBroker {
  /** The pages people were asked to act in and have not answered about, by request. */
  private readonly asks = new Map<string, BrowserAsk>()
  private readonly routes = new Map<string, RunRoute>()
  private detachedAt = -Infinity
  /** Runs waiting for a desktop that just went away to come back. */
  private readonly waiting = new Set<() => void>()
  private attachment: { clientId: string; token: string; ready: boolean } | null = null
  private pending = new Map<
    string,
    {
      clientId: string
      threadId: string
      runId: string
      viewer: boolean
      stream: boolean
      listing: boolean
      timer: NodeJS.Timeout
      resolve(value: unknown): void
      reject(error: Error): void
    }
  >()
  constructor(
    private readonly send: (clientId: string, request: BrowserBridgeRequest) => boolean,
    private readonly timeoutMs = 30000,
    private readonly hosted?: HostedBrowserBackend,
    /** Called when a desktop becomes ready or leaves, because the browser agents use may change with it. */
    private readonly availabilityChanged: () => void = () => {},
    private readonly graceMs = RECONNECT_GRACE_MS,
  ) {}

  /** The desktop currently attached, so a caller can tell whether it is still connected. */
  owner(): string | null {
    return this.attachment?.clientId ?? null
  }

  attach(clientId: string): { token: string } {
    if (this.attachment) {
      if (this.attachment.clientId !== clientId)
        throw new Error('Another desktop already owns the integrated browser connection.')
      this.detach(clientId)
    }
    const token = randomUUID()
    this.attachment = { clientId, token, ready: false }
    return { token }
  }

  ready(clientId: string, token: string) {
    if (this.attachment?.clientId !== clientId || this.attachment.token !== token)
      throw new Error('The browser connection is no longer active.')
    this.attachment.ready = true
    // It let go of these when it lost the connection.
    if (this.asks.size) this.tellAsks()
    for (const wake of [...this.waiting]) wake()
    this.availabilityChanged()
  }

  /** Whether the browser a run uses, or would use, is the background service's own. */
  private onHost(threadId: string, runId: string): boolean {
    return this.hosted?.selected() === true || this.routes.get(routeKey(threadId, runId))?.browser === 'host'
  }

  async prepare(threadId: string, runId: string): Promise<void> {
    if (this.onHost(threadId, runId)) await this.hosted!.prepare?.()
  }

  status(threadId: string, runId: string) {
    if (this.onHost(threadId, runId)) return this.hosted!.status()
    return { available: this.attachment?.ready === true, location: 'execution-host-desktop' as const }
  }

  detach(clientId: string) {
    if (this.attachment?.clientId !== clientId) return
    const wasReady = this.attachment.ready
    this.attachment = null
    if (wasReady) {
      this.detachedAt = performance.now()
      this.availabilityChanged()
    }
    for (const [id, operation] of this.pending) {
      clearTimeout(operation.timer)
      operation.reject(
        new Error(
          'The desktop browser disconnected. The operation may have run; inspect the page before trying another action.',
        ),
      )
      this.pending.delete(id)
    }
  }

  request(threadId: string, runId: string, command: BrowserBridgeCommand): Promise<unknown> {
    // A page in the background browser is reached there by its id, also by a run that started after the app opened.
    const key = routeKey(threadId, runId)
    let route = this.routes.get(key)
    if ('tabId' in command && this.hosted?.hasTab(threadId, command.tabId)) {
      if (route?.browser === 'host') route.lost = false
      return this.hosted.request(threadId, runId, command)
    }
    if (!route) {
      route = this.hosted?.selected()
        ? { browser: 'host', lost: false, ...(this.hosted.native() ? { notice: BACKGROUND_NOTICE } : {}) }
        : { browser: 'desktop', lost: false }
      this.routes.set(key, route)
    }
    if (route.browser === 'desktop' && !this.attachment?.ready && this.hosted)
      return this.afterReconnect(key, route).then(() => this.perform(route, threadId, runId, command))
    return this.perform(route, threadId, runId, command)
  }

  private async perform(
    route: RunRoute,
    threadId: string,
    runId: string,
    command: BrowserBridgeCommand,
  ): Promise<unknown> {
    if (route.browser === 'desktop') {
      const clientId = this.attachment?.clientId
      if (this.attachment?.ready && route.clientId !== clientId) {
        if (route.clientId) Object.assign(route, { lost: true, notice: RESTARTED_NOTICE })
        route.clientId = clientId
      }
    } else if (route.lost && 'tabId' in command) throw new Error(TABS_CLOSED)
    const value = await (route.browser === 'host'
      ? this.hosted!.request(threadId, runId, command)
      : this.dispatch(threadId, runId, command, false))
    if (command.kind === 'open') route.lost = false
    return value
  }

  /** Gives a desktop that just went away a moment to come back; then the run goes on in the background browser. */
  private async afterReconnect(key: string, route: RunRoute): Promise<void> {
    const left = this.graceMs - (performance.now() - this.detachedAt)
    if (left > 0)
      await new Promise<void>((resolve) => {
        const wake = () => {
          clearTimeout(timer)
          this.waiting.delete(wake)
          resolve()
        }
        const timer = setTimeout(wake, left)
        timer.unref?.()
        this.waiting.add(wake)
      })
    if (this.routes.get(key) !== route) throw new Error('The agent run stopped. Inspect the page before continuing.')
    if (this.attachment?.ready || route.browser === 'host') return
    Object.assign(route, { browser: 'host', lost: route.clientId !== undefined, notice: BACKGROUND_NOTICE })
  }

  /** Refuses to pick a tab for a run whose own closed with the app: another page must not take its action. */
  assertTabsKept(threadId: string, runId: string): void {
    if (this.routes.get(routeKey(threadId, runId))?.lost) throw new Error(TABS_CLOSED)
  }

  /** What the agent should know about its browser having changed, once. */
  takeNotice(threadId: string, runId: string): string | undefined {
    const route = this.routes.get(routeKey(threadId, runId))
    const notice = route?.notice
    if (route) route.notice = undefined
    return notice
  }

  /** The thread's open tabs in either browser, for a list of them; it starts no browser and settles no run's. */
  async tabs(threadId: string, runId: string): Promise<BrowserTabInfo[]> {
    const native = this.isReady()
      ? ((await this.dispatch(threadId, runId, { kind: 'list' }, false)) as BrowserTabInfo[])
      : []
    return [...native, ...(this.hosted?.tabs(threadId) ?? [])]
  }

  /** A paired device's view of the attached desktop's tabs. Never routed to the host runtime and never an agent run. */
  view(threadId: string, command: BrowserBridgeCommand): Promise<unknown> {
    return this.dispatch(threadId, 'viewer', command, true)
  }

  /** Whether a desktop is attached and ready to answer. */
  isReady(): boolean {
    return this.attachment?.ready === true
  }

  private dispatch(threadId: string, runId: string, command: BrowserBridgeCommand, viewer: boolean): Promise<unknown> {
    const attachment = this.attachment
    if (!attachment?.ready)
      return Promise.reject(new Error('The Ramu app closed on this computer. Open the page again.'))
    const stream = viewer && command.kind === 'viewer' && command.operation.op === 'nextFrame'
    // Listing the tabs changes nothing, answers at once and is read once per thread, so it takes no viewer's place.
    const listing = viewer && command.kind === 'viewer' && command.operation.op === 'list'
    const operations = [...this.pending.values()]
    const streaming = operations.filter((operation) => operation.stream).length
    const viewing = operations.filter((operation) => operation.viewer && !operation.stream && !operation.listing).length
    if (
      !listing &&
      (stream
        ? streaming >= 8
        : viewer
          ? viewing >= 3
          : operations.filter((operation) => !operation.viewer).length >= 8)
    )
      return Promise.reject(new Error('The browser is busy. Wait for the current operations to finish.'))
    const requestId = randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId)
        reject(
          new Error('The browser operation timed out and may have run. Inspect the page before trying another action.'),
        )
      }, this.timeoutMs)
      timer.unref?.()
      this.pending.set(requestId, {
        clientId: attachment.clientId,
        threadId,
        runId,
        viewer,
        stream,
        listing,
        timer,
        resolve,
        reject,
      })
      try {
        if (
          !this.send(attachment.clientId, {
            requestId,
            clientId: attachment.clientId,
            threadId,
            runId,
            expiresAt: Date.now() + this.timeoutMs,
            command,
          })
        )
          this.detach(attachment.clientId)
      } catch {
        this.detach(attachment.clientId)
      }
    })
  }

  endRun(threadId: string, runId: string) {
    this.routes.delete(routeKey(threadId, runId))
    this.hosted?.endRun(threadId, runId)
    for (const [id, operation] of this.pending) {
      if (operation.threadId !== threadId || operation.runId !== runId) continue
      clearTimeout(operation.timer)
      this.pending.delete(id)
      operation.reject(new Error('The agent run stopped. Inspect the page before continuing.'))
    }
    this.tell(threadId, runId, { kind: 'end' })
  }

  /** The run waits for the person, so the pages it was using are free for them at once. */
  rest(threadId: string, runId: string) {
    this.hosted?.rest?.(threadId, runId)
    if (this.attachment?.ready) this.tell(threadId, runId, { kind: 'rest' })
  }

  /** An agent asked the person to act in a page, so it is theirs until `answered`. */
  ask(ask: BrowserAsk) {
    this.asks.set(ask.id, ask)
    this.tellAsks()
  }

  /** The person answered, or the question ended without an answer. Done gives the page back to the run at once. */
  answered(id: string, done: boolean) {
    const ask = this.asks.get(id)
    if (!ask) return
    this.asks.delete(id)
    this.tellAsks(done ? ask : undefined)
  }

  private tellAsks(done?: BrowserAsk) {
    const asks = [...this.asks.values()]
    this.hosted?.asked?.(asks, done)
    if (this.attachment?.ready)
      this.tell(done?.threadId ?? 'asked', done?.runId ?? 'asked', { kind: 'asked', asks, ...(done ? { done } : {}) })
  }

  /** Something the desktop only needs to know: nothing waits for its answer. */
  private tell(threadId: string, runId: string, command: BrowserBridgeCommand) {
    const attachment = this.attachment
    if (!attachment) return
    try {
      this.send(attachment.clientId, {
        requestId: randomUUID(),
        clientId: attachment.clientId,
        threadId,
        runId,
        expiresAt: Date.now() + this.timeoutMs,
        command,
      })
    } catch {
      this.detach(attachment.clientId)
    }
  }

  reply(clientId: string, token: string, requestId: string, value: unknown, error?: string): void {
    if (this.attachment?.clientId !== clientId || this.attachment.token !== token)
      throw new Error('The browser connection is no longer active.')
    const operation = this.pending.get(requestId)
    if (!operation || operation.clientId !== clientId) return // A late response never resurrects a timed-out operation.
    clearTimeout(operation.timer)
    this.pending.delete(requestId)
    if (error) operation.reject(new Error(error.slice(0, 500)))
    else {
      try {
        if ((JSON.stringify(value)?.length ?? 0) > 200000)
          operation.reject(new Error('The browser response was too large.'))
        else operation.resolve(value)
      } catch {
        operation.reject(new Error('The browser returned an invalid response.'))
      }
    }
  }
}
