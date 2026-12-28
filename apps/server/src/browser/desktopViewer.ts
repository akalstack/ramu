import type {
  BrowserDialog,
  BrowserFieldFocus,
  BrowserLayout,
  BrowserTabAdjust,
  BrowserLiveFrame,
  BrowserHumanInput,
  BrowserPageSnapshot,
  BrowserScreenshot,
  BrowserViewerOperation,
} from '@ramu/shared/browserBridge'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import type { DesktopBrowserBroker } from './desktopBroker'
import { LOCAL_DEVICE } from './browserRuntime'
import { MAX_VIEWER_FRAME_CHARS } from './hostBrowser'
import { ViewerPresence } from './viewerPresence'

/**
 * What a paired device does with a thread's browser tabs. The host-managed Chromium and the attached desktop's
 * browser both answer it, so one viewer works with either.
 */
export interface BrowserViewerBackend {
  list(device: string, thread: string): BrowserTabInfo[] | Promise<BrowserTabInfo[]>
  open(
    device: string,
    thread: string,
    url: string,
    profileId?: string,
  ): Promise<{ tab: BrowserTabInfo; profileFellBack: boolean }>
  closeTab(device: string, thread: string, tabId: string): void | Promise<void>
  history(device: string, thread: string, tabId: string, direction: 'back' | 'forward' | 'reload'): unknown
  dialog(device: string, thread: string, tabId: string): BrowserDialog | null | Promise<BrowserDialog | null>
  answerDialog(device: string, thread: string, tabId: string, dialogId: string, accept: boolean, text?: string): unknown
  frame(device: string, thread: string, tabId: string): Promise<BrowserScreenshot>
  nextFrame(device: string, thread: string, tabId: string, after: number): Promise<BrowserLiveFrame | null>
  read(device: string, thread: string, tabId: string): Promise<BrowserPageSnapshot>
  take(device: string, thread: string, tabId: string): BrowserTabInfo | Promise<BrowserTabInfo>
  release(device: string, thread: string, tabId: string, runId?: string): BrowserTabInfo | Promise<BrowserTabInfo>
  input(device: string, thread: string, tabId: string, generation: number, input: BrowserHumanInput): Promise<void>
  navigate(device: string, thread: string, tabId: string, url: string): Promise<BrowserTabInfo>
  focus(device: string, thread: string, tabId: string): Promise<BrowserFieldFocus>
  probe(
    device: string,
    thread: string,
    tabId: string,
    point: { x: number; y: number; on?: BrowserLayout },
  ): Promise<BrowserFieldFocus>
  adjust(
    device: string,
    thread: string,
    tabId: string,
    change: BrowserTabAdjust,
  ): BrowserTabInfo | Promise<BrowserTabInfo>
  fit(
    device: string,
    thread: string,
    tabId: string,
    size: { width: number; height: number } | null,
  ): { fitted: boolean } | Promise<{ fitted: boolean }>
  disconnect(device: string): void | Promise<void>
}

/** The attached desktop's browser, viewed through its existing private event stream. Nothing is replayed on failure. */
export class DesktopBrowserViewer implements BrowserViewerBackend {
  /** The threads each device looks at, whose pages wait for it once it goes silent. */
  private readonly threads = new Map<string, Set<string>>()
  private readonly presence = new ViewerPresence((device) => this.left(device))
  private readonly frameTimes = new Map<string, number>()
  private captures = 0
  private readonly liveRequests = new Set<string>()
  private readonly lists = new Map<string, Promise<BrowserTabInfo[]>>()
  constructor(private readonly broker: DesktopBrowserBroker) {}

  private async run<T>(device: string, thread: string, operation: BrowserViewerOperation): Promise<T> {
    // The desktop app shows its own page itself and asks here only now and then, so its silence means nothing.
    const answered = device === LOCAL_DEVICE ? undefined : this.presence.asks(device)
    if (answered) this.threads.set(device, (this.threads.get(device) ?? new Set()).add(thread))
    try {
      return (await this.broker.view(thread, { kind: 'viewer', device, operation })) as T
    } finally {
      answered?.()
    }
  }
  /** The device went silent or closed its viewer: what it controls waits a moment for it. */
  private left(device: string): void {
    this.frameTimes.delete(device)
    const threads = this.threads.get(device) ?? []
    this.threads.delete(device)
    for (const thread of threads)
      void this.broker.view(thread, { kind: 'viewer', device, operation: { op: 'disconnect' } }).catch(() => {})
  }
  /** The same list asked for by several places at once (the pane, the thread's activity, a chat) is read once. */
  list(device: string, thread: string) {
    const key = JSON.stringify([device, thread])
    const reading = this.lists.get(key)
    if (reading) return reading
    const list = this.run<BrowserTabInfo[]>(device, thread, { op: 'list' }).finally(() => this.lists.delete(key))
    this.lists.set(key, list)
    return list
  }
  open(device: string, thread: string, url: string, profileId?: string) {
    return this.run<{ tab: BrowserTabInfo; profileFellBack: boolean }>(device, thread, { op: 'open', url, profileId })
  }
  async closeTab(device: string, thread: string, tabId: string) {
    await this.run(device, thread, { op: 'close', tabId })
  }
  history(device: string, thread: string, tabId: string, direction: 'back' | 'forward' | 'reload') {
    return this.run(device, thread, { op: 'history', tabId, direction })
  }
  dialog(device: string, thread: string, tabId: string) {
    return this.run<BrowserDialog | null>(device, thread, { op: 'dialog', tabId })
  }
  answerDialog(device: string, thread: string, tabId: string, dialogId: string, accept: boolean, text?: string) {
    return this.run(device, thread, { op: 'answerDialog', tabId, dialogId, accept, text })
  }
  async frame(device: string, thread: string, tabId: string) {
    const now = Date.now()
    if (this.captures >= 2 || now - (this.frameTimes.get(device) ?? 0) < 450)
      throw new Error('Wait before requesting another browser frame.')
    this.frameTimes.set(device, now)
    this.captures++
    try {
      const image = await this.run<BrowserScreenshot>(device, thread, { op: 'frame', tabId })
      if (image.data.length > MAX_VIEWER_FRAME_CHARS)
        throw new Error('This page is too large to stream. Make the page smaller and try again.')
      return image
    } finally {
      this.captures--
    }
  }
  async nextFrame(device: string, thread: string, tabId: string, after: number) {
    const key = JSON.stringify([device, thread, tabId])
    if (this.liveRequests.size >= 8 || this.liveRequests.has(key)) throw new Error('The browser viewer is busy.')
    this.liveRequests.add(key)
    try {
      return await this.run<BrowserLiveFrame | null>(device, thread, { op: 'nextFrame', tabId, after })
    } finally {
      this.liveRequests.delete(key)
    }
  }
  read(device: string, thread: string, tabId: string) {
    return this.run<BrowserPageSnapshot>(device, thread, { op: 'read', tabId })
  }
  take(device: string, thread: string, tabId: string) {
    return this.run<BrowserTabInfo>(device, thread, { op: 'take', tabId })
  }
  release(device: string, thread: string, tabId: string, runId?: string) {
    return this.run<BrowserTabInfo>(device, thread, { op: 'release', tabId, runId })
  }
  async input(device: string, thread: string, tabId: string, generation: number, input: BrowserHumanInput) {
    await this.run(device, thread, { op: 'input', tabId, generation, input })
  }
  navigate(device: string, thread: string, tabId: string, url: string) {
    return this.run<BrowserTabInfo>(device, thread, { op: 'navigate', tabId, url })
  }
  focus(device: string, thread: string, tabId: string) {
    return this.run<BrowserFieldFocus>(device, thread, { op: 'focus', tabId })
  }
  async probe(device: string, thread: string, tabId: string, point: { x: number; y: number; on?: BrowserLayout }) {
    // A desktop app from before this question answers nothing; the page is asked after the tap instead.
    const field = await this.run<BrowserFieldFocus | undefined>(device, thread, { op: 'probe', tabId, point })
    return field ?? { editable: false }
  }
  adjust(device: string, thread: string, tabId: string, change: BrowserTabAdjust) {
    return this.run<BrowserTabInfo>(device, thread, { op: 'adjust', tabId, change })
  }
  /** While the phone controls the page, the desktop lays it out at the phone's size; releasing control restores it. */
  async fit(device: string, thread: string, tabId: string, size: { width: number; height: number } | null) {
    // A desktop app from before this request answers nothing.
    const result = await this.run<{ fitted: boolean } | undefined>(device, thread, { op: 'fit', tabId, size })
    return result ?? { fitted: false }
  }
  disconnect(device: string): void {
    this.presence.forget(device)
    this.left(device)
  }
}
