import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import type {
  BrowserAsk,
  BrowserBridgeCommand,
  BrowserBridgeRequest,
  BrowserHumanInput,
  BrowserLayout,
  BrowserTabAdjust,
} from '@ramu/shared/browserBridge'
import { BrowserProfiles } from './browserProfiles'
import { BrowserImporter, type ImportSourceId } from './browserImport'
import { browserImportSources } from './browserImportSources'
import { BrowserRuntime } from './browserRuntime'
import { ViewerPresence } from './viewerPresence'
import { executeBrowserBridge } from './browserBridge'
import { HostGuestFactory } from './hostGuest'
import { BrowserDownloads } from './browserDownloads'
import { randomUUID } from 'node:crypto'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'

const HOST = 'execution-host'
/** A viewer frame larger than this (base64 characters, about 3 MB of image) is refused rather than streamed to a phone. */
export const MAX_VIEWER_FRAME_CHARS = 4 * 1024 * 1024
export interface HostedBrowserBackend {
  prepare?(): Promise<void>
  selected(): boolean
  /** Whether a desktop app's own browser is used instead while one is open. */
  native(): boolean
  /** Whether a thread has this tab open here; never starts the browser. */
  hasTab(threadId: string, tabId: string): boolean
  tabs(threadId: string): BrowserTabInfo[]
  status(): { available: boolean; location: 'execution-host-chromium'; reason?: string }
  request(threadId: string, runId: string, command: BrowserBridgeCommand): Promise<unknown>
  endRun(threadId: string, runId: string): void
  /** The run waits for the person, so its pages are free for them. */
  rest?(threadId: string, runId: string): void
  /** The pages the person was asked to act in, which are theirs until they answer. */
  asked?(asks: readonly BrowserAsk[], done?: BrowserAsk): void
}
/** Host-owned browser. Paired owner devices share terminal-style access; tabs remain scoped to their thread. */
export type BrowserEngine = 'auto' | 'chromium'
export class HostBrowser implements HostedBrowserBackend {
  /** `auto` uses the desktop app's own native browser while it is connected; `chromium` always uses this host's. */
  private engine: BrowserEngine = 'auto'
  private nativeAvailable: () => boolean = () => false
  private readonly profiles: BrowserProfiles
  private factory?: HostGuestFactory
  private runtime?: BrowserRuntime
  private preparation?: Promise<void>
  private setupEpoch = 0
  private setupAbort?: AbortController
  private reason = 'The browser starts automatically when you open a tab.'
  private readonly grants = new Map<string, { device: string; thread: string; expires: number }>()
  private readonly presence = new ViewerPresence((device) => {
    this.runtime?.controllerDisconnected(device)
    this.frameTimes.delete(device)
  })
  private captures = 0
  private readonly liveRequests = new Set<string>()
  private readonly viewerEpoch = new Map<string, number>()
  private readonly frameTimes = new Map<string, number>()
  private readonly pending = new Map<symbol, { thread: string; run: string; cancel(): void }>()
  private readonly profileReviews = new Map<
    string,
    { id: string; name: string; remove: boolean; tabs: string; expires: number }
  >()
  constructor(
    private readonly root: string,
    private readonly changed: () => void,
    private readonly present: (tab: BrowserTabInfo) => void = () => {},
    private readonly ownerDevice: (device: string) => boolean = () => false,
  ) {
    this.profiles = new BrowserProfiles(join(root, 'profiles.json'))
    try {
      this.engine = readFileSync(join(root, 'engine'), 'utf8') === 'chromium' ? 'chromium' : 'auto'
    } catch {}
  }
  /** Tells the host when a native desktop browser is connected, so `auto` can prefer it. */
  useNativeWhen(available: () => boolean) {
    this.nativeAvailable = available
  }
  /** Whether the browser agents and viewers use is this host's Chromium rather than the connected desktop's. */
  selected() {
    return this.engine === 'chromium' || !this.nativeAvailable()
  }
  native() {
    return this.engine === 'auto'
  }
  /** Re-announces which browser is in use, after a desktop connects or leaves. */
  announce() {
    this.changed()
  }
  setEngine(engine: BrowserEngine) {
    if (engine !== 'auto' && engine !== 'chromium') throw new Error('Choose Automatic or Host Chromium.')
    mkdirSync(this.root, { recursive: true, mode: 0o700 })
    writeFileSync(join(this.root, 'engine'), engine, { mode: 0o600 })
    this.engine = engine
    this.changed()
  }
  async prepare(): Promise<void> {
    await this.setup()
  }
  status() {
    return {
      available: !!this.runtime,
      engine: this.engine,
      selected: this.selected(),
      location: 'execution-host-chromium' as const,
      ...(!this.runtime ? { reason: this.reason } : {}),
    }
  }
  /**
   * Starts the browser for a device that gives up on an answer after a while. A first download goes on after this says
   * so, and the device's next try finds it done.
   */
  async prepareForViewer(): Promise<void> {
    let timer: NodeJS.Timeout | undefined
    const slow = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('The browser is being set up on this host for the first time. Try again in a minute.')),
        25_000,
      )
      timer.unref()
    })
    const setup = this.setup()
    await Promise.race([setup, slow]).finally(() => clearTimeout(timer))
  }
  setup(): Promise<void> {
    this.preparation ??= this.initialize().finally(() => {
      this.preparation = undefined
    })
    return this.preparation
  }
  private async initialize(): Promise<void> {
    if (this.runtime) return
    const abort = new AbortController()
    this.setupAbort = abort
    const epoch = this.setupEpoch
    try {
      // Use an explicitly administered path or Playwright's installed compatible Chromium, never an agent path.
      const executable =
        process.env.RAMU_BROWSER_EXECUTABLE || (await import('playwright-core')).chromium.executablePath()
      if (!existsSync(executable)) {
        if (process.env.RAMU_BROWSER_EXECUTABLE)
          throw new Error(
            'RAMU_BROWSER_EXECUTABLE does not name an installed browser. Correct it on the owning host and retry Setup.',
          )
        this.reason = 'Downloading compatible Chromium on the execution host…'
        this.changed()
        const cli = join(dirname(createRequire(import.meta.url).resolve('playwright-core/package.json')), 'cli.js')
        await new Promise<void>((resolve, reject) => {
          const child = spawn(process.execPath, [cli, 'install', 'chromium'], {
            stdio: 'ignore',
            windowsHide: true,
            timeout: 10 * 60_000,
            signal: abort.signal,
            env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
          })
          child.once('error', () =>
            reject(new Error('Chromium download could not start. Retry Setup on the owning host.')),
          )
          child.once('exit', (code) =>
            code === 0
              ? resolve()
              : reject(
                  new Error(
                    'Chromium installation did not finish. Check host storage and network access, then retry Setup.',
                  ),
                ),
          )
        })
        if (!existsSync(executable))
          throw new Error('The Chromium installer finished without its executable. Retry Setup on the owning host.')
      }
      const factory = new HostGuestFactory(join(this.root, 'profiles'), executable)
      try {
        await factory.preflight()
      } catch {
        await factory.close()
        throw new Error(
          'Chromium could not start with its sandbox enabled. Check host permissions and dependencies, then retry Setup.',
        )
      }
      if (epoch !== this.setupEpoch) {
        await factory.close()
        throw new Error('Host browser setup was cancelled.')
      }
      this.factory = factory
      this.runtime = new BrowserRuntime(
        factory,
        () => this.profiles.ids(),
        this.changed,
        (id) => !this.profiles.isBusy(id),
        new BrowserDownloads(join(this.root, 'downloads'), this.changed),
      )
      this.runtime.startIdleSweep()
      this.runtime.setLowMemory(this.lowMemory)
      // A copy the person never kept before a restart is not left behind.
      void this.imports().cleanup()
      this.reason = ''
      this.changed()
    } catch (error) {
      this.reason = error instanceof Error ? error.message : String(error)
      throw error
    } finally {
      if (this.setupAbort === abort) this.setupAbort = undefined
    }
  }
  private ready(): BrowserRuntime {
    if (!this.runtime) throw new Error(this.reason)
    return this.runtime
  }
  async request(threadId: string, runId: string, command: BrowserBridgeCommand): Promise<unknown> {
    if (this.pending.size >= 8) throw new Error('The host browser is busy. Wait for its current operations.')
    return new Promise((resolve, reject) => {
      const key = Symbol()
      const finish = (error?: Error, value?: unknown) => {
        if (!this.pending.delete(key)) return
        clearTimeout(timer)
        if (error) reject(error)
        else resolve(value)
      }
      let timer: NodeJS.Timeout | undefined
      this.pending.set(key, {
        thread: threadId,
        run: runId,
        cancel: () => finish(new Error('The browser run ended. Inspect before acting again.')),
      })
      void this.prepare()
        .then(() => {
          if (!this.pending.has(key)) return
          // Counted from here: the first use may download Chromium, which takes longer than any action may.
          timer = setTimeout(
            () => finish(new Error('The browser operation timed out and may have run. Inspect before acting again.')),
            30_000,
          )
          timer.unref()
          return executeBrowserBridge(
            this.ready(),
            HOST,
            {
              requestId: 'host-runtime',
              clientId: 'host-runtime',
              threadId,
              runId,
              expiresAt: Date.now() + 30_000,
              command,
            } satisfies BrowserBridgeRequest,
            () => this.profiles.catalog(),
          )
        })
        .then(
          (value) => {
            if (this.pending.has(key)) {
              if (command.kind === 'present' && value) this.present(value as BrowserTabInfo)
              else if (command.kind === 'open' && command.presentation === 'foreground' && value)
                this.present((value as { tab: BrowserTabInfo }).tab)
            }
            finish(undefined, value)
          },
          (error) => finish(error instanceof Error ? error : new Error('Browser operation failed.')),
        )
    })
  }
  /** How many tabs a thread has open here; a browser that never started has none. */
  threadTabs(threadId: string): number {
    return this.tabs(threadId).length
  }
  tabs(threadId: string): BrowserTabInfo[] {
    return this.runtime?.list({ hostId: HOST, threadId }) ?? []
  }
  hasTab(threadId: string, tabId: string): boolean {
    return this.tabs(threadId).some((tab) => tab.id === tabId)
  }
  /** The host's memory reading: while it is low, idle threads' background tabs are set aside and the tab limit drops. */
  setLowMemory(low: boolean): void {
    this.lowMemory = low
    this.runtime?.setLowMemory(low)
  }
  private lowMemory = false
  /** Closes every tab a thread has, when it is done. */
  closeThread(threadId: string): void {
    const runtime = this.runtime
    if (!runtime) return
    for (const tab of runtime.list({ hostId: HOST, threadId })) runtime.close(tab.id)
  }
  endRun(threadId: string, runId: string): void {
    for (const operation of [...this.pending.values()])
      if (operation.thread === threadId && operation.run === runId) operation.cancel()
    this.runtime?.endRun({ hostId: HOST, threadId, runId })
  }
  rest(threadId: string, runId: string): void {
    this.runtime?.agentRests({ hostId: HOST, threadId }, runId)
  }
  asked(asks: readonly BrowserAsk[], done?: BrowserAsk): void {
    this.runtime?.holdForPerson(HOST, asks, done)
  }
  catalog() {
    return this.profiles.catalog()
  }
  createProfile(name: string) {
    const profile = this.profiles.create(name)
    this.changed()
    return profile
  }
  renameProfile(id: string, name: string) {
    this.profiles.rename(id, name)
    this.changed()
  }
  private async clearProfileData(id: string): Promise<void> {
    if (this.factory) await this.factory.clearProfile(id)
    else await rm(join(this.root, 'profiles', id), { recursive: true, force: true })
  }
  private importer?: BrowserImporter
  /** Copies sign-ins from this host's own browsers into a profile; cookie values never leave this process. */
  private imports(): BrowserImporter {
    this.importer ??= new BrowserImporter({
      profiles: this.profiles,
      home: homedir(),
      setCookie: (id, cookie) => {
        if (!this.factory) throw new Error(this.reason)
        return this.factory.importCookie(id, cookie)
      },
      cookies: (id) => {
        if (!this.factory) throw new Error(this.reason)
        return this.factory.cookies(id)
      },
      removeCookie: (id, cookie) => {
        if (!this.factory) throw new Error(this.reason)
        return this.factory.removeCookie(id, cookie)
      },
      countCookies: (id) => this.factory?.countCookies(id) ?? Promise.resolve(0),
      flush: (id) => this.factory?.flushProfile(id) ?? Promise.resolve(),
      clearData: (id) => this.clearProfileData(id),
    })
    return this.importer
  }
  importSources() {
    return browserImportSources()
  }
  importProfiles(source: ImportSourceId) {
    return this.imports().profiles(source)
  }
  importInspect(source: ImportSourceId, profileId: string) {
    return this.imports().inspect(source, profileId)
  }
  importCancel(token: string) {
    this.imports().cancel(token)
  }
  async importRun(...request: Parameters<BrowserImporter['run']>) {
    // The copy writes into Chromium's own profile directory, so the browser has to be installed and running.
    await this.prepare()
    const staged = await this.imports().run(...request)
    this.changed()
    return staged
  }
  async importCheck(token: unknown, domains: unknown, profileId: string) {
    await this.prepare()
    try {
      return await this.imports().check(token, domains, profileId)
    } finally {
      // Reading started the profile's browser; without tabs in it nothing else would close it.
      await this.factory?.flushProfile(profileId).catch(() => {})
    }
  }
  importWebsites(profileId: string) {
    return this.imports().websites(profileId)
  }
  async importRemove(profileId: string) {
    await this.prepare()
    await this.imports().removeImported(profileId)
    this.changed()
  }
  importKeep(profileId: string) {
    const kept = this.imports().keep(profileId)
    this.changed()
    return kept
  }
  async importDiscard(profileId: string) {
    await this.imports().discard(profileId)
    this.changed()
  }
  /** Open tabs of a profile as a stable key. Without a running browser there are none, and its data can still be cleared. */
  private profileTabs(id: string): string {
    return (this.runtime?.list() ?? [])
      .filter((tab) => tab.profileId === id)
      .map((tab) => tab.id)
      .sort()
      .join(',')
  }
  reviewProfile(id: string, remove: boolean) {
    if (remove) this.profiles.requireCustom(id)
    const profile = this.catalog().profiles.find((profile) => profile.id === id && !profile.temporary)
    if (!profile) throw new Error('Choose a persistent browser profile.')
    for (const [token, review] of this.profileReviews)
      if (review.expires < Date.now()) this.profileReviews.delete(token)
    if (this.profileReviews.size >= 20) throw new Error('Finish the pending profile reviews first.')
    const tabs = this.profileTabs(id)
    const token = randomUUID()
    this.profileReviews.set(token, { id, name: profile.name, remove, tabs, expires: Date.now() + 5 * 60_000 })
    return { token, id, name: profile.name, tabs: tabs ? tabs.split(',').length : 0, remove }
  }
  async confirmProfile(token: string, resetDefault: (id: string) => Promise<void>): Promise<void> {
    const review = this.profileReviews.get(token)
    this.profileReviews.delete(token)
    if (!review || review.expires < Date.now()) throw new Error('Review this profile change again.')
    const runtime = this.runtime
    if (
      this.profileTabs(review.id) !== review.tabs ||
      this.catalog().profiles.find((profile) => profile.id === review.id)?.name !== review.name
    )
      throw new Error('The profile or its tabs changed. Review the action again.')
    await this.profiles.withLock(review.id, async () => {
      const clear = async () => {
        await this.clearProfileData(review.id)
        if (review.remove) {
          await resetDefault(review.id)
          this.profiles.remove(review.id)
        } else this.profiles.forgetImports(review.id)
      }
      await (runtime ? runtime.withClosedProfile(review.id, clear) : clear())
    })
    this.changed()
  }
  downloads(device: string, thread: string) {
    return this.authorized(device, thread).listDownloads({ hostId: HOST, threadId: thread })
  }
  allowDownload(device: string, thread: string, tabId: string) {
    return this.controlled(device, thread, tabId).prepareHumanDownload(tabId, { hostId: HOST, threadId: thread })
  }
  readDownload(device: string, thread: string, downloadId: string, offset: number) {
    return this.authorized(device, thread).readDownloadAsHuman(downloadId, { hostId: HOST, threadId: thread }, offset)
  }
  cancelDownload(device: string, thread: string, downloadId: string) {
    return this.authorized(device, thread).cancelDownload(downloadId, { hostId: HOST, threadId: thread })
  }
  async open(device: string, thread: string, url: string, profileId?: string) {
    const runtime = this.authorized(device, thread)
    this.presence.seen(device)
    return runtime.open({ hostId: HOST, threadId: thread }, url, profileId, { kind: 'human', deviceId: device })
  }
  /** The person acting on a tab nobody drives takes it in the same step; one an agent is driving stays with it. */
  private controlled(device: string, thread: string, tabId: string) {
    this.authorized(device, thread).claimForHuman(tabId, device, { hostId: HOST, threadId: thread })
    return this.held(device, thread, tabId)
  }
  private held(device: string, thread: string, tabId: string) {
    const runtime = this.authorized(device, thread)
    runtime.requireHumanDevice(tabId, device, { hostId: HOST, threadId: thread })
    this.presence.seen(device)
    return runtime
  }
  closeTab(device: string, thread: string, tabId: string): void {
    const runtime = this.authorized(device, thread)
    runtime.closeForViewer(tabId, { hostId: HOST, threadId: thread })
    this.presence.seen(device)
  }
  history(device: string, thread: string, tabId: string, direction: 'back' | 'forward' | 'reload') {
    return this.controlled(device, thread, tabId)[direction](tabId)
  }
  adjust(device: string, thread: string, tabId: string, change: BrowserTabAdjust) {
    return this.controlled(device, thread, tabId).adjustAsHuman(tabId, device, change, {
      hostId: HOST,
      threadId: thread,
    })
  }
  // Asking about the page or laying it out is not using it, so none of these takes a free one.
  focus(device: string, thread: string, tabId: string) {
    return this.held(device, thread, tabId).focusedFieldForHuman(tabId, device, {
      hostId: HOST,
      threadId: thread,
    })
  }
  fit(device: string, thread: string, tabId: string, size: { width: number; height: number } | null) {
    const runtime = this.authorized(device, thread)
    this.presence.seen(device)
    return runtime.fitToViewer(tabId, device, size, { hostId: HOST, threadId: thread })
  }
  probe(device: string, thread: string, tabId: string, point: { x: number; y: number; on?: BrowserLayout }) {
    return this.authorized(device, thread).fieldAtForViewer(tabId, device, point, { hostId: HOST, threadId: thread })
  }
  dialog(device: string, thread: string, tabId: string) {
    return this.authorized(device, thread).dialogForAgent(tabId, { hostId: HOST, threadId: thread })
  }
  answerDialog(device: string, thread: string, tabId: string, dialogId: string, accept: boolean, text?: string) {
    return this.controlled(device, thread, tabId).handleDialogAsHuman(tabId, dialogId, accept, text, device)
  }
  grant(device: string, thread: string): void {
    this.ready()
    for (const grant of this.grants.values()) if (grant.expires <= Date.now()) this.revoke(grant.device, grant.thread)
    if (this.grants.size >= 100 && !this.grants.has(JSON.stringify([device, thread])))
      throw new Error('Remove a browser device grant before adding another.')
    this.grants.set(JSON.stringify([device, thread]), { device, thread, expires: Date.now() + 60 * 60_000 })
  }
  grantsList() {
    return [...this.grants.values()].filter((grant) => grant.expires > Date.now()).map((grant) => ({ ...grant }))
  }
  revoke(device: string, thread: string): void {
    this.viewerEpoch.set(device, (this.viewerEpoch.get(device) ?? 0) + 1)
    this.grants.delete(JSON.stringify([device, thread]))
    this.runtime?.controllerDisconnected(device, true)
    this.presence.forget(device)
  }
  private authorized(device: string, thread: string): BrowserRuntime {
    if (device !== 'local' && !this.ownerDevice(device)) {
      const grant = this.grants.get(JSON.stringify([device, thread]))
      if (!grant || grant.expires <= Date.now()) {
        this.revoke(device, thread)
        throw new Error(
          'Browser viewing is not granted for this device and thread. Ask the owning host to grant it in Browser settings.',
        )
      }
    }
    return this.ready()
  }
  list(device: string, thread: string) {
    // A browser that never started has no tabs, so looking at the list does not start one.
    if (!this.runtime) return []
    const runtime = this.authorized(device, thread)
    this.presence.seen(device)
    return runtime.list({ hostId: HOST, threadId: thread }, device)
  }
  read(device: string, thread: string, tabId: string) {
    return this.authorized(device, thread).inspectForViewer(tabId, { hostId: HOST, threadId: thread })
  }
  upload(
    device: string,
    thread: string,
    tabId: string,
    generation: number,
    snapshot: number,
    ref: number,
    file: { name: string; data: string },
  ) {
    return this.authorized(device, thread).uploadAsHuman(
      tabId,
      device,
      generation,
      { hostId: HOST, threadId: thread },
      snapshot,
      ref,
      file,
    )
  }
  async frame(device: string, thread: string, tabId: string) {
    const runtime = this.authorized(device, thread)
    this.presence.seen(device)
    runtime.controllerReturned(device)
    const now = Date.now()
    if (this.captures >= 2 || now - (this.frameTimes.get(device) ?? 0) < 450)
      throw new Error('Wait before requesting another browser frame.')
    this.frameTimes.set(device, now)
    this.captures++
    try {
      const image = await runtime.captureForViewer(tabId, { hostId: HOST, threadId: thread })
      if (image.data.length > MAX_VIEWER_FRAME_CHARS)
        throw new Error('This page is too large to stream. Make the page smaller and try again.')
      return image
    } finally {
      this.captures--
    }
  }
  async nextFrame(device: string, thread: string, tabId: string, after: number) {
    const runtime = this.authorized(device, thread)
    const key = JSON.stringify([device, thread, tabId])
    if (this.liveRequests.size >= 16 || this.liveRequests.has(key)) throw new Error('The browser viewer is busy.')
    const epoch = this.viewerEpoch.get(device) ?? 0
    const answered = this.presence.asks(device)
    runtime.controllerReturned(device)
    this.liveRequests.add(key)
    try {
      const frame = await runtime.nextFrameForViewer(tabId, { hostId: HOST, threadId: thread }, after)
      if (this.authorized(device, thread) !== runtime || (this.viewerEpoch.get(device) ?? 0) !== epoch)
        throw new Error('The browser viewer disconnected.')
      return frame
    } finally {
      answered()
      this.liveRequests.delete(key)
    }
  }
  take(device: string, thread: string, tabId: string) {
    const runtime = this.authorized(device, thread)
    if (!runtime.list({ hostId: HOST, threadId: thread }).some((tab) => tab.id === tabId))
      throw new Error('That tab belongs to another thread.')
    const tab = runtime.takeControl(tabId, device)
    this.presence.seen(device)
    return tab
  }
  release(device: string, thread: string, tabId: string, runId?: string) {
    const runtime = this.authorized(device, thread)
    if (!runtime.list({ hostId: HOST, threadId: thread }).some((tab) => tab.id === tabId))
      throw new Error('That tab belongs to another thread.')
    return runtime.handBack(tabId, device, runId)
  }
  async input(device: string, thread: string, tabId: string, generation: number, input: BrowserHumanInput) {
    const runtime = this.authorized(device, thread)
    this.presence.seen(device)
    // Input on a tab nobody drives takes it, and carries the generation that taking it started.
    const took = runtime.claimForHuman(tabId, device, { hostId: HOST, threadId: thread })
    await runtime.inputAsHuman(tabId, device, took ?? generation, { hostId: HOST, threadId: thread }, input)
  }
  async navigate(device: string, thread: string, tabId: string, url: string) {
    return this.controlled(device, thread, tabId).navigate(tabId, url)
  }
  disconnect(device: string): void {
    this.viewerEpoch.set(device, (this.viewerEpoch.get(device) ?? 0) + 1)
    this.runtime?.controllerDisconnected(device)
    this.presence.forget(device)
  }
  async close(): Promise<void> {
    this.setupEpoch++
    this.setupAbort?.abort()
    for (const operation of [...this.pending.values()]) operation.cancel()
    this.presence.clear()
    this.grants.clear()
    this.frameTimes.clear()
    this.viewerEpoch.clear()
    this.profileReviews.clear()
    this.runtime?.closeAll()
    this.runtime = undefined
    const factory = this.factory
    this.factory = undefined
    await factory?.close()
    this.reason = 'The browser starts automatically when you open a tab.'
    this.changed()
  }
}
