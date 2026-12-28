import { BrowserFrames, pageAnswer, type CompositorFrame } from '@ramu/server/browserFrames'
import type { GuestActResult, GuestSession } from '@ramu/server/framedPage'
import type { GuestSpot } from '@ramu/shared/browserGuestScript'
import { randomUUID } from 'node:crypto'
import type { WebContents } from 'electron'
import type { BrowserViewport } from '@ramu/shared/types/browser'
import type {
  BrowserDialog,
  BrowserDiagnostics,
  BrowserHumanInput,
  BrowserKey,
  BrowserLayout,
  BrowserModifier,
} from '@ramu/shared/browserBridge'

const keys: Record<BrowserKey, { key: string; code: string; virtual: number; text?: string }> = {
  Enter: { key: 'Enter', code: 'Enter', virtual: 13, text: '\r' },
  Escape: { key: 'Escape', code: 'Escape', virtual: 27 },
  Tab: { key: 'Tab', code: 'Tab', virtual: 9 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', virtual: 38 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', virtual: 40 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', virtual: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', virtual: 39 },
  Backspace: { key: 'Backspace', code: 'Backspace', virtual: 8 },
  Delete: { key: 'Delete', code: 'Delete', virtual: 46 },
  Space: { key: ' ', code: 'Space', virtual: 32, text: ' ' },
  Home: { key: 'Home', code: 'Home', virtual: 36 },
  End: { key: 'End', code: 'End', virtual: 35 },
  PageUp: { key: 'PageUp', code: 'PageUp', virtual: 33 },
  PageDown: { key: 'PageDown', code: 'PageDown', virtual: 34 },
}
const SHORTCUT_COMMANDS: Record<string, string[]> = {
  a: ['selectAll'],
  c: ['copy'],
  v: ['paste'],
  x: ['cut'],
  z: ['undo'],
  y: ['redo'],
  'z+shift': ['redo'],
}
const originOf = (value: unknown) => {
  try {
    const url = new URL(typeof value === 'string' ? value : '')
    return ['http:', 'https:'].includes(url.protocol) ? url.origin : '[non-web]'
  } catch {
    return '[unknown]'
  }
}

interface AttachedTarget {
  sessionId: string
  targetInfo: { targetId: string; type: string }
}

/** The widest a page's own scroll bar gets, in its pixels. */
const SCROLL_BAR = 20
/** About half a fingertip, in page pixels: how far beside a small control a tap still means it. */
const FINGER_RADIUS = 12
/** What Electron calls each event sent through the debugger. */
const SENT_AS: Record<string, string | undefined> = {
  mouseMoved: 'mouseMove',
  mousePressed: 'mouseDown',
  mouseReleased: 'mouseUp',
  mouseWheel: 'mouseWheel',
  keyDown: 'keyDown',
  rawKeyDown: 'keyDown',
  keyUp: 'keyUp',
}

/** Private fixed CDP operations only: no public debug port, arbitrary evaluation, cookies, request bodies or headers. */
export class BrowserDebugger {
  private frames?: BrowserFrames
  private ready: Promise<void> | undefined
  private disposed = false
  private pendingDialog: BrowserDialog | null = null
  private readonly requests = new Map<string, { method: string; origin: string }>()
  private readonly network: BrowserDiagnostics['network'] = []
  private truncated = false
  constructor(
    private readonly contents: WebContents,
    private readonly changed: () => void,
    /** Asks the page itself, in its own isolated world. */
    private readonly ask?: <T>(operation: 'focus' | 'remember' | 'relocate', spot?: GuestSpot) => Promise<T>,
  ) {
    contents.debugger.on('message', (_event, method, params, sessionId) => {
      if (method === 'Target.attachedToTarget') this.frameAttached(params as AttachedTarget)
      else if (method === 'Target.detachedFromTarget') this.frameDetached((params as { sessionId: string }).sessionId)
      // Only frames of other sites have a session of their own, and nothing but their contents is asked of them.
      else if (!sessionId) this.message(method, params as Record<string, unknown>)
    })
    contents.debugger.on('detach', () => {
      this.frames?.close()
      this.frames = undefined
      this.ready = undefined
      this.following = undefined
      this.apart.clear()
      this.pendingDialog = null
      this.requests.clear()
      this.changed()
    })
  }
  ensure(): Promise<void> {
    if (this.disposed) return Promise.reject(new Error('That browser tab is closed.'))
    if (!this.ready) {
      this.ready = (async () => {
        if (!this.contents.debugger.isAttached()) this.contents.debugger.attach('1.3')
        await Promise.all([
          this.contents.debugger.sendCommand('Page.enable'),
          // A page driven from a phone or the agent is often not the focused window; without this a click there never
          // focuses the field, so typing goes nowhere and the phone cannot tell a text field was tapped.
          this.contents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }),
          this.contents.debugger.sendCommand('Network.enable', {
            maxTotalBufferSize: 65536,
            maxResourceBufferSize: 8192,
            maxPostDataSize: 0,
          }),
        ])
      })().catch(() => {
        this.ready = undefined
        throw new Error(
          'Browser automation could not attach. Close DevTools for this page and retry the explicit operation.',
        )
      })
    }
    return this.ready
  }
  /** Frames of other sites that Chromium runs as pages of their own, by frame id. Followed once a page is read. */
  private readonly apart = new Map<string, { id: string; session: GuestSession }>()
  private following: Promise<unknown> | undefined
  private follow(sessionId?: string): Promise<unknown> {
    return this.contents.debugger.sendCommand(
      'Target.setAutoAttach',
      { autoAttach: true, waitForDebuggerOnStart: false, flatten: true },
      sessionId,
    )
  }
  private frameAttached({ sessionId, targetInfo }: AttachedTarget) {
    if (targetInfo.type !== 'iframe') return
    this.apart.set(targetInfo.targetId, {
      id: sessionId,
      session: { send: (method, params) => this.contents.debugger.sendCommand(method, params, sessionId) },
    })
    // A frame inside this one can be another site's again.
    this.follow(sessionId).catch(() => {})
  }
  private frameDetached(sessionId: string) {
    for (const [frameId, frame] of this.apart) if (frame.id === sessionId) this.apart.delete(frameId)
  }
  async session(): Promise<GuestSession> {
    await this.ensure()
    return { send: (method, params) => this.contents.debugger.sendCommand(method, params) }
  }
  /** The connection to a frame that runs apart from the page; null for one that shares the page's process. */
  async frameSession(frameId: string): Promise<GuestSession | null> {
    await this.ensure()
    await (this.following ??= this.follow().catch(() => (this.following = undefined)))
    return this.apart.get(frameId)?.session ?? null
  }
  async nextFrame(after: number) {
    await this.ensure()
    this.frames ??= new BrowserFrames({
      send: (method, params) => this.contents.debugger.sendCommand(method, params),
      listen: (receive) => {
        const listener = (_event: unknown, method: string, params: CompositorFrame) => {
          if (method === 'Page.screencastFrame') receive(params)
        }
        this.contents.debugger.on('message', listener)
        return () => this.contents.debugger.removeListener('message', listener)
      },
    })
    return this.frames.next(after)
  }
  private message(method: string, data: Record<string, unknown>) {
    if (this.disposed) return
    if (
      method === 'Page.javascriptDialogOpening' &&
      ['alert', 'confirm', 'prompt', 'beforeunload'].includes(String(data.type))
    ) {
      this.pendingDialog = {
        id: randomUUID(),
        type: data.type as BrowserDialog['type'],
        message: typeof data.message === 'string' ? data.message.slice(0, 1000) : '',
      }
      this.changed()
    } else if (method === 'Page.javascriptDialogClosed') {
      this.pendingDialog = null
      this.changed()
    } else if (method === 'Network.requestWillBeSent' && typeof data.requestId === 'string') {
      const request = data.request as { method?: unknown; url?: unknown } | undefined
      if (this.requests.size >= 200) {
        this.requests.delete(this.requests.keys().next().value!)
        this.truncated = true
      }
      this.requests.set(data.requestId, {
        method: typeof request?.method === 'string' && /^[A-Z]{1,10}$/.test(request.method) ? request.method : '?',
        origin: originOf(request?.url),
      })
    } else if (method === 'Network.responseReceived' && typeof data.requestId === 'string') {
      const response = data.response as { status?: unknown } | undefined
      const request = this.requests.get(data.requestId)
      if (request) {
        this.requests.delete(data.requestId)
        this.push({
          ...request,
          ...(typeof response?.status === 'number' && Number.isFinite(response.status)
            ? { status: Math.round(response.status) }
            : {}),
        })
      }
    } else if (method === 'Network.loadingFailed' && typeof data.requestId === 'string') {
      const request = this.requests.get(data.requestId)
      this.requests.delete(data.requestId)
      if (request)
        this.push({
          ...request,
          error:
            typeof data.errorText === 'string' && /^net::[A-Z0-9_]{1,100}$/.test(data.errorText)
              ? data.errorText
              : 'Request failed',
        })
    }
  }
  private push(item: BrowserDiagnostics['network'][number]) {
    if (this.network.length >= 40) {
      this.network.shift()
      this.truncated = true
    }
    this.network.push(item)
  }
  diagnostics() {
    return { network: this.network.map((entry) => ({ ...entry })), truncated: this.truncated }
  }
  dialog(): BrowserDialog | null {
    return this.pendingDialog ? { ...this.pendingDialog } : null
  }
  /** Pointer and key events sent and not yet seen by `sentHere`, by the name Electron gives them. */
  private readonly sent: string[] = []
  private async dispatch(
    method: 'Input.dispatchKeyEvent' | 'Input.dispatchMouseEvent',
    params: Record<string, unknown>,
  ): Promise<void> {
    const name = SENT_AS[String(params.type)]
    if (name) this.sent.push(name)
    try {
      await this.contents.debugger.sendCommand(method, params)
    } finally {
      const left = name ? this.sent.indexOf(name) : -1
      if (left >= 0) this.sent.splice(left, 1)
    }
  }
  /**
   * Whether this event is one sent here for the agent or a paired device. Electron reports those like the mouse and
   * keyboard of this computer, so the guard that keeps this computer out would swallow them. Each lets one event
   * through, so a press that waits on a dialog opens nothing for this computer.
   */
  sentHere(type: string | undefined): boolean {
    const at = type ? this.sent.indexOf(type) : -1
    if (at >= 0) this.sent.splice(at, 1)
    return at >= 0
  }
  /** Presses one key through Chromium input: a named key, one printable character or F1–F12, with modifiers held. */
  async key(name: BrowserKey, shift: boolean, modifiers: readonly BrowserModifier[] = []): Promise<void> {
    const named = Object.hasOwn(keys, name) ? keys[name] : undefined
    const fn = /^F([1-9]|1[0-2])$/.exec(name)
    const char = name.length === 1 ? name : undefined
    let key: { key: string; code: string; virtual: number; text?: string } | undefined = named
    if (!key && fn) key = { key: name, code: name, virtual: 111 + Number(fn[1]) }
    if (!key && char && /^[\x20-\x7e]$/.test(char)) {
      const upper = char.toUpperCase()
      const letter = /^[a-z]$/i.test(char)
      const digit = /^[0-9]$/.test(char)
      key = {
        key: char,
        code: letter ? `Key${upper}` : digit ? `Digit${char}` : char === ' ' ? 'Space' : '',
        virtual: upper.charCodeAt(0),
        text: char,
      }
    }
    if (!key) throw new Error('This key is not supported by the browser tool.')
    await this.ensure()
    const held = new Set(modifiers)
    if (shift) held.add('Shift')
    const mask =
      (held.has('Alt') ? 1 : 0) |
      (held.has('Control') ? 2 : 0) |
      (held.has('Meta') ? 4 : 0) |
      (held.has('Shift') ? 8 : 0)
    // A shortcut chord is not text; Chromium's editing commands do the work for the common ones.
    const chord = held.has('Control') || held.has('Meta') || held.has('Alt')
    const commands =
      chord && char ? SHORTCUT_COMMANDS[char.toLowerCase() + (held.has('Shift') ? '+shift' : '')] : undefined
    const event = { key: key.key, code: key.code, windowsVirtualKeyCode: key.virtual, modifiers: mask }
    const text = key.text && !chord ? (held.has('Shift') ? key.text.toUpperCase() : key.text) : undefined
    try {
      await this.dispatch('Input.dispatchKeyEvent', {
        ...event,
        type: text ? 'keyDown' : 'rawKeyDown',
        ...(text ? { text } : {}),
        ...(commands ? { commands } : {}),
      })
    } finally {
      await this.dispatch('Input.dispatchKeyEvent', { ...event, type: 'keyUp' }).catch(() => {})
    }
  }
  /** Real pointer input at viewport coordinates: moves first so hover menus open, then presses and releases. */
  async mouse(
    points: readonly { x: number; y: number }[],
    action: { kind: 'click' | 'hover' | 'drag'; button?: 'left' | 'right' | 'middle'; clickCount?: number },
  ): Promise<void> {
    await this.ensure()
    const send = (params: Record<string, unknown>) =>
      this.dispatch('Input.dispatchMouseEvent', { pointerType: 'mouse', ...params })
    const [from, to] = [points[0]!, points[1] ?? points[0]!]
    const button = action.button ?? 'left'
    const buttons = button === 'left' ? 1 : button === 'right' ? 2 : 4
    await send({ type: 'mouseMoved', x: from.x, y: from.y, button: 'none', buttons: 0 })
    if (action.kind === 'hover') return
    if (action.kind === 'drag') {
      await send({ type: 'mousePressed', x: from.x, y: from.y, button, buttons, clickCount: 1 })
      for (const step of [0.25, 0.5, 0.75, 1])
        await send({
          type: 'mouseMoved',
          x: from.x + (to.x - from.x) * step,
          y: from.y + (to.y - from.y) * step,
          button,
          buttons,
        })
      await send({ type: 'mouseReleased', x: to.x, y: to.y, button, buttons: 0, clickCount: 1 })
      return
    }
    const count = Math.min(3, Math.max(1, action.clickCount ?? 1))
    for (let click = 1; click <= count; click++) {
      await send({ type: 'mousePressed', x: from.x, y: from.y, button, buttons, clickCount: click })
      await send({ type: 'mouseReleased', x: from.x, y: from.y, button, buttons: 0, clickCount: click })
    }
  }
  /** Scrolls the page at viewport CSS coordinates with real Chromium wheel input. */
  async wheel(x: number, y: number, deltaX: number, deltaY: number): Promise<void> {
    await this.ensure()
    await this.dispatch('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x,
      y,
      deltaX,
      deltaY,
    })
  }
  /** Inserts text at the current focus with Chromium input, for rich/contenteditable fields. */
  async insertText(text: string): Promise<void> {
    await this.ensure()
    await this.contents.debugger.sendCommand('Input.insertText', { text })
  }
  /**
   * A paired device's input on this page. Taps arrive as fractions of the frame it showed, which is the page's CSS
   * viewport, so they are placed against the current layout size (zoom included).
   */
  async remoteInput(input: BrowserHumanInput): Promise<void> {
    await this.ensure()
    await this.laying
    if (input.kind === 'key') {
      const modifiers = (input.modifiers ?? []).map((modifier) =>
        modifier === 'Primary' ? (process.platform === 'darwin' ? 'Meta' : 'Control') : modifier,
      )
      return this.key(input.key, false, modifiers)
    }
    if (input.kind === 'text') {
      await this.contents.debugger.sendCommand('Input.insertText', { text: input.text })
      return
    }
    if (input.kind === 'click') {
      const at = await this.pointFor(input)
      if (at) await this.press(at, input)
      return
    }
    const { width, height, seen } = await this.viewport(input.on)
    if (input.kind === 'scroll') {
      await this.dispatch('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: (input.at?.x ?? 0.5) * width,
        y: (input.at?.y ?? 0.5) * height,
        deltaX: input.x,
        deltaY: input.y,
      })
      return
    }
    // Laid out again since the picture it was drawn on: it would hold and move something else.
    if (!seen) return
    await this.mouse(
      [
        { x: input.x * width, y: input.y * height },
        { x: input.toX * width, y: input.toY * height },
      ],
      { kind: 'drag' },
    )
  }
  /** The page's size in its own pixels, and whether a picture made `on` that layout still shows it. */
  private async viewport(on?: BrowserLayout): Promise<{ width: number; height: number; seen: boolean }> {
    const metrics = (await this.contents.debugger.sendCommand('Page.getLayoutMetrics')) as {
      cssLayoutViewport: { clientWidth: number; clientHeight: number }
    }
    const { clientWidth: width, clientHeight: height } = metrics.cssLayoutViewport
    if (!on) return { width, height, seen: true }
    // The picture is in the view's pixels, scroll bars included, which the layout viewport leaves out.
    const zoom = this.contents.getZoomFactor()
    const whole = { width: on.width / zoom, height: on.height / zoom }
    const seen = Math.abs(whole.width - width) <= SCROLL_BAR && Math.abs(whole.height - height) <= SCROLL_BAR
    return seen ? { ...whole, seen } : { width, height, seen }
  }
  /** Where a point of the picture is on the page now; null when what was there moved out of reach or is not known. */
  async pointFor(point: { x: number; y: number; on?: BrowserLayout }): Promise<{ x: number; y: number } | null> {
    await this.ensure()
    const { on } = point
    const { width, height, seen } = await this.viewport(on)
    if (!on || seen) return { x: point.x * width, y: point.y * height }
    const zoom = this.contents.getZoomFactor()
    const was = { x: (point.x * on.width) / zoom, y: (point.y * on.height) / zoom }
    const found = await pageAnswer(this.ask?.<GuestActResult>('relocate', { kind: 'spot', layout: on.layout, ...was }))
    return found?.points?.[0] ?? null
  }
  /** A finger's tap as touch, for which Chromium picks the control it meant and leaves no pointer; else the mouse. */
  private async press(at: { x: number; y: number }, input: Extract<BrowserHumanInput, { kind: 'click' }>) {
    if (!input.touch || input.button !== 'left')
      return this.mouse([at], { kind: 'click', button: input.button, clickCount: input.clickCount })
    const touchPoints = [{ ...at, radiusX: FINGER_RADIUS, radiusY: FINGER_RADIUS }]
    await this.contents.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints })
    await this.contents.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  private parked: { width: number; height: number } | null = null
  private fitted: { width: number; height: number } | null = null
  private emulated: BrowserViewport | null = null
  /** A fixed layout size while the page's pane is hidden; `null` gives the page its pane's real size again. */
  async parkedViewport(size: { width: number; height: number } | null): Promise<void> {
    this.parked = size
    await this.applyMetrics()
  }
  /** A controlling phone's screen size, which wins over parking until it is cleared. */
  async fittedViewport(size: { width: number; height: number } | null): Promise<void> {
    this.fitted = size
    await this.applyMetrics()
  }
  /** The agent's chosen layout size, which wins over parking until it is cleared. */
  async emulatedViewport(viewport: BrowserViewport | null): Promise<void> {
    this.emulated = viewport
    await this.applyMetrics()
  }
  /** The size the page is laid out at when that differs from its pane's, so the pane's own pixels do not show it. */
  get layoutSize(): { width: number; height: number } | null {
    return this.emulated ?? this.fitted
  }
  /** The layout being applied, which input waits for. */
  private laying: Promise<void> = Promise.resolve()
  private asLaidOut: { width: number; height: number } | null = null
  private applyMetrics(): Promise<void> {
    const done = this.laying.then(() => this.layOut())
    this.laying = done.catch(() => {})
    return done
  }
  private async layOut() {
    await this.ensure()
    const size = this.layoutSize ?? this.parked
    const before = this.asLaidOut
    const frames = this.frames
    // Where things are now, for a tap that is already on its way.
    if (frames) await pageAnswer(this.ask?.('remember', { kind: 'spot', layout: frames.page.layout, x: 0, y: 0 }))
    if (size) frames?.relayout(size)
    try {
      await this.sendMetrics(size)
      this.asLaidOut = size
      // The phone's keyboard took part of the page: the field being typed into comes into view first.
      if (size && this.fitted === size && before?.width === size.width && size.height < before.height)
        await pageAnswer(this.ask?.('focus'))
    } finally {
      frames?.refresh()
    }
  }
  private async sendMetrics(size: { width: number; height: number } | null) {
    if (size)
      await this.contents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
        width: size.width,
        height: size.height,
        deviceScaleFactor: 0,
        mobile: this.emulated?.mobile ?? false,
      })
    else await this.contents.debugger.sendCommand('Emulation.clearDeviceMetricsOverride')
  }
  /** The page as laid out at an emulated size, which a capture of the pane would crop or stretch. */
  async captureJpeg(
    quality: number,
    clip?: { x: number; y: number; width: number; height: number; scale: number },
  ): Promise<string> {
    await this.ensure()
    const result = (await this.contents.debugger.sendCommand('Page.captureScreenshot', {
      format: 'jpeg',
      quality,
      ...(clip ? { clip } : {}),
    })) as {
      data: string
    }
    return result.data
  }
  /** Follows the page's light or dark preference, or forces one, for this tab only. */
  async colorScheme(value: 'system' | 'light' | 'dark'): Promise<void> {
    await this.ensure()
    await this.contents.debugger.sendCommand('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: value === 'system' ? '' : value }],
    })
  }
  async handleDialog(id: string, accept: boolean, text?: string): Promise<void> {
    if (this.pendingDialog?.id !== id) throw new Error('That website dialog is no longer open.')
    if (text !== undefined && (text.length > 20000 || this.pendingDialog.type !== 'prompt'))
      throw new Error('Text is only supported for a website prompt.')
    await this.contents.debugger.sendCommand('Page.handleJavaScriptDialog', {
      accept,
      ...(text !== undefined ? { promptText: text } : {}),
    })
    if (this.pendingDialog?.id === id) this.pendingDialog = null
    this.changed()
  }
  dispose() {
    this.disposed = true
    this.frames?.close()
    this.pendingDialog = null
    this.requests.clear()
    this.network.length = 0
    try {
      if (this.contents.debugger.isAttached()) this.contents.debugger.detach()
    } catch {
      /* Closing contents may have detached already. */
    }
  }
}
