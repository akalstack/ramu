import { BrowserFrames, pageAnswer } from './browserFrames'
import { FramedPage, type GuestActResult, type GuestSession } from './framedPage'
import { randomUUID } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, BrowserContext, Page, CDPSession, Dialog, LaunchOptions } from 'playwright-core'
import { readdirSync, rmSync } from 'node:fs'
import type {
  BrowserDiagnostics,
  BrowserDialog,
  BrowserFieldFocus,
  BrowserLayout,
  BrowserScreenshot,
  BrowserTabAdjust,
} from '@ramu/shared/browserBridge'
import { BROWSER_INPUT_KEY } from '@ramu/shared/browserBridge'
import { plainBrowserError } from '@ramu/shared/browserViewerProblem'
import { heldCookie, type ElectronCookie } from '@ramu/shared/browserImport'
import type { BrowserViewport } from '@ramu/shared/types/browser'
import { browserGuestScript, type GuestSpot } from '@ramu/shared/browserGuestScript'
import { HostDownloads } from './hostDownloads'
import { profileInUse, releaseProfileLock } from './profileLock'
import { browserFaviconFrom } from '@ramu/shared/browserLinks'
import { browserUserAgent, browserUserAgentMetadata } from '@ramu/shared/browserIdentity'
import {
  allowedGuestUrl,
  type GuestFactory,
  type GuestHandlers,
  type GuestPage,
  type PageSnapshot,
} from './browserRuntime'

/** Without automation markers, so websites treat the page as a person's browser rather than a bot. */
const LAUNCH: LaunchOptions = {
  headless: true,
  chromiumSandbox: true,
  timeout: 15_000,
  ignoreDefaultArgs: ['--enable-automation'],
  args: ['--disable-blink-features=AutomationControlled'],
}

/** The layout every page starts with, and has whenever no phone or agent chose another. */
const DEFAULT_VIEWPORT = { width: 1024, height: 768 }
/** How long a load may take before the person or agent hears about it. */
const LOAD_WAIT_MS = 15_000
/** Where Chromium shows that a page would not load; the address it was going to is told apart from it. */
const ERROR_PAGE = 'chrome-error://chromewebdata/'
/** How long that page may take to appear after the load failed; until it has, the tab takes no other load. */
const ERROR_PAGE_MS = 1000
/** How long a new layout waits for input that has not finished. */
const LAYOUT_WAIT_MS = 1000
/** About half a fingertip, in page pixels: how far beside a small control a tap still means it. */
const FINGER_RADIUS = 12
const sameSize = (a: { width: number; height: number }, b: { width: number; height: number }) =>
  a.width === b.width && a.height === b.height

/** Host-owned Chromium. No public debugging port, external executable arguments or page-supplied JS. */
export class HostGuestFactory implements GuestFactory {
  private contexts = new Map<string, Promise<BrowserContext>>()
  private readonly references = new Map<string, number>()
  private readonly idle = new Map<string, NodeJS.Timeout>()
  private readonly downloadFrames = new Map<string, GuestHandlers>()
  private readonly titles = new Map<string, (title: string) => void>()
  private readonly temporaryBrowsers = new Map<string, Browser>()
  private readonly downloadBridges = new Map<string, HostDownloads>()
  private closing = new Set<Promise<unknown>>()
  private closed = false
  constructor(
    private readonly root: string,
    private readonly executable: string,
  ) {
    try {
      for (const name of readdirSync(root))
        if (/^temporary-[a-f0-9-]{36}$/.test(name)) rmSync(join(root, name), { recursive: true, force: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        throw new Error('Temporary host browser data could not be cleaned. Check host storage before Setup.', {
          cause: error,
        })
    }
  }
  private async temporary(partition: string): Promise<BrowserContext> {
    const { chromium } = await import('playwright-core')
    const browser = await chromium.launch({
      executablePath: this.executable,
      ...LAUNCH,
    })
    try {
      const context = await browser.newContext({
        viewport: null,
        acceptDownloads: false,
        permissions: [],
      })
      this.temporaryBrowsers.set(partition, browser)
      return context
    } catch (error) {
      await browser.close()
      throw error
    }
  }
  async preflight(): Promise<void> {
    const { chromium } = await import('playwright-core')
    const browser = await chromium.launch({
      executablePath: this.executable,
      ...LAUNCH,
    })
    await browser.close()
  }
  private context(partition: string): Promise<BrowserContext> {
    if (this.closed) return Promise.reject(new Error('The host browser stopped.'))
    let context = this.contexts.get(partition)
    if (!context) {
      if (this.contexts.size >= 8)
        throw new Error(
          'Close browser tabs in an unused profile before opening another identity (maximum eight active profiles).',
        )
      // Partitions originate in BrowserRuntime, never from a renderer path.
      const id = partition.replace(/^persist:ramu-browser:/, '').replace(/^ramu-browser-temp:/, 'temporary-')
      if (!/^[a-z0-9-]{1,100}$/.test(id)) throw new Error('Invalid host browser partition.')
      const directory = join(this.root, id)
      context = (async () => {
        await Promise.allSettled([...this.closing])
        await mkdir(directory, { recursive: true, mode: 0o700 })
        const { chromium } = await import('playwright-core')
        const launch = () =>
          chromium.launchPersistentContext(directory, {
            executablePath: this.executable,
            ...LAUNCH,
            viewport: null,
            acceptDownloads: false,
            permissions: [],
          })
        const context = partition.startsWith('ramu-browser-temp:')
          ? await this.temporary(partition)
          : await launch().catch(async (error: unknown) => {
              if (!profileInUse(error)) throw error
              // A browser left from an earlier start (a crash, a restart) still holds the profile: free it and retry.
              const outcome = await releaseProfileLock(directory)
              if (outcome === 'cleared' || outcome === 'closed') return launch()
              throw new Error(
                `Another browser is using this browser profile on the host (${directory}). Close it there, or restart Ramu on the host, then try again.`,
                { cause: error },
              )
            })
        try {
          await context.route('**/*', (route) => {
            const request = route.request()
            if (request.isNavigationRequest() && !allowedGuestUrl(request.url())) return route.abort('blockedbyclient')
            return route.continue()
          })
          // Persistent Chromium creates an initial empty page. It is never treated as a thread tab.
          for (const page of context.pages()) await page.close()
          const browser = context.browser()
          if (!browser) {
            await context.close()
            throw new Error('This Chromium runtime cannot provide a private download channel.')
          }
          const downloadProtocol = await browser.newBrowserCDPSession()
          for (const name of [
            'camera',
            'microphone',
            'geolocation',
            'notifications',
            'clipboard-read',
            'clipboard-write',
          ])
            await downloadProtocol.send('Browser.setPermission', { permission: { name }, setting: 'denied' })
          downloadProtocol.on('Target.targetInfoChanged', (event) =>
            this.titles.get(event.targetInfo.targetId)?.(event.targetInfo.title),
          )
          await downloadProtocol.send('Target.setDiscoverTargets', { discover: true })
          const downloads = new HostDownloads(downloadProtocol, join(directory, 'ramu-downloads'), (id) =>
            this.downloadFrames.get(id),
          )
          this.downloadBridges.set(partition, downloads)
          const tracked = this.contexts.get(partition)
          context.on('close', () => {
            if (this.contexts.get(partition) === tracked) this.contexts.delete(partition)
          })
          if (this.closed) {
            await context.close()
            throw new Error('The host browser stopped.')
          }
          return context
        } catch (error) {
          await context.close().catch(() => {})
          await this.temporaryBrowsers
            .get(partition)
            ?.close()
            .catch(() => {})
          this.temporaryBrowsers.delete(partition)
          this.downloadBridges.delete(partition)
          throw error
        }
      })().catch((error) => {
        if (this.contexts.get(partition) === context) this.contexts.delete(partition)
        throw error
      })
      this.contexts.set(partition, context)
    }
    return context
  }
  create(partition: string, handlers: GuestHandlers): GuestPage {
    this.references.set(partition, (this.references.get(partition) ?? 0) + 1)
    const idle = this.idle.get(partition)
    if (idle) clearTimeout(idle)
    this.idle.delete(partition)
    let url = '',
      title = '',
      destroyed = false,
      human = false,
      gone = false,
      arrivals = 0
    /** Loads under way, which end early when the page asks something first. */
    const loading = new Set<() => void>()
    let errorShown = () => {}
    let dialog: { info: BrowserDialog; native: Dialog } | null = null
    const diagnostics: BrowserDiagnostics = { console: [], network: [], truncated: false }
    const push = <T>(entries: T[], value: T) => {
      if (entries.length >= 40) {
        entries.shift()
        diagnostics.truncated = true
      }
      entries.push(value)
    }
    let frameId: string | undefined
    let downloadFrameId: string | undefined
    let targetId: string | undefined
    let cdp: CDPSession | undefined
    let page: Page | undefined
    // The layout size the page currently has: the default, or the controlling phone's screen.
    let viewport = DEFAULT_VIEWPORT
    // Page zoom, as in a desktop browser: the page lays out in fewer CSS pixels, each drawn larger.
    let zoom = 1
    // The agent's chosen layout size, which takes the place of the default and the zoom until it is cleared.
    let emulated: BrowserViewport | null = null
    const css = () =>
      emulated
        ? { width: emulated.width, height: emulated.height }
        : { width: Math.round(viewport.width / zoom), height: Math.round(viewport.height / zoom) }
    const frames = new BrowserFrames(
      {
        send: (method, params) => cdp!.send(method as Parameters<CDPSession['send']>[0], params),
        listen: (receive) => {
          cdp!.on('Page.screencastFrame', receive)
          return () => cdp!.off('Page.screencastFrame', receive)
        },
      },
      { size: DEFAULT_VIEWPORT, exact: true },
    )
    /**
     * Only the page's own size is set, never through Playwright, which resizes the browser's window with it: a window
     * never gets narrower than 500 pixels, so a phone's page was drawn at the left of a picture 500 wide. Taps then
     * landed beside what was touched, and the picture was too low for the viewer.
     */
    const applyLayout = async () => {
      const screen = emulated ?? viewport
      await cdp!.send('Emulation.setDeviceMetricsOverride', {
        ...css(),
        deviceScaleFactor: emulated ? 1 : zoom,
        mobile: emulated?.mobile ?? false,
        screenWidth: screen.width,
        screenHeight: screen.height,
      })
    }
    /** Laying the page out and a person's input take turns, so no tap is placed on a page halfway between two sizes. */
    let turn: Promise<unknown> = Promise.resolve()
    const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
      const run = turn.then(work)
      turn = run.catch(() => {})
      return run
    }
    /** A click whose website dialog waits for an answer must not hold the layout back with it. */
    const afterInput = () =>
      Promise.race([turn, new Promise((resolve) => setTimeout(resolve, LAYOUT_WAIT_MS).unref?.())])
    /** The layout being applied; the agent reads and acts on the page once it is done. */
    let laying: Promise<unknown> = Promise.resolve()
    const layOut = async (change: () => void) => {
      await ready
      const work = async () => {
        const before = css()
        change()
        const size = css()
        // Where things are now, for a tap that is already on its way.
        await pageAnswer(spotted('remember', { x: 0, y: 0, layout: frames.page.layout }))
        frames.relayout(size)
        try {
          await applyLayout()
        } finally {
          // A keyboard took part of the page: the field being typed into comes into view before the page is shown.
          if (size.width === before.width && size.height < before.height) await pageAnswer(isolated('focus'))
          frames.refresh()
        }
      }
      const done = afterInput().then(work)
      laying = done
      turn = done.catch(() => {})
      await done
      handlers.onChanged?.()
    }
    /** Where a point of the picture is on the page now; null when what was there has moved away or is not known. */
    const placed = async (point: { x: number; y: number }, on?: BrowserLayout) => {
      const now = frames.page
      if (!on || on.layout === now.layout || sameSize(on, now))
        return { x: point.x * now.width, y: point.y * now.height }
      const found = await pageAnswer(
        spotted('relocate', { layout: on.layout, x: point.x * on.width, y: point.y * on.height }),
      )
      return found?.points?.[0] ?? null
    }
    const ready = Promise.resolve()
      .then(() => this.context(partition))
      .then(async (context) => {
        if (destroyed) throw new Error('That browser tab is closed.')
        page = await context.newPage()
        page.setDefaultTimeout(10_000)
        page.on('crash', () => {
          gone = true
          handlers.onCrash()
        })
        page.on('close', () => {
          gone = true
          if (!destroyed) handlers.onCrash()
        })
        page.on('dialog', (native) => {
          dialog = {
            native,
            info: {
              id: randomUUID(),
              type: native.type() as BrowserDialog['type'],
              message: native.message().slice(0, 1000),
            },
          }
          for (const asked of [...loading]) asked()
          handlers.onChanged?.()
        })
        // Source files belong to the execution host, so a remote phone never opens an OS picker on the wrong device.
        page.on('filechooser', () => handlers.onChanged?.())
        page.on('popup', (popup) => {
          const address = popup.url()
          void popup.close().catch(() => {})
          if (allowedGuestUrl(address)) handlers.onOpenWindow(address)
        })
        page.on('framenavigated', (frame) => {
          if (frame !== page!.mainFrame()) return
          frameId = undefined
          const failed = frame.url() === ERROR_PAGE
          if (failed) errorShown()
          if (!failed) {
            url = frame.url()
            arrivals++
            if (!handlers.onNavigate(url) && url !== 'about:blank') void page!.close().catch(() => {})
          }
          handlers.onDocumentChanged?.(failed)
          void page!
            .title()
            .then((value) => {
              const next = value.slice(0, 1000)
              if (next === title) return
              title = next
              handlers.onChanged?.()
            })
            .catch(() => {})
          handlers.onChanged?.()
        })
        page.on('console', (message) =>
          push(diagnostics.console, { level: message.type(), message: message.text().slice(0, 500) }),
        )
        page.on('response', (response) => {
          const address = allowedGuestUrl(response.url())
          if (address)
            push(diagnostics.network, {
              origin: address.origin,
              method: response.request().method().slice(0, 10),
              status: response.status(),
            })
        })
        page.on('requestfailed', (request) => {
          const address = allowedGuestUrl(request.url())
          if (address)
            push(diagnostics.network, {
              origin: address.origin,
              method: request.method().slice(0, 10),
              error: 'Request failed',
            })
        })
        cdp = await context.newCDPSession(page)
        await applyLayout()
        const agent = browserUserAgent(await page.evaluate(() => navigator.userAgent))
        await cdp.send('Emulation.setUserAgentOverride', {
          userAgent: agent,
          userAgentMetadata: browserUserAgentMetadata(agent, process.platform, process.arch),
        })
        const targetInfo = (await cdp.send('Target.getTargetInfo')).targetInfo
        targetId = targetInfo.targetId
        await this.downloadBridges.get(partition)?.enable(targetInfo.browserContextId)
        this.titles.set(targetId, (value) => {
          const next = value.slice(0, 1000)
          if (next === title) return
          title = next
          handlers.onChanged?.()
        })
        await cdp.send('Page.enable')
        const bindDownload = (id: string) => {
          if (downloadFrameId) this.downloadFrames.delete(downloadFrameId)
          downloadFrameId = id
          this.downloadFrames.set(id, handlers)
        }
        bindDownload((await cdp.send('Page.getFrameTree')).frameTree.frame.id)
        cdp.on('Page.frameNavigated', (event) => {
          if (event.frame.parentId) return
          bindDownload(event.frame.id)
          // The tab stays where it was going, so a reload tries that address again.
          const { unreachableUrl } = event.frame
          if (unreachableUrl && allowedGuestUrl(unreachableUrl)) {
            url = unreachableUrl
            handlers.onChanged?.()
          }
        })
        if (destroyed) {
          await page.close()
          throw new Error('That browser tab is closed.')
        }
        return page
      })
    ready.catch(() => {
      gone = true
    })
    const isolated = async <T>(
      operation: 'inspect' | 'read' | 'act' | 'focus' | 'probe' | 'remember' | 'relocate',
      action?: Parameters<GuestPage['act']>[0] | GuestSpot,
    ): Promise<T> => {
      await ready
      const evaluate = async () => {
        if (!frameId) {
          const { frameTree } = await cdp!.send('Page.getFrameTree')
          frameId = frameTree.frame.id
        }
        const { executionContextId } = await cdp!.send('Page.createIsolatedWorld', {
          frameId,
          worldName: 'ramu-browser',
        })
        return cdp!.send('Runtime.evaluate', {
          expression: browserGuestScript(operation, action),
          contextId: executionContextId,
          returnByValue: true,
          awaitPromise: true,
        })
      }
      let result: Awaited<ReturnType<typeof evaluate>>
      try {
        result = await evaluate()
      } catch (error) {
        if (operation === 'act') throw error
        frameId = undefined
        result = await evaluate()
      }
      if (result.exceptionDetails) {
        const detail = result.exceptionDetails.exception?.description || result.exceptionDetails.text
        throw new Error(
          detail
            ? `Browser page operation failed: ${detail.slice(0, 200)}`
            : 'The page changed or refused the action. Take a new snapshot.',
        )
      }
      return result.result.value as T
    }
    const spotted = (operation: 'remember' | 'relocate', spot: Omit<GuestSpot, 'kind'>) =>
      isolated<GuestActResult>(operation, { kind: 'spot', ...spot })
    const session = (of: CDPSession): GuestSession => ({
      send: (method, params) => of.send(method as Parameters<CDPSession['send']>[0], params as never),
    })
    const apart = new Map<string, GuestSession>()
    const framed = new FramedPage(
      async () => {
        await ready
        return session(cdp!)
      },
      async (frameId) => {
        const known = apart.get(frameId)
        if (known) return known
        const page = await ready
        for (const frame of page.frames()) {
          if (frame === page.mainFrame()) continue
          // Refused for a frame that shares the page's process: the page's own connection reaches it.
          const own = await page
            .context()
            .newCDPSession(frame)
            .catch(() => null)
          if (!own) continue
          const { frameTree } = await own.send('Page.getFrameTree')
          own.on('close', () => apart.delete(frameTree.frame.id))
          if (apart.has(frameTree.frame.id)) await own.detach().catch(() => {})
          else apart.set(frameTree.frame.id, session(own))
          if (frameTree.frame.id === frameId) break
        }
        return apart.get(frameId) ?? null
      },
    )
    /** A finger's tap. Chromium picks the control it meant when it lands just beside a small one. */
    const tap = async (at: { x: number; y: number }) => {
      const touchPoints = [{ ...at, radiusX: FINGER_RADIUS, radiusY: FINGER_RADIUS }]
      await cdp!.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints })
      await cdp!.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    /**
     * Waits for a load. One that put its page up is done even when that page never finishes loading, and so is one the
     * page answers with a question, which is the person's or the agent's to answer.
     */
    const arrive = async (
      address: string,
      start: (options: { waitUntil: 'domcontentloaded'; timeout: number }) => Promise<unknown>,
    ) => {
      const before = arrivals
      let asked = () => {}
      const question = new Promise<void>((resolve) => (asked = resolve))
      loading.add(asked)
      const failing = new Promise<void>((resolve) => (errorShown = resolve))
      const work = start({ waitUntil: 'domcontentloaded', timeout: LOAD_WAIT_MS })
      work.catch(() => {})
      try {
        await Promise.race([work, question])
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (gone) throw new Error('This page stopped working. Reload it.', { cause: error })
        if (arrivals !== before && /Timeout \d+ms exceeded/.test(message)) return
        if (/net::ERR_(?!ABORTED)/.test(message))
          await Promise.race([failing, new Promise((resolve) => setTimeout(resolve, ERROR_PAGE_MS))])
        const plain = plainBrowserError(message, address)
        throw plain ? new Error(plain, { cause: error }) : error
      } finally {
        loading.delete(asked)
      }
    }
    const history = async (kind: 'back' | 'forward' | 'reload') => {
      const page = await ready
      await arrive(url, (options) =>
        kind === 'back' ? page.goBack(options) : kind === 'forward' ? page.goForward(options) : page.reload(options),
      )
    }
    return {
      load: async (address) => {
        const page = await ready
        await arrive(address, (options) => page.goto(address, options))
        // A page that asks something, or is busy with its own script, answers nothing until it is done.
        title = ((dialog ? null : await pageAnswer(page.title())) ?? title).slice(0, 1000)
      },
      gone: () => gone,
      url: () => url,
      title: () => title,
      favicon: () => {
        const page = allowedGuestUrl(url)
        return page ? browserFaviconFrom(url, new URL('/favicon.ico', page).href) : null
      },
      back: () => history('back'),
      forward: () => history('forward'),
      reload: () => history('reload'),
      inspect: async () => {
        await laying.catch(() => {})
        framed.forget()
        return isolated<PageSnapshot>('inspect')
      },
      outline: async (keep) => {
        await laying.catch(() => {})
        return framed.outline(keep)
      },
      inspectReadOnly: () => isolated<PageSnapshot>('read'),
      focusedField: () => isolated<BrowserFieldFocus>('focus'),
      fieldAt: async ({ on, ...point }) => {
        const at = await placed(point, on)
        if (!at) return { editable: false }
        return isolated<BrowserFieldFocus>('probe', { kind: 'spot', layout: frames.page.layout, ...at })
      },
      adjust: async (change: BrowserTabAdjust) => {
        const page = await ready
        if (change.hardReload) {
          // Wait for the next load, not the current one, so the reload has really reached the website.
          const loaded = page.waitForEvent('domcontentloaded', { timeout: 15_000 }).catch(() => {})
          await cdp!.send('Page.reload', { ignoreCache: true })
          await loaded
        }
        if (change.colorScheme)
          await page.emulateMedia({ colorScheme: change.colorScheme === 'system' ? null : change.colorScheme })
        // Only the HTTP cache: cookies, storage and sign-ins in the profile are kept.
        if (change.clearCache) await cdp!.send('Network.clearBrowserCache')
        if (change.zoom !== undefined && change.zoom !== zoom) {
          const next = change.zoom
          await layOut(() => (zoom = next))
        }
      },
      emulate: (next) => layOut(() => (emulated = next)),
      fit: async (size) => {
        const next = size ?? DEFAULT_VIEWPORT
        if (sameSize(next, viewport)) return
        await layOut(() => (viewport = next))
      },
      act: async (action, aimed) => {
        await laying.catch(() => {})
        const result = await (framed.active
          ? framed.act(action, async ({ x, y }) => (await ready).mouse.move(x, y))
          : isolated<GuestActResult>('act', action))
        if (!result.ok) return result
        if (result.aim) aimed?.(result.aim)
        const page = await ready
        if (result.insertText !== undefined) {
          await page.keyboard.insertText(result.insertText)
        } else if (result.wheel) {
          await page.mouse.move(result.wheel.x, result.wheel.y)
          await page.mouse.wheel(result.wheel.deltaX, result.wheel.deltaY)
        } else if (action.kind === 'press') {
          const key = action.key === 'Space' ? ' ' : action.key
          if (!(
            key.length === 1 ||
            /^(Enter|Escape|Tab|Arrow(Up|Down|Left|Right)|Backspace|Delete|Home|End|PageUp|PageDown|F([1-9]|1[0-2]))$/.test(
              key,
            )
          ))
            throw new Error('Unsupported browser key.')
          const modifiers = [...new Set([...(action.modifiers ?? []), ...(action.shift ? ['Shift'] : [])])]
          await page.keyboard.press([...modifiers, key].join('+'))
        } else if (result.points?.length && ['click', 'hover', 'drag'].includes(action.kind)) {
          const point = result.points[0]!
          await page.mouse.move(point.x, point.y)
          if (action.kind === 'click')
            await page.mouse.click(point.x, point.y, {
              button: action.button ?? 'left',
              clickCount: action.clickCount ?? 1,
            })
          else if (action.kind === 'drag') {
            await page.mouse.down()
            try {
              for (const point of result.points.slice(1)) await page.mouse.move(point.x, point.y, { steps: 5 })
            } finally {
              await page.mouse.up()
            }
          }
        }
        return { ok: true, ...(result.scroll ? { scroll: result.scroll } : {}) }
      },
      setHumanInput: (enabled) => {
        human = enabled
      },
      input: async (input) => {
        if (!human || destroyed) throw new Error('This device no longer controls the browser.')
        const page = await ready
        await inTurn(async () => {
          if (!human || destroyed) throw new Error('This device no longer controls the browser.')
          if (input.kind === 'click') {
            const at = await placed(input, input.on)
            // What was there is gone from the page the person now sees: pressing something else instead would be worse.
            if (!at) return
            if (input.touch && input.button === 'left') await tap(at)
            else await page.mouse.click(at.x, at.y, { button: input.button, clickCount: input.clickCount })
          } else if (input.kind === 'drag') {
            const now = frames.page
            if (input.on && input.on.layout !== now.layout && !sameSize(input.on, now)) return
            await page.mouse.move(input.x * now.width, input.y * now.height)
            await page.mouse.down()
            try {
              await page.mouse.move(input.toX * now.width, input.toY * now.height, { steps: 5 })
            } finally {
              await page.mouse.up()
            }
          } else if (input.kind === 'scroll') {
            const now = frames.page
            // In the page's own pixels, so a page that only got shorter still scrolls the part under the finger.
            const on = input.on ?? now
            const at = input.at && {
              x: Math.min(now.width - 1, input.at.x * on.width),
              y: Math.min(now.height - 1, input.at.y * on.height),
            }
            // Wheel where the finger is, so the scrollable area under it moves, not whatever the last pointer was over. A
            // finger moves no pointer there, which would leave whatever it passed looking hovered.
            if (at && input.touch)
              await cdp!.send('Input.dispatchMouseEvent', {
                type: 'mouseWheel',
                ...at,
                deltaX: input.x,
                deltaY: input.y,
              })
            else {
              if (at) await page.mouse.move(at.x, at.y)
              await page.mouse.wheel(input.x, input.y)
            }
          } else if (input.kind === 'text') await page.keyboard.insertText(input.text)
          else {
            const modifiers = input.modifiers ?? []
            if (!BROWSER_INPUT_KEY.test(input.key) || (input.key.length === 1 && !modifiers.some((m) => m !== 'Shift')))
              throw new Error('Unsupported browser key.')
            // Playwright resolves ControlOrMeta to this host's shortcut key and runs macOS editing commands for it.
            const held = [...new Set(modifiers.map((m) => (m === 'Primary' ? 'ControlOrMeta' : m)))]
            await page.keyboard.press([...held, input.key].join('+'))
          }
        })
      },
      nextFrame: async (after) => {
        await ready
        return frames.next(after)
      },
      screenshot: async (): Promise<BrowserScreenshot> => {
        const page = await ready
        await laying.catch(() => {})
        const size = css()
        const shown = frames.page
        if (size.width <= 1920 && size.height <= 1920) {
          for (const quality of [60, 40, 20]) {
            // CSS pixels, so a zoomed page still matches the size reported to the agent.
            const bytes = await page.screenshot({ type: 'jpeg', quality, timeout: 5000, scale: 'css' })
            if (bytes.length <= 128000)
              return {
                mimeType: 'image/jpeg',
                data: bytes.toString('base64'),
                width: size.width,
                height: size.height,
                page: shown,
              }
          }
        }
        const fitScale = Math.min(1, 1920 / Math.max(1, size.width), 1920 / Math.max(1, size.height))
        for (const factor of [1, 0.75, 0.5]) {
          const scale = fitScale * factor
          const width = Math.max(1, Math.min(1920, Math.round(size.width * scale)))
          const height = Math.max(1, Math.min(1920, Math.round(size.height * scale)))
          const { data } = (await cdp!.send('Page.captureScreenshot', {
            format: 'jpeg',
            quality: 35,
            clip: { x: 0, y: 0, width: size.width, height: size.height, scale },
          })) as { data: string }
          if (data.length <= 170668) return { mimeType: 'image/jpeg', data, width, height, page: shown }
        }
        throw new Error('This page image is too large. Use its text snapshot.')
      },
      diagnostics: () => ({
        console: diagnostics.console.map((entry) => ({ ...entry })),
        network: diagnostics.network.map((entry) => ({ ...entry })),
        truncated: diagnostics.truncated,
      }),
      dialog: () => dialog?.info ?? null,
      handleDialog: async (id, accept, text) => {
        if (!dialog || dialog.info.id !== id) throw new Error('That website dialog changed.')
        const native = dialog.native
        dialog = null
        if (accept) await native.accept(text)
        else await native.dismiss()
      },
      show() {},
      hide() {},
      destroy: () => {
        if (destroyed) return
        destroyed = true
        frames.close()
        if (downloadFrameId) this.downloadFrames.delete(downloadFrameId)
        if (targetId) this.titles.delete(targetId)
        human = false
        this.references.set(partition, Math.max(0, (this.references.get(partition) ?? 1) - 1))
        const closing = ready
          .catch(() => undefined)
          .then(() => page?.close({ runBeforeUnload: false }))
          .catch(() => {})
        this.closing.add(closing)
        void closing.finally(() => this.closing.delete(closing))
        if (!this.references.get(partition) && partition.startsWith('persist:')) {
          const timer = setTimeout(() => {
            this.idle.delete(partition)
            if (this.references.get(partition)) return
            const context = this.contexts.get(partition)
            this.contexts.delete(partition)
            const finishing = Promise.resolve(context)
              .then((context) => context?.close())
              .catch(() => {})
            this.closing.add(finishing)
            void finishing.finally(() => this.closing.delete(finishing))
          }, 5000)
          timer.unref()
          this.idle.set(partition, timer)
        }
      },
    }
  }
  async clearTemporary(partition: string): Promise<void> {
    const context = this.contexts.get(partition)
    this.contexts.delete(partition)
    await Promise.all([...this.closing])
    await (await context)?.close()
    await this.temporaryBrowsers.get(partition)?.close()
    this.temporaryBrowsers.delete(partition)
    this.downloadBridges.delete(partition)
    await rm(join(this.root, partition.replace(/^ramu-browser-temp:/, 'temporary-')), { recursive: true, force: true })
  }
  async clearProfile(profileId: string): Promise<void> {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(profileId)) throw new Error('Invalid browser profile.')
    const partition = `persist:ramu-browser:${profileId}`
    const idle = this.idle.get(partition)
    if (idle) clearTimeout(idle)
    this.idle.delete(partition)
    const context = this.contexts.get(partition)
    this.contexts.delete(partition)
    await Promise.all([...this.closing])
    await (await context)?.close()
    await rm(join(this.root, profileId), { recursive: true, force: true })
  }
  /** Adds one cookie copied from the person's own browser to a profile's website data. Chromium rejects an invalid one. */
  async importCookie(profileId: string, cookie: ElectronCookie): Promise<void> {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(profileId)) throw new Error('Invalid browser profile.')
    const context = await this.context(`persist:ramu-browser:${profileId}`)
    const sameSite: Record<ElectronCookie['sameSite'], 'Lax' | 'Strict' | 'None' | undefined> = {
      lax: 'Lax',
      strict: 'Strict',
      no_restriction: 'None',
      unspecified: undefined,
    }
    await context.addCookies([
      {
        name: cookie.name,
        value: cookie.value,
        // A leading dot applies the cookie to subdomains; without one it stays on that host.
        domain: cookie.domain ?? new URL(cookie.url).hostname,
        path: cookie.path,
        secure: cookie.secure,
        httpOnly: cookie.httpOnly,
        ...(sameSite[cookie.sameSite] ? { sameSite: sameSite[cookie.sameSite] } : {}),
        ...(cookie.expirationDate !== undefined ? { expires: cookie.expirationDate } : {}),
      },
    ])
  }
  /** What a profile holds, so an import can put it back. A cookie kept apart for one embedding site is not listed. */
  async cookies(profileId: string): Promise<ElectronCookie[]> {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(profileId)) throw new Error('Invalid browser profile.')
    const context = await this.context(`persist:ramu-browser:${profileId}`)
    const sameSite = { Lax: 'lax', Strict: 'strict', None: 'no_restriction' } as const
    return (await context.cookies())
      .filter((cookie) => !cookie.partitionKey)
      .map(({ expires, ...cookie }) =>
        heldCookie({
          ...cookie,
          sameSite: sameSite[cookie.sameSite],
          ...(expires > 0 ? { expirationDate: expires } : {}),
        }),
      )
  }
  /** Chromium drops a cookie that is set again with a date in the past; clearing by name would rewrite all the others. */
  removeCookie(profileId: string, cookie: ElectronCookie): Promise<void> {
    return this.importCookie(profileId, { ...cookie, expirationDate: 1 })
  }
  async countCookies(profileId: string): Promise<number> {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(profileId)) throw new Error('Invalid browser profile.')
    return (await (await this.context(`persist:ramu-browser:${profileId}`)).cookies()).length
  }
  /**
   * Closes a profile's browser so what was written to it is on disk before the caller reports success. One with open
   * tabs stays open, so nobody's page goes away: Chromium writes its cookies by itself within half a minute.
   */
  async flushProfile(profileId: string): Promise<void> {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(profileId)) throw new Error('Invalid browser profile.')
    const partition = `persist:ramu-browser:${profileId}`
    if (this.references.get(partition)) return
    const context = this.contexts.get(partition)
    this.contexts.delete(partition)
    await (await context)?.close()
  }
  async close(): Promise<void> {
    this.closed = true
    this.downloadFrames.clear()
    this.titles.clear()
    for (const timer of this.idle.values()) clearTimeout(timer)
    this.idle.clear()
    this.references.clear()
    await Promise.allSettled([...this.closing])
    await Promise.allSettled([...this.contexts.values()].map(async (context) => (await context).close()))
    this.contexts.clear()
    await Promise.allSettled([...this.temporaryBrowsers.values()].map((browser) => browser.close()))
    this.temporaryBrowsers.clear()
    this.downloadBridges.clear()
  }
}
