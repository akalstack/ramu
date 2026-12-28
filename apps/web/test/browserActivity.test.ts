import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { useWorkspace } from '../src/workspace/workspace'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import { BrowserActivity, showBrowserTab } from '../src/chat/BrowserActivity'
import { presentBrowser, seenPresented } from '../src/views/browserPane'

const fixture = vi.hoisted(() => ({
  openView: vi.fn(),
  activateView: vi.fn(),
  existing: null as { id: string; kind: 'browser'; tabId: string } | null,
}))
// The tray is drawn by calling it directly, outside a React render.
vi.mock('react', async () => ({
  ...(await vi.importActual<typeof import('react')>('react')),
  useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read(),
}))
vi.mock('../src/ipc', () => ({ ramu: {} }))
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({ preferences: { liveViewDesktop: true } }) }))
vi.mock('../src/liveView/liveViewStore', () => ({ floatLiveView: vi.fn() }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))
vi.mock('../src/workspace/workspace', () => ({
  useHostTask: () => ({ status: 'running' }),
  useWorkspace: () => ({
    openView: fixture.openView,
    activateView: fixture.activateView,
    workspaceOf: () => 'scope',
    taskUi: { scope: { views: fixture.existing ? [fixture.existing] : [] } },
  }),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local' }) }))
const tab: BrowserTabInfo = {
  id: 'tab',
  hostId: 'local',
  threadId: 'thread',
  runId: 'run',
  profileId: 'default',
  url: 'https://a.test',
  title: 'A',
  controller: 'agent',
  generation: 1,
  paused: false,
  inputReady: false,
  crashed: false,
}

it('shows an owned browser tab without reopening the page, reusing its pane when it exists', () => {
  fixture.openView.mockClear()
  fixture.activateView.mockClear()
  const ws = useWorkspace()
  fixture.existing = null
  showBrowserTab(ws, 'thread', tab)
  expect(fixture.openView).toHaveBeenCalledWith('thread', { kind: 'browser', tabId: 'tab', url: 'https://a.test' })
  fixture.existing = { id: 'view', kind: 'browser', tabId: 'tab' }
  showBrowserTab(useWorkspace(), 'thread', tab)
  expect(fixture.activateView).toHaveBeenCalledWith('thread', 'view')
})

it('lists each tab with who controls it, qualifies stale activity and hides when there are no tabs', () => {
  const html = renderToStaticMarkup(
    BrowserActivity({ state: { taskId: 'thread', tabs: [tab], stale: false, close: vi.fn() } }),
  )
  expect(html).toContain('https://a.test')
  expect(html).toContain('Agent is using this page')
  expect(html).toContain('New browser tab')
  expect(html).toContain('aria-label="Close tab"')
  // A page nobody uses, and one whose control is coming back, show only their title and address.
  for (const quiet of [
    { ...tab, controller: 'none' as const },
    { ...tab, controller: 'human' as const, paused: true, pausedHere: true },
  ]) {
    const row = renderToStaticMarkup(
      BrowserActivity({ state: { taskId: 'thread', tabs: [quiet], stale: false, close: vi.fn() } }),
    )
    expect(row).toContain('https://a.test')
    expect(row).not.toMatch(/using this page|disconnected|Reconnecting|another device/i)
  }
  const stale = renderToStaticMarkup(
    BrowserActivity({ state: { taskId: 'thread', tabs: [tab], stale: true, close: vi.fn() } }),
  )
  expect(stale).toContain('Offline · last-known activity')
  expect(stale).not.toContain('New browser tab')
  expect(BrowserActivity({ state: { taskId: 'thread', tabs: [], stale: false, close: vi.fn() } })).toBeNull()
})

it('marks a page the agent presents on the Browser chip instead of opening it, until the person opens it', () => {
  fixture.existing = null
  fixture.openView.mockClear()
  fixture.activateView.mockClear()
  const draw = () =>
    renderToStaticMarkup(BrowserActivity({ state: { taskId: 'thread', tabs: [tab], stale: false, close: vi.fn() } }))
  expect(draw()).not.toContain('Ready for you to look')
  // Another host's or thread's page says nothing here.
  presentBrowser({ ...tab, hostId: 'another-host' })
  presentBrowser({ ...tab, threadId: 'other' })
  expect(draw()).not.toContain('Ready for you to look')
  presentBrowser(tab)
  const html = draw()
  expect(html).toContain('Ready for you to look')
  expect(fixture.openView).not.toHaveBeenCalled()
  expect(fixture.activateView).not.toHaveBeenCalled()
  seenPresented('local', 'thread')
  expect(draw()).not.toContain('Ready for you to look')
})
