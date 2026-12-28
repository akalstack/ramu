import { expect, it, vi, type Mock } from 'vitest'
import { executeBrowserBridge } from '../src/browser/browserBridge'
import type { BrowserRuntime } from '../src/browser/browserRuntime'
import type { BrowserBridgeRequest, BrowserViewerOperation } from '@ramu/shared/browserBridge'
import { DesktopBrowserViewer } from '../src/browser/desktopViewer'
import type { DesktopBrowserBroker } from '../src/browser/desktopBroker'

const TAB = 'tab-1'
type Mocked = Record<
  | 'requireHumanDevice'
  | 'adoptReleased'
  | 'takeControl'
  | 'navigate'
  | 'close'
  | 'closeForViewer'
  | 'inspectForViewer'
  | 'controllerDisconnected'
  | 'controllerReturned'
  | 'claimForHuman'
  | 'wake'
  | 'fitToViewer',
  Mock
>
const runtime = () =>
  ({
    list: vi.fn(() => [{ id: TAB }]),
    wake: vi.fn(async () => {}),
    adoptReleased: vi.fn(),
    takeControl: vi.fn(() => ({ id: TAB, controller: 'human' })),
    requireHumanDevice: vi.fn(),
    navigate: vi.fn(async () => ({ id: TAB })),
    inputAsHuman: vi.fn(async () => {}),
    controllerDisconnected: vi.fn(),
    controllerReturned: vi.fn(),
    claimForHuman: vi.fn(() => null),
    agentRests: vi.fn(),
    captureForViewer: vi.fn(async () => ({ data: 'x' })),
    inspectForViewer: vi.fn(async () => ({
      url: 'https://a.test',
      title: 'A',
      text: 'hi',
      elements: [],
      truncated: false,
      snapshot: 1,
      tab: { id: TAB },
    })),
    close: vi.fn(),
    closeForViewer: vi.fn(),
    fitToViewer: vi.fn(async (_tab, _device, size) => ({ fitted: !!size })),
  }) as unknown as BrowserRuntime & Mocked
const run = (r: BrowserRuntime, operation: BrowserViewerOperation) =>
  executeBrowserBridge(r, 'desktop', {
    requestId: 'r',
    clientId: 'c',
    threadId: 'thread',
    runId: 'viewer',
    expiresAt: Date.now() + 1000,
    command: { kind: 'viewer', device: 'phone', operation },
  })

it('answers a paired device as that device, never adopting a released tab for an agent run', async () => {
  const r = runtime()
  await run(r, { op: 'frame', tabId: TAB })
  await run(r, { op: 'take', tabId: TAB })
  expect(r.adoptReleased).not.toHaveBeenCalled()
  expect(r.takeControl).toHaveBeenCalledWith(TAB, 'phone')
})

it('requires this device to hold the tab before navigating, while allowing close without taking control', async () => {
  const r = runtime()
  r.requireHumanDevice.mockImplementation(() => {
    throw new Error('Take control first.')
  })
  await expect(run(r, { op: 'navigate', tabId: TAB, url: 'https://a.test' })).rejects.toThrow('Take control')
  expect(r.navigate).not.toHaveBeenCalled()
  await run(r, { op: 'close', tabId: TAB })
  expect(r.closeForViewer).toHaveBeenCalledWith(TAB, { hostId: 'desktop', threadId: 'thread' })
})

it('refuses another thread’s tab and pauses the device’s control on disconnect', async () => {
  const r = runtime()
  await expect(run(r, { op: 'frame', tabId: 'other' })).rejects.toThrow('another thread')
  await run(r, { op: 'disconnect' })
  expect(r.controllerDisconnected).toHaveBeenCalledWith('phone')
})

it('scopes live compositor reads to the thread and validates their cursor', async () => {
  const r = runtime()
  r.nextFrameForViewer = vi.fn(async () => null)
  await run(r, { op: 'nextFrame', tabId: TAB, after: 3 })
  expect(r.nextFrameForViewer).toHaveBeenCalledWith(TAB, { hostId: 'desktop', threadId: 'thread' }, 3)
  await expect(run(r, { op: 'nextFrame', tabId: 'other', after: 0 })).rejects.toThrow('another thread')
  await expect(run(r, { op: 'nextFrame', tabId: TAB, after: -1 })).rejects.toThrow('cursor')
})

it('routes viewer read to inspectForViewer instead of mutating agent snapshots', async () => {
  const r = runtime()
  const page = await run(r, { op: 'read', tabId: TAB })
  expect(r.inspectForViewer).toHaveBeenCalledWith(TAB, { hostId: 'desktop', threadId: 'thread' })
  expect(page).toMatchObject({ text: 'hi', snapshot: 1 })
})

/** The service's view of the desktop's browser: what it asks goes through the real bridge to the desktop's runtime. */
const desktopViewer = (r: BrowserRuntime) =>
  new DesktopBrowserViewer({
    view: (_thread: string, command: { kind: 'viewer'; operation: BrowserViewerOperation }) =>
      run(r, command.operation),
  } as unknown as DesktopBrowserBroker)

it('lays the desktop’s own page out at the size the phone asks for, and restores it', async () => {
  const r = runtime()
  const viewer = desktopViewer(r)
  const owner = { hostId: 'desktop', threadId: 'thread' }
  await expect(viewer.fit('phone', 'thread', TAB, { width: 390, height: 700 })).resolves.toEqual({ fitted: true })
  expect(r.fitToViewer).toHaveBeenLastCalledWith(TAB, 'phone', { width: 390, height: 700 }, owner)
  await expect(viewer.fit('phone', 'thread', TAB, null)).resolves.toEqual({ fitted: false })
  expect(r.fitToViewer).toHaveBeenLastCalledWith(TAB, 'phone', null, owner)
  viewer.disconnect('phone')
})

it('reports no phone layout from a desktop app that does not know the request', async () => {
  const viewer = new DesktopBrowserViewer({ view: async () => undefined } as unknown as DesktopBrowserBroker)
  await expect(viewer.fit('phone', 'thread', TAB, { width: 390, height: 700 })).resolves.toEqual({ fitted: false })
  viewer.disconnect('phone')
})

const asAgent = (r: BrowserRuntime, command: BrowserBridgeRequest['command']) =>
  executeBrowserBridge(r, 'desktop', {
    requestId: 'r',
    clientId: 'c',
    threadId: 'thread',
    runId: 'run',
    expiresAt: Date.now() + 1000,
    command,
  })

it('leaves a page the agent shows or only asks about with the person', async () => {
  const r = runtime()
  await asAgent(r, { kind: 'present', tabId: TAB })
  await asAgent(r, { kind: 'rest' })
  expect(r.adoptReleased).not.toHaveBeenCalled()
  const owner = { hostId: 'desktop', threadId: 'thread' }
  expect(vi.mocked(r.agentRests).mock.calls).toEqual([
    [owner, 'run', TAB],
    [owner, 'run'],
  ])
})

it('takes a page nobody uses for the device that uses it, not for one that only looks', async () => {
  const r = runtime()
  r.claimForHuman.mockReturnValue(9)
  await run(r, { op: 'frame', tabId: TAB })
  expect(r.claimForHuman).not.toHaveBeenCalled()
  // Seeing the page again is what brings a device that lost its connection back.
  expect(r.controllerReturned).toHaveBeenCalledWith('phone')
  const input = { kind: 'text', text: 'a' } as const
  await run(r, { op: 'input', tabId: TAB, generation: 3, input })
  expect(r.inputAsHuman).toHaveBeenCalledWith(TAB, 'phone', 9, { hostId: 'desktop', threadId: 'thread' }, input)
})
