import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const opened = vi.hoisted(() => ({ external: [] as string[], browser: [] as unknown[][] }))
vi.mock('../src/ipc', () => ({ invoke: async (_method: string, url: string) => void opened.external.push(url) }))
vi.mock('../src/views/browserPane', () => ({ openBrowser: (...args: unknown[]) => void opened.browser.push(args) }))

const { openActionPlace, takeWaitingBrowser, takeWaitingScreen } = await import('../src/chat/openActionPlace')

const events: { type: string; detail: unknown }[] = []
beforeEach(() => {
  events.length = 0
  opened.external.length = 0
  opened.browser.length = 0
  vi.stubGlobal('window', {
    dispatchEvent: (event: CustomEvent) => events.push({ type: event.type, detail: event.detail }),
  })
})
afterEach(() => vi.unstubAllGlobals())

it('opens a link in the person’s browser and a Settings section in place, without leaving for the thread', async () => {
  const showThread = vi.fn()
  await openActionPlace(
    { kind: 'url', url: 'https://bank.example/approve', label: 'Approve' },
    { taskId: 't', showThread },
  )
  await openActionPlace({ kind: 'settings', section: 'computer', label: 'Turn on' }, { taskId: 't', showThread })
  expect(opened.external).toEqual(['https://bank.example/approve'])
  expect(events).toEqual([{ type: 'ramu:settings', detail: { section: 'computer' } }])
  expect(showThread).not.toHaveBeenCalled()
})

it('opens the thread’s browser tab through its workspace', async () => {
  const ws = {} as never
  const showThread = vi.fn()
  await openActionPlace({ kind: 'browser', tabId: 'tab-1', label: 'Sign in' }, { taskId: 't', ws, showThread })
  expect(showThread).toHaveBeenCalled()
  expect(opened.browser).toEqual([[ws, 't', { id: 'tab-1' }]])
})

it('opens the thread’s test device or computer as a tab through its workspace', async () => {
  const openView = vi.fn()
  const showThread = vi.fn()
  const ws = { openView } as never
  await openActionPlace({ kind: 'device', label: 'Open device' }, { taskId: 't', ws, showThread })
  await openActionPlace({ kind: 'computer', label: 'Open computer' }, { taskId: 't', ws, showThread })
  expect(showThread).toHaveBeenCalledTimes(2)
  expect(openView.mock.calls).toEqual([
    ['t', { kind: 'screen', screen: 'device' }],
    ['t', { kind: 'screen', screen: 'computer' }],
  ])
  expect(events).toEqual([])
  expect(takeWaitingScreen('t', 'device')).toBe(false)
})

it('keeps a device asked for without its workspace until the thread’s device row opens its tab, once', async () => {
  await openActionPlace({ kind: 'device', label: 'Open device' }, { taskId: 't', showThread: () => {} })
  expect(events).toEqual([{ type: 'ramu:open-computer', detail: { taskId: 't', device: true } }])
  expect(takeWaitingScreen('t', 'computer')).toBe(false)
  expect(takeWaitingScreen('t', 'device')).toBe(true)
  expect(takeWaitingScreen('t', 'device')).toBe(false)
})

it('keeps a browser tab asked for without its workspace until the thread shows, once', async () => {
  const showThread = vi.fn()
  await openActionPlace({ kind: 'browser', tabId: 'tab-9', label: 'Sign in' }, { taskId: 'other', showThread })
  expect(showThread).toHaveBeenCalled()
  expect(opened.browser).toEqual([])
  expect(events).toEqual([{ type: 'ramu:open-browser', detail: { taskId: 'other' } }])
  expect(takeWaitingBrowser('someone-else')).toBeUndefined()
  expect(takeWaitingBrowser('other')).toBe('tab-9')
  expect(takeWaitingBrowser('other')).toBeUndefined()
  await openActionPlace({ kind: 'browser', label: 'Open browser' }, { taskId: 'other', showThread })
  expect(takeWaitingBrowser('other')).toBeNull()
})
