import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { BrowserBridgeCommand, BrowserViewerOperation } from '@ramu/shared/browserBridge'
import { RECONNECT_MS } from '@ramu/shared/control/lease'
import { executeBrowserBridge } from '../src/browser/browserBridge'
import {
  BrowserRuntime,
  HUMAN_IDLE_MS,
  LOCAL_DEVICE,
  type GuestFactory,
  type GuestHandlers,
  type GuestPage,
} from '../src/browser/browserRuntime'
import type { DesktopBrowserBroker } from '../src/browser/desktopBroker'
import { DesktopBrowserViewer } from '../src/browser/desktopViewer'
import { VIEWER_GRACE_MS } from '../src/browser/viewerPresence'

const THREAD = 'thread'
const owner = { hostId: 'desktop', threadId: THREAD }

/** The desktop app's browser with a page that keeps what is typed into it, as a native page does. */
function desktop() {
  let handlers!: GuestHandlers
  let local = false
  const typed: string[] = []
  const loads = vi.fn(async () => {})
  const factory: GuestFactory = {
    create(_partition, given) {
      handlers = given
      return {
        load: loads,
        url: () => 'https://signin.test/',
        title: () => 'Sign in',
        inspect: async () => ({ url: '', title: '', text: typed.join(''), elements: [], truncated: false }),
        act: async () => ({ ok: true }),
        setHumanInput: (_enabled: boolean, here?: boolean) => void (local = !!here),
        show() {},
        hide() {},
        destroy() {},
      } as unknown as GuestPage
    },
    clearTemporary() {},
  }
  const runtime = new BrowserRuntime(factory, () => [])
  /** A key pressed at this computer: the page gets it only while its own input is let through. */
  const type = (key: string) => {
    if (!local) return handlers.onBlockedInput?.()
    handlers.onHumanInput?.()
    typed.push(key)
  }
  const ask = (runId: string, command: BrowserBridgeCommand) =>
    executeBrowserBridge(runtime, owner.hostId, {
      requestId: 'r',
      clientId: 'c',
      threadId: THREAD,
      runId,
      expiresAt: Date.now() + 30_000,
      command,
    })
  // The service reaches the desktop's browser through the real bridge.
  const viewer = new DesktopBrowserViewer({
    view: (_thread: string, command: { kind: 'viewer'; device: string; operation: BrowserViewerOperation }) =>
      ask('viewer', command),
  } as unknown as DesktopBrowserBroker)
  const see = (device = LOCAL_DEVICE) => runtime.list(owner, device)[0]!
  return { runtime, viewer, type, typed, loads, see, ask, handlers: () => handlers }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('keeps the page with the person typing at this computer, although the app asked the service about it once', async () => {
  const { runtime, viewer, type, typed, see, loads } = desktop()
  await runtime.open(owner, 'https://signin.test')
  type('a')
  // The Browser pane asks the service for the thread's tabs when it opens, as this computer.
  await viewer.list(LOCAL_DEVICE, THREAD)
  const { generation } = see()
  for (let second = 0; second < 60; second++) {
    await vi.advanceTimersByTimeAsync(1000)
    type('b')
    expect(see()).toMatchObject({ controller: 'human', paused: false, controlledHere: true, generation })
  }
  expect(typed).toHaveLength(61)
  expect(loads).toHaveBeenCalledTimes(1)
  // The app's window closing its viewer is not the person leaving either.
  viewer.disconnect(LOCAL_DEVICE)
  await vi.advanceTimersByTimeAsync(RECONNECT_MS * 2)
  expect(see()).toMatchObject({ controller: 'human', paused: false })
  runtime.closeAll()
})

it('keeps the page through a service that stopped for longer than a viewer may be silent', async () => {
  const { runtime, viewer, type, typed, see } = desktop()
  await runtime.open(owner, 'https://signin.test')
  await viewer.list(LOCAL_DEVICE, THREAD)
  runtime.pauseForDisconnect()
  await vi.advanceTimersByTimeAsync(120_000)
  type('x')
  expect(typed).toEqual(['x'])
  expect(see()).toMatchObject({ controller: 'human', paused: false })
  runtime.closeAll()
})

it('waits longer for another device, and not at all while its request is still being answered', async () => {
  const { runtime, viewer, see } = desktop()
  const { tab } = await runtime.open(owner, 'https://signin.test')
  await viewer.take('phone', THREAD, tab.id)
  await vi.advanceTimersByTimeAsync(VIEWER_GRACE_MS - 1)
  expect(see('phone').paused).toBe(false)
  let answer!: (value: null) => void
  vi.spyOn(runtime, 'nextFrameForViewer').mockReturnValue(new Promise((done) => (answer = done)))
  const frame = viewer.nextFrame('phone', THREAD, tab.id, 0)
  await vi.advanceTimersByTimeAsync(VIEWER_GRACE_MS * 3)
  expect(see('phone').paused).toBe(false)
  answer(null)
  await frame
  await vi.advanceTimersByTimeAsync(VIEWER_GRACE_MS)
  expect(see('phone').paused).toBe(true)
  runtime.closeAll()
})

it('does not take the service’s own delay for a device that left', async () => {
  const { runtime, viewer, see } = desktop()
  const { tab } = await runtime.open(owner, 'https://signin.test')
  await viewer.take('phone', THREAD, tab.id)
  // The service was held up, so the timer and the requests that waited all come due at once, the timer first.
  vi.setSystemTime(Date.now() + VIEWER_GRACE_MS * 4)
  await vi.advanceTimersByTimeAsync(VIEWER_GRACE_MS)
  expect(see('phone').paused).toBe(false)
  await vi.advanceTimersByTimeAsync(VIEWER_GRACE_MS)
  expect(see('phone').paused).toBe(true)
  runtime.closeAll()
})

it('lets the next key at this computer take a page its last user went away from, once and without a reload', async () => {
  const { runtime, viewer, type, typed, see, loads } = desktop()
  const { tab } = await runtime.open(owner, 'https://signin.test')
  await viewer.take('phone', THREAD, tab.id)
  type('n')
  expect(typed).toEqual([])
  runtime.controllerDisconnected('phone')
  type('y')
  expect(typed).toEqual(['y'])
  expect(see()).toMatchObject({ controller: 'human', controlledHere: true })
  expect(loads).toHaveBeenCalledTimes(1)
  runtime.closeAll()
})

it('counts scrolling and focusing as use, and neither takes a page nobody uses', async () => {
  const { runtime, see, handlers } = desktop()
  const { tab } = await runtime.open({ ...owner, runId: 'r1' }, 'https://signin.test')
  runtime.agentRests(owner, 'r1')
  handlers().onHumanInput?.('look')
  expect(see().controller).toBe('none')
  handlers().onHumanInput?.()
  for (let turn = 0; turn < 4; turn++) {
    await vi.advanceTimersByTimeAsync(HUMAN_IDLE_MS - 1000)
    handlers().onHumanInput?.('look')
    runtime.adoptReleased(tab.id, 'r1', owner)
    expect(see().controller).toBe('human')
  }
  runtime.closeAll()
})

const asks = (tabId?: string) => [{ id: 'q1', threadId: THREAD, runId: 'r1', ...(tabId ? { tabId } : {}) }]

it('leaves a sign-in the agent asked for with the person, however long they read, until they say it is done', async () => {
  const { runtime, type, see, ask } = desktop()
  const { tab } = await runtime.open({ ...owner, runId: 'r1' }, 'https://signin.test')
  await ask('r1', { kind: 'asked', asks: asks(tab.id) })
  type('secret')
  await vi.advanceTimersByTimeAsync(HUMAN_IDLE_MS * 20)
  // Not even another run of the thread may take, read or photograph it, so what was typed reaches no transcript.
  for (const runId of ['r1', 'helper'])
    for (const command of [
      { kind: 'snapshot', tabId: tab.id },
      { kind: 'screenshot', tabId: tab.id },
      { kind: 'wait', tabId: tab.id, text: 'Welcome', timeoutMs: 10 },
      { kind: 'reload', tabId: tab.id },
      { kind: 'close', tabId: tab.id },
    ] as BrowserBridgeCommand[]) {
      const refused = await ask(runId, command).then(
        () => 'allowed',
        (error: Error) => error.message,
      )
      expect(refused).toMatch(/asked the person/)
      expect(refused).not.toContain('secret')
    }
  expect(see()).toMatchObject({ controller: 'human', controlledHere: true })
  expect(runtime.sweepIdle(0)).toBe(0)

  // Done: the page is the agent's at once, with no hand-back by the person.
  await ask('r1', { kind: 'asked', asks: [], done: asks()[0]! })
  expect(see()).toMatchObject({ controller: 'agent' })
  await expect(ask('r1', { kind: 'snapshot', tabId: tab.id })).resolves.toMatchObject({ tab: { controller: 'agent' } })
  runtime.closeAll()
})

it('ends the hold on I can’t without taking the page, and at once when the person hands it back', async () => {
  const { runtime, type, see, ask } = desktop()
  const { tab } = await runtime.open({ ...owner, runId: 'r1' }, 'https://signin.test')
  await ask('r1', { kind: 'asked', asks: asks() })
  type('a')
  await ask('r1', { kind: 'asked', asks: [] })
  expect(see().controller).toBe('human')
  await vi.advanceTimersByTimeAsync(HUMAN_IDLE_MS)
  await expect(ask('r1', { kind: 'snapshot', tabId: tab.id })).resolves.toBeTruthy()

  await ask('r1', { kind: 'asked', asks: asks() })
  type('b')
  runtime.handBack(tab.id, LOCAL_DEVICE, 'r1')
  await expect(ask('r1', { kind: 'snapshot', tabId: tab.id })).resolves.toBeTruthy()
  // The list told again, as after the desktop reattached, does not take it from the agent.
  await ask('r1', { kind: 'asked', asks: asks() })
  await expect(ask('r1', { kind: 'snapshot', tabId: tab.id })).resolves.toBeTruthy()
  runtime.closeAll()
})
