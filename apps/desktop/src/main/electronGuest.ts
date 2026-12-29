import {
  WebContentsView,
  clipboard,
  session,
  shell,
  Menu,
  type BrowserWindow,
  type Session,
  type WebContents,
} from 'electron'
import { browserUserAgent } from '@ramu/shared/browserIdentity'
import type { GuestFactory, GuestHandlers, GuestPage, PageSnapshot } from './browserRuntime'
import { BrowserDebugger } from './browserDebugger'
import { DEFAULT_STARTUP_COLORS } from '@ramu/shared/startupColors'
import { AgentPointerWindow } from './agentPointerWindow'
import type { AgentPointer } from '@ramu/shared/agentPointer'
import type {
  BrowserDiagnostics,
  BrowserFieldFocus,
  BrowserScreenshot,
  BrowserTabAdjust,
} from '@ramu/shared/browserBridge'
import { FramedPage, type GuestActResult } from '@ramu/server/framedPage'
import { browserGuestScript } from './browserGuestScript'
import type { GuestSpot } from '@ramu/shared/browserGuestScript'
import { browserPickComponentScript, browserPickScript, pickedComponent, type PickPoll } from '@ramu/shared/browserPick'
import { browserFaviconFrom } from '@ramu/shared/browserLinks'
import { copyLinkItems } from './editMenu'
import { t } from './localization'
import { plainBrowserError } from '@ramu/shared/browserViewerProblem'

/** A load's failure in plain words where its cause is known. */
const loadError = (reason: string, address?: string) =>
  new Error(plainBrowserError(reason, address) ?? reason, { cause: reason })

const PARKED = { x: -20000, y: -20000, width: 1280, height: 800 }
const SHORTCUT_KEYS = new Set(['`', 'j', 'b', 'l', 'p'])
/** The terminal, panel, browser and file shortcuts, which must work wherever focus is. */
const appShortcut = (input: { key: string; control: boolean; meta: boolean; alt: boolean; shift: boolean }) => {
  const key = input.key.toLowerCase()
  if (!SHORTCUT_KEYS.has(key)) return false
  if (key === '`') return input.control && !input.meta && !input.alt
  const mod = process.platform === 'darwin' ? input.meta && !input.control : input.control && !input.meta
  if (!mod) return false
  if (key === 'j' || key === 'p') return !input.alt && !input.shift
  if (key === 'b') return input.alt && !input.shift
  return input.shift && !input.alt
}

/**
 * Guest pages over Electron web contents. Each page is sandboxed with context isolation and no Node access, in the
 * partition its profile names, with no preload: a website never sees the app's bridge. Camera, microphone, location,
 * notifications stay denied. Downloads require an explicit, bounded one-use grant from the current controller.
 */
export class ElectronGuestFactory implements GuestFactory {
  private static readonly closing = new Map<string, Set<Promise<void>>>()
  private static readonly guarded = new WeakSet<Session>()
  private static readonly downloadHandlers = new WeakMap<WebContents, GuestHandlers>()
  constructor(
    private readonly window: () => BrowserWindow | null,
    private readonly accent: () => string = () => DEFAULT_STARTUP_COLORS.dark.accent,
  ) {}

  private guard(partition: string) {
    const guest = session.fromPartition(partition)
    if (ElectronGuestFactory.guarded.has(guest)) return
    ElectronGuestFactory.guarded.add(guest)
    guest.setUserAgent(browserUserAgent(guest.getUserAgent()))
    guest.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    guest.setPermissionCheckHandler(() => false)
    guest.on('will-download', (event, item, contents) => {
      const accepted = ElectronGuestFactory.downloadHandlers.get(contents)?.onDownload?.({
        name: () => item.getFilename(),
        total: () => item.getTotalBytes(),
        received: () => item.getReceivedBytes(),
        saveTo: (path) => item.setSavePath(path),
        cancel: () => item.cancel(),
        updated: (callback) => {
          item.on('updated', callback)
        },
        done: (callback) => {
          item.once('done', (_event, state) => callback(state))
        },
      })
      if (!accepted) event.preventDefault()
    })
  }

  create(partition: string, handlers: GuestHandlers): GuestPage {
    this.guard(partition)
    const view = new WebContentsView({
      webPreferences: {
        partition,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
      },
    })
    const contents = view.webContents
    ElectronGuestFactory.downloadHandlers.set(contents, handlers)
    let favicon: string | null = null
    /** How many pages have been put up here. */
    let arrivals = 0
    contents.on('page-favicon-updated', (_event, icons) => {
      const next = icons.map((icon) => browserFaviconFrom(contents.getURL(), icon)).find((icon) => !!icon) ?? null
      if (next === favicon) return
      favicon = next
      handlers.onChanged?.()
    })
    const window = this.window
    let driver: BrowserDebugger | undefined
    const debuggerForPage = () =>
      (driver ??= new BrowserDebugger(
        contents,
        () => handlers.onChanged?.(),
        (operation, spot) => isolated(operation, spot),
      ))
    const consoleEntries: BrowserDiagnostics['console'] = []
    let consoleTruncated = false
    contents.on('console-message', (details) => {
      if (consoleEntries.length >= 40) {
        consoleEntries.shift()
        consoleTruncated = true
      }
      consoleEntries.push({ level: details.level, message: details.message.slice(0, 500) })
    })
    let humanInput = false
    // The person at this computer may use the page with its own mouse and keyboard only while this computer controls it.
    let localInput = false
    contents.on('context-menu', (_event, params) => {
      if (!humanInput) return
      let url: URL
      try {
        url = new URL(params.linkURL)
      } catch {
        return
      }
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return
      const win = window()
      if (!win || win.isDestroyed()) return
      Menu.buildFromTemplate([
        {
          label: t('Open in Ramu browser'),
          click: () => {
            if (humanInput) handlers.onOpenWindow(url.href)
          },
        },
        {
          label: t('Open in system browser'),
          click: () => {
            if (humanInput) void shell.openExternal(url.href)
          },
        },
        ...copyLinkItems(url.href, (link) => clipboard.writeText(link)),
      ]).popup({ window: win })
    })
    // The page is its own native view, so while it has focus the app's shortcuts never reach the renderer. Hand the
    // layout shortcuts back to the app window; everything else, including copy and paste, stays with the page.
    const passShortcut = (event: { preventDefault(): void }, input: Electron.Input) => {
      if (input.type !== 'keyDown' || !appShortcut(input)) return
      const host = window()
      if (!host || host.isDestroyed()) return
      event.preventDefault()
      host.webContents.focus()
      const modifiers = (['control', 'meta', 'alt', 'shift'] as const).filter((name) => input[name])
      host.webContents.sendInputEvent({ type: 'keyDown', keyCode: input.key, modifiers })
      host.webContents.sendInputEvent({ type: 'keyUp', keyCode: input.key, modifiers })
    }
    /** A character typed into the page, not a modifier or a shortcut. */
    const typedKey = (input: { type?: string; key?: string; control?: boolean; meta?: boolean; alt?: boolean }) =>
      input.type === 'keyDown' && input.key?.length === 1 && !input.control && !input.meta && !input.alt
    const inputGuard = (event: { preventDefault(): void }, input?: { type?: string }) => {
      if (!localInput) {
        event.preventDefault()
        if (input?.type === 'mouseDown' || (input && typedKey(input))) handlers.onBlockedInput?.()
        return
      }
      // A press takes a tab nobody drives, and keeps one the person holds from going back to an agent mid-use.
      if (input?.type === 'keyDown' || input?.type === 'mouseDown') handlers.onHumanInput?.('press')
      else if (input?.type === 'mouseWheel') handlers.onHumanInput?.('look')
    }
    // Moving into the page, also to finish a word in an input method's own window, is using it.
    contents.on('focus', () => localInput && handlers.onHumanInput?.('look'))
    // What the agent or a paired device sends arrives here too, and was already checked against who has control.
    contents.on('before-input-event', (event, input) => {
      if (driver?.sentHere(input.type)) return
      passShortcut(event, input)
      inputGuard(event, input)
    })
    contents.on('before-mouse-event', (event, input) => {
      if (!driver?.sentHere(input.type)) inputGuard(event, input)
    })
    contents.setWindowOpenHandler(({ url }) => {
      handlers.onOpenWindow(url)
      return { action: 'deny' }
    })
    const check = (event: { preventDefault(): void }, url: string) => {
      if (!handlers.onNavigate(url)) event.preventDefault()
    }
    contents.on('will-navigate', check)
    contents.on('will-redirect', check)
    contents.on('did-navigate', () => {
      arrivals++
      favicon = null
      handlers.onDocumentChanged?.()
    })
    contents.on('did-navigate-in-page', () => handlers.onChanged?.())
    contents.on('page-title-updated', () => handlers.onChanged?.())
    contents.on('unresponsive', () => handlers.onCrash())
    contents.on('render-process-gone', () => handlers.onCrash())
    // World 999 has its own JavaScript globals/prototypes. Website scripts never receive the observation map.
    const isolated = <T>(
      operation: 'inspect' | 'read' | 'act' | 'invalidate' | 'focus' | 'probe' | 'remember' | 'relocate',
      action?: Parameters<GuestPage['act']>[0] | GuestSpot,
    ) => contents.executeJavaScriptInIsolatedWorld(999, [{ code: browserGuestScript(operation, action) }]) as Promise<T>
    const framed = new FramedPage(
      () => debuggerForPage().session(),
      (frameId) => debuggerForPage().frameSession(frameId),
    )
    let attached = false
    let shown = false
    let pointer: AgentPointer | null = null
    const pointerWindow = new AgentPointerWindow(window, this.accent)
    // A layout the agent or a phone chose is not the pane's own size, so a place on it has no known place in the pane.
    const placePointer = () =>
      pointerWindow.show(shown && !debuggerForPage().layoutSize ? pointer : null, view.getBounds())
    // A page needs a real viewport and a place in the window to lay out and take pointer input, so every page stays
    // attached to the window and is parked off screen while its pane is hidden.
    const ensureAttached = () => {
      const win = window()
      if (!win || win.isDestroyed() || attached) return
      win.contentView.addChildView(view)
      attached = true
      view.setBounds(PARKED)
    }
    const history = (direction: 'back' | 'forward' | 'reload'): Promise<void> => {
      if (direction === 'back' && !contents.navigationHistory.canGoBack()) return Promise.resolve()
      if (direction === 'forward' && !contents.navigationHistory.canGoForward()) return Promise.resolve()
      return new Promise((resolve, reject) => {
        const finish = (error?: Error) => {
          clearTimeout(timer)
          contents.removeListener('did-stop-loading', loaded)
          contents.removeListener('did-fail-load', failed)
          contents.removeListener('destroyed', closed)
          if (error) reject(error)
          else resolve()
        }
        const loaded = () => finish()
        const closed = () => finish(new Error('The browser tab closed during navigation.'))
        const failed = (_event: unknown, _code: number, reason: string, address: string, main: boolean) => {
          if (main) finish(loadError(`${reason} loading '${address}'`, address))
        }
        const before = arrivals
        const timer = setTimeout(
          // A page that is up but goes on loading is there to use.
          () => finish(arrivals === before ? loadError('ERR_TIMED_OUT') : undefined),
          15_000,
        )
        contents.once('did-stop-loading', loaded)
        contents.on('did-fail-load', failed)
        contents.once('destroyed', closed)
        try {
          if (direction === 'reload') contents.reload()
          else if (direction === 'back') contents.navigationHistory.goBack()
          else contents.navigationHistory.goForward()
        } catch {
          finish(new Error('Browser navigation could not start. Inspect the page before continuing.'))
        }
      })
    }
    return {
      load: async (url) => {
        ensureAttached()
        // Attaching before the first navigation never settles on a page that has not loaded anything yet.
        const loaded = contents.loadURL(url)
        loaded.catch(() => {})
        await debuggerForPage().ensure()
        await loaded.catch((error: unknown) => {
          throw loadError(error instanceof Error ? error.message : String(error), url)
        })
        // A page whose pane is hidden has no visible area, so it would lay out at 0×0 and taps from a phone would hit
        // nothing. It keeps a fixed desktop-sized viewport until its pane shows it.
        if (!shown) await debuggerForPage().parkedViewport(PARKED)
      },
      url: () => contents.getURL(),
      title: () => contents.getTitle(),
      favicon: () => browserFaviconFrom(contents.getURL(), favicon),
      back: () => history('back'),
      forward: () => history('forward'),
      reload: () => history('reload'),
      inspect: () => {
        framed.forget()
        return isolated<PageSnapshot>('inspect')
      },
      outline: (keep) => framed.outline(keep),
      inspectReadOnly: () => isolated<PageSnapshot>('read'),
      focusedField: () => isolated<BrowserFieldFocus>('focus'),
      fieldAt: async (point) => {
        const at = await debuggerForPage().pointFor(point)
        return at ? isolated<BrowserFieldFocus>('probe', { kind: 'spot', layout: 0, ...at }) : { editable: false }
      },
      input: async (input) => {
        if (!humanInput) throw new Error('This device no longer controls the browser.')
        await debuggerForPage().remoteInput(input)
      },
      adjust: async (change: BrowserTabAdjust) => {
        if (change.hardReload)
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 15_000)
            contents.once('did-stop-loading', () => {
              clearTimeout(timer)
              resolve()
            })
            contents.reloadIgnoringCache()
          })
        if (change.zoom !== undefined) contents.setZoomFactor(change.zoom)
        if (change.colorScheme) await debuggerForPage().colorScheme(change.colorScheme)
        // Only the HTTP cache: cookies, storage and sign-ins in the profile are kept.
        if (change.clearCache) await contents.session.clearCache()
        handlers.onChanged?.()
      },
      act: async (action, aimed) => {
        const result = await (framed.active
          ? framed.act(action, (point) => debuggerForPage().mouse([point], { kind: 'hover' }))
          : isolated<GuestActResult>('act', action))
        if (!result.ok) return result
        if (result.aim) aimed?.(result.aim)
        if (result.insertText !== undefined) await debuggerForPage().insertText(result.insertText)
        else if (result.wheel)
          await debuggerForPage().wheel(result.wheel.x, result.wheel.y, result.wheel.deltaX, result.wheel.deltaY)
        else if (action.kind === 'press') await debuggerForPage().key(action.key, action.shift, action.modifiers)
        else if (
          (action.kind === 'click' || action.kind === 'hover' || action.kind === 'drag') &&
          result.points?.length
        )
          await debuggerForPage().mouse(result.points, {
            kind: action.kind,
            ...(action.kind === 'click' ? { button: action.button, clickCount: action.clickCount } : {}),
          })
        return { ok: true, ...(result.scroll ? { scroll: result.scroll } : {}) }
      },
      pick: (operation) =>
        contents.executeJavaScriptInIsolatedWorld(999, [{ code: browserPickScript(operation) }]) as Promise<PickPoll>,
      // The page's own world is where React and Vue keep components; the script only reads the marked element.
      component: async (marker) =>
        pickedComponent(await contents.executeJavaScript(browserPickComponentScript(marker))),
      crop: async (box): Promise<BrowserScreenshot> => {
        // A layout the agent chose is drawn scaled, so the page's pixels no longer match the view's.
        if (debuggerForPage().layoutSize) throw new Error('No picture while the page is laid out at another size.')
        const zoom = contents.getZoomFactor()
        const { width, height } = view.getBounds()
        const room = 12
        const x = Math.max(0, Math.floor((box.x - room) * zoom))
        const y = Math.max(0, Math.floor((box.y - room) * zoom))
        const rect = {
          x,
          y,
          width: Math.max(1, Math.min(width - x, Math.ceil((box.width + room * 2) * zoom))),
          height: Math.max(1, Math.min(height - y, Math.ceil((box.height + room * 2) * zoom))),
        }
        if (rect.width < 2 || rect.height < 2) throw new Error('The element is out of view.')
        const capture = await contents.capturePage(rect, { stayHidden: true, stayAwake: false })
        if (capture.isEmpty()) throw new Error('The page has no rendered image yet.')
        const original = capture.getSize()
        for (const maximum of [900, 640, 400]) {
          const scale = Math.min(1, maximum / original.width, maximum / original.height)
          const image = capture.resize({
            width: Math.max(1, Math.round(original.width * scale)),
            height: Math.max(1, Math.round(original.height * scale)),
          })
          const bytes = image.toJPEG(70)
          if (bytes.length <= 128000)
            return { mimeType: 'image/jpeg', data: bytes.toString('base64'), ...image.getSize() }
        }
        throw new Error('The element picture is too large.')
      },
      nextFrame: (after) => debuggerForPage().nextFrame(after),
      emulate: (viewport) => debuggerForPage().emulatedViewport(viewport),
      fit: async (size) => {
        await debuggerForPage().fittedViewport(size)
        handlers.onChanged?.()
      },
      screenshot: async (): Promise<BrowserScreenshot> => {
        const browser = debuggerForPage()
        const size = browser.layoutSize
        if (size) {
          // Base64 of at most 128 KB, the same budget as a pane capture.
          const fitScale = Math.min(1, 1920 / Math.max(1, size.width), 1920 / Math.max(1, size.height))
          for (const [quality, factor] of [
            [50, 1],
            [30, 1],
            [20, 0.75],
            [20, 0.5],
          ] as const) {
            const scale = fitScale * factor
            const clip = scale < 1 ? { x: 0, y: 0, width: size.width, height: size.height, scale } : undefined
            const data = await browser.captureJpeg(quality, clip)
            if (data.length <= 170_668)
              return {
                mimeType: 'image/jpeg',
                data,
                width: Math.max(1, Math.min(1920, Math.round(size.width * scale))),
                height: Math.max(1, Math.min(1920, Math.round(size.height * scale))),
              }
          }
          throw new Error('This page image is too large. Use its text snapshot.')
        }
        const capture = await contents.capturePage(undefined, { stayHidden: true, stayAwake: false })
        if (capture.isEmpty())
          throw new Error('The page has no rendered image yet. Show its pane and try capturing again.')
        const original = capture.getSize()
        for (const maximum of [1024, 768, 512]) {
          const scale = Math.min(1, maximum / original.width, 768 / original.height)
          const image = capture.resize({
            width: Math.max(1, Math.round(original.width * scale)),
            height: Math.max(1, Math.round(original.height * scale)),
          })
          const bytes = image.toJPEG(50)
          if (bytes.length <= 128000)
            return { mimeType: 'image/jpeg', data: bytes.toString('base64'), ...image.getSize() }
        }
        throw new Error('The page image is too large to return. Use a text snapshot or a smaller viewport.')
      },
      diagnostics: () => {
        const network = driver?.diagnostics()
        return {
          console: consoleEntries.map((entry) => ({ ...entry })),
          network: network?.network ?? [],
          truncated: consoleTruncated || (network?.truncated ?? false),
        }
      },
      dialog: () => driver?.dialog() ?? null,
      handleDialog: (id, accept, text) => debuggerForPage().handleDialog(id, accept, text),
      setHumanInput: (enabled, local) => {
        humanInput = enabled
        localInput = enabled && !!local
      },
      show(bounds) {
        ensureAttached()
        if (!attached) return
        if (!shown)
          void debuggerForPage()
            .parkedViewport(null)
            .catch(() => {})
        shown = true
        view.setBounds({
          x: Math.round(bounds.x),
          y: Math.round(bounds.y),
          width: Math.max(0, Math.round(bounds.width)),
          height: Math.max(0, Math.round(bounds.height)),
        })
        if (pointer) placePointer()
      },
      point(next) {
        pointer = next
        placePointer()
      },
      hide() {
        pointerWindow.close()
        if (shown)
          void debuggerForPage()
            .parkedViewport(PARKED)
            .catch(() => {})
        shown = false
        if (attached) view.setBounds(PARKED)
        const win = window()
        if (win && !win.isDestroyed() && contents.isFocused()) win.webContents.focus()
      },
      destroy() {
        ElectronGuestFactory.downloadHandlers.delete(contents)
        driver?.dispose()
        pointerWindow.close()
        const win = window()
        if (win && attached) win.contentView.removeChildView(view)
        attached = false
        consoleEntries.length = 0
        if (!contents.isDestroyed()) {
          let pending = ElectronGuestFactory.closing.get(partition)
          if (!pending) {
            pending = new Set()
            ElectronGuestFactory.closing.set(partition, pending)
          }
          let done!: () => void
          const closed = new Promise<void>((resolve) => {
            done = resolve
          })
          pending.add(closed)
          contents.once('destroyed', () => {
            pending!.delete(closed)
            if (!pending!.size) ElectronGuestFactory.closing.delete(partition)
            done()
          })
          contents.close({ waitForBeforeUnload: false })
        }
      },
    }
  }

  private async whenClosed(partition: string): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        Promise.all([...(ElectronGuestFactory.closing.get(partition) ?? [])]),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () =>
              reject(new Error('A browser page did not close. Try clearing the profile again after restarting Ramu.')),
            5000,
          )
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  async clearProfile(profileId: string): Promise<void> {
    const partition = `persist:ramu-browser:${profileId}`
    await this.whenClosed(partition)
    const profile = session.fromPartition(partition)
    await profile.closeAllConnections()
    await profile.clearStorageData()
    await profile.clearAuthCache()
    await profile.clearCache()
    await profile.cookies.flushStore()
  }

  async clearTemporary(partition: string): Promise<void> {
    await this.whenClosed(partition)
    const profile = session.fromPartition(partition)
    await profile.closeAllConnections()
    await profile.clearStorageData()
    await profile.clearAuthCache()
    await profile.clearCache()
  }
}
