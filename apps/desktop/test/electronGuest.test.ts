import { beforeEach, expect, it, vi } from 'vitest'
import { ElectronGuestFactory } from '../src/main/electronGuest'

const mock = vi.hoisted(() => ({
  listeners: new Map<string, (...args: any[]) => void>(),
  execute: vi.fn(),
  reload: vi.fn(),
  permission: vi.fn(),
  check: vi.fn(),
  command: vi.fn(),
  userAgent: vi.fn(),
  sessionListeners: new Map<string, (...args: any[]) => void>(),
  preferences: {} as Record<string, unknown>,
}))
vi.mock('electron', () => ({
  session: {
    fromPartition: () => ({
      setPermissionRequestHandler: mock.permission,
      setPermissionCheckHandler: mock.check,
      getUserAgent: () =>
        'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) ramu/0.1.0 Chrome/152.0.7977.130 Electron/44.7.0 Safari/537.36',
      setUserAgent: mock.userAgent,
      on: (event: string, listener: (...args: any[]) => void) => mock.sessionListeners.set(event, listener),
    }),
  },
  WebContentsView: class {
    constructor(options: { webPreferences: Record<string, unknown> }) {
      mock.preferences = options.webPreferences
    }
    webContents = {
      getURL: () => 'https://www.youtube.com/watch?v=example',
      setWindowOpenHandler() {},
      on: (event: string, listener: (...args: any[]) => void) => mock.listeners.set(event, listener),
      executeJavaScriptInIsolatedWorld: mock.execute,
      once: (event: string, listener: (...args: any[]) => void) => mock.listeners.set(event, listener),
      removeListener: (event: string) => mock.listeners.delete(event),
      reload: mock.reload,
      debugger: { on() {}, isAttached: () => true, sendCommand: mock.command },
    }
  },
}))
beforeEach(() => {
  vi.clearAllMocks()
  mock.listeners.clear()
  mock.sessionListeners.clear()
})
const create = () =>
  new ElectronGuestFactory(() => null).create('persist:ramu-browser:default', {
    onNavigate: () => true,
    onOpenWindow() {},
    onCrash() {},
  })

it('tracks a site favicon, rejects another origin and clears the icon on navigation', () => {
  const page = create()
  mock.listeners.get('page-favicon-updated')!({}, [
    'https://tracking.test/icon.png',
    'https://www.youtube.com/favicon.ico',
  ])
  expect(page.favicon?.()).toBe('https://www.youtube.com/favicon.ico')
  mock.listeners.get('did-navigate')!()
  expect(page.favicon?.()).toBeNull()
})

it('keeps the page sandboxed without a preload and denies permissions and downloads', () => {
  create()
  expect(mock.preferences).toMatchObject({
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    webSecurity: true,
  })
  expect(mock.preferences).not.toHaveProperty('preload')
  // Sign-in pages refuse an embedded browser that names Electron or the app.
  expect(mock.userAgent).toHaveBeenCalledWith(
    'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.7977.130 Safari/537.36',
  )
  const answer = vi.fn()
  mock.permission.mock.calls[0]![0](null, 'camera', answer)
  expect(answer).toHaveBeenCalledWith(false)
  expect(mock.check.mock.calls[0]![0]()).toBe(false)
  const preventDefault = vi.fn()
  mock.sessionListeners.get('will-download')!({ preventDefault })
  expect(preventDefault).toHaveBeenCalled()
})

it('takes this computer’s mouse and keyboard only while this computer controls the page, and revokes them at once', () => {
  const page = create()
  const event = { preventDefault: vi.fn() }
  for (const name of ['before-input-event', 'before-mouse-event']) mock.listeners.get(name)!(event, {})
  expect(event.preventDefault).toHaveBeenCalledTimes(2)
  page.setHumanInput(true, true)
  mock.listeners.get('before-mouse-event')!(event, {})
  expect(event.preventDefault).toHaveBeenCalledTimes(2)
  // Another of the person's devices controls it: the page takes that device's input, not this computer's.
  page.setHumanInput(true, false)
  mock.listeners.get('before-mouse-event')!(event, {})
  expect(event.preventDefault).toHaveBeenCalledTimes(3)
  page.setHumanInput(false)
  mock.listeners.get('before-input-event')!(event, {})
  expect(event.preventDefault).toHaveBeenCalledTimes(4)
})

it('lets a phone’s tap and keys reach the page while this computer’s own stay out', async () => {
  const onBlockedInput = vi.fn()
  const page = new ElectronGuestFactory(() => null).create('persist:ramu-browser:default', {
    onNavigate: () => true,
    onOpenWindow() {},
    onCrash() {},
    onBlockedInput,
  })
  page.setHumanInput(true, false)
  const reached: string[] = []
  const report = (name: string, type: string) => {
    let stopped = false
    mock.listeners.get(name)!({ preventDefault: () => (stopped = true) }, { type, key: 'a' })
    if (!stopped) reached.push(type)
  }
  const names: Record<string, string> = { mouseMoved: 'mouseMove', mousePressed: 'mouseDown', mouseReleased: 'mouseUp' }
  // Electron reports what the debugger sends just as it reports this computer's mouse and keyboard.
  mock.command.mockImplementation(async (method: string, params: { type: string }) => {
    if (method === 'Page.getLayoutMetrics') return { cssLayoutViewport: { clientWidth: 400, clientHeight: 800 } }
    if (method === 'Input.dispatchMouseEvent') {
      report('before-mouse-event', names[params.type]!)
      // A press by the person at this computer, while the phone's own is still being handled.
      report('before-mouse-event', 'mouseDown')
    }
    if (method === 'Input.dispatchKeyEvent') report('before-input-event', params.type)
    return {}
  })
  await page.input!({ kind: 'click', x: 0.5, y: 0.5, button: 'left', clickCount: 1 })
  expect(reached).toEqual(['mouseMove', 'mouseDown', 'mouseUp'])
  expect(onBlockedInput).toHaveBeenCalledTimes(3)
  await page.input!({ kind: 'key', key: 'Enter' })
  expect(reached.slice(3)).toEqual(['keyDown', 'keyUp'])
  // Nothing stays open once the phone's input has ended.
  report('before-mouse-event', 'mouseDown')
  report('before-input-event', 'keyDown')
  expect(reached).toHaveLength(5)
  // The agent's click takes the same way while it holds the page.
  page.setHumanInput(false)
  mock.execute.mockResolvedValue({ ok: true, points: [{ x: 10, y: 20 }] })
  await page.act({ kind: 'click', ref: 1, snapshot: 1, button: 'left', clickCount: 1 })
  expect(reached.slice(5)).toEqual(['mouseMove', 'mouseDown', 'mouseUp'])
})

it('reports a press in the page, so a tab nobody drives becomes the person’s, but not a mouse move', () => {
  const onHumanInput = vi.fn()
  const page = new ElectronGuestFactory(() => null).create('persist:ramu-browser:default', {
    onNavigate: () => true,
    onOpenWindow() {},
    onCrash() {},
    onHumanInput,
  })
  const event = { preventDefault: vi.fn() }
  page.setHumanInput(true, true)
  mock.listeners.get('before-mouse-event')!(event, { type: 'mouseMove' })
  expect(onHumanInput).not.toHaveBeenCalled()
  mock.listeners.get('before-mouse-event')!(event, { type: 'mouseDown' })
  mock.listeners.get('before-input-event')!(event, { type: 'keyDown', key: 'a' })
  expect(onHumanInput).toHaveBeenCalledTimes(2)
  // Scrolling and moving into the page keep it, without taking one nobody drives.
  mock.listeners.get('before-mouse-event')!(event, { type: 'mouseWheel' })
  mock.listeners.get('focus')!()
  expect(onHumanInput.mock.calls.map(([kind]) => kind)).toEqual(['press', 'press', 'look', 'look'])
  // Kept out of the page, a press reports nothing.
  page.setHumanInput(false)
  mock.listeners.get('before-mouse-event')!(event, { type: 'mouseDown' })
  mock.listeners.get('focus')!()
  expect(onHumanInput).toHaveBeenCalledTimes(4)
})

it('executes fixed inspection/action code in a separate world with caller text encoded as data', async () => {
  const page = create()
  mock.execute.mockResolvedValue({ ok: true })
  const text = '"); globalThis.compromised = true; //'
  await page.inspect()
  await page.act({ kind: 'type', ref: 2, snapshot: 3, text, submit: false })
  const [world, scripts] = mock.execute.mock.calls[1]!
  expect(world).toBe(999)
  expect(scripts).toHaveLength(1)
  expect(scripts[0].code).toContain(JSON.stringify(text))
  expect(scripts[0].code).not.toContain('require(')
})

it('says why a reload failed, and counts a page that is up but goes on loading as loaded', async () => {
  vi.useFakeTimers()
  const page = create()
  const refused = page.reload()
  mock.listeners.get('did-fail-load')!({}, -102, 'ERR_CONNECTION_REFUSED', 'http://localhost:5173/', true)
  await expect(refused).rejects.toThrow('Nothing answers at localhost:5173. Is the server running?')
  const slow = page.reload()
  mock.listeners.get('did-navigate')!()
  await vi.advanceTimersByTimeAsync(15_000)
  await slow
  const none = expect(page.reload()).rejects.toThrow('The page took too long to answer. Try again.')
  await vi.advanceTimersByTimeAsync(15_000)
  await none
  vi.useRealTimers()
})
