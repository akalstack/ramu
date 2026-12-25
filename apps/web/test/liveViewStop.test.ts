import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  cursor: 0,
  slots: [] as any[],
  effects: [] as (() => void)[],
  viewer: false,
  invoke: vi.fn(),
  notify: vi.fn(),
}))
vi.mock('react', async () => ({
  ...(await vi.importActual<typeof import('react')>('react')),
  useState: (value: unknown) => {
    const index = state.cursor++
    if (!(index in state.slots)) state.slots[index] = value
    return [state.slots[index], (next: unknown) => (state.slots[index] = next)]
  },
  useEffect: (run: () => void, deps: unknown[]) => {
    const index = state.cursor++
    if (state.slots[index]?.some((dep: unknown, i: number) => dep === deps[i])) return
    state.slots[index] = deps
    state.effects.push(run)
  },
}))
vi.mock('../src/workspace/HostProvider', () => ({
  HostProvider: 'HostProvider',
  useHost: () => ({ id: 'host', status: 'connected', invoke: state.invoke }),
  useHostConnection: () => ({ offline: false }),
}))
vi.mock('../src/workspace/workspace', () => ({ onHostEvent: () => () => {} }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({}) }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => ({ computers: [] }) }))
vi.mock('../src/workspace/hostOverview', () => ({ useHostOverviews: () => [{ data: { tasks: [] } }] }))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => state.viewer }))
vi.mock('../src/chat/BrowserActivity', () => ({
  readThreadTabs: async () => ({
    tabs: [{ id: 'tab', title: 'Page', url: 'https://example.com', active: true }],
    hostBrowser: true,
  }),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: state.notify }))
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({}) }))
vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage() {} }))
vi.mock('../src/ipc', () => ({ ramu: { on: () => () => {} } }))
vi.mock('../src/Menu', () => ({ Menu: 'Menu' }))
vi.mock('@/components/desktop-button', () => ({ Button: 'Button' }))
vi.mock('@/components/desktop-checkbox', () => ({ Checkbox: 'Checkbox' }))
vi.mock('../src/liveView/liveViewStore', () => ({
  useLiveViewPin: () => ({
    hostId: 'host',
    taskId: 'task',
    hideFromSharing: true,
    pinned: { kind: 'browser', tabId: 'tab', host: true },
  }),
}))
import { liveMethodAllowed } from '@ramu/shared/liveView'
import { LiveWindowView } from '../src/liveView/LiveView'

type Node = { type?: unknown; props: Record<string, any> }
const nodes = (value: unknown): Node[] =>
  Array.isArray(value)
    ? value.flatMap(nodes)
    : !value || typeof value !== 'object'
      ? []
      : [value as Node, ...nodes((value as Node).props?.children)]
const screen = (id: string, key: string) => ({ runtime: { id }, target: { name: id }, screen: key })
/** Draws the view until it has read the thread's screens, and returns its ⋯ menu. */
async function menu(): Promise<{ key: string; label: string; onSelect(): void }[]> {
  const draw = () => {
    state.cursor = 0
    const body = nodes(LiveWindowView()).find((node) => typeof node.type === 'function')!
    const start = state.cursor
    const tree = (body.type as (props: unknown) => unknown)(body.props)
    expect(state.cursor).toBeGreaterThan(start)
    return tree
  }
  draw()
  state.effects.splice(0).forEach((run) => run())
  await new Promise((resolve) => setTimeout(resolve))
  return nodes(draw()).find((node) => node.type === 'Menu')?.props.items ?? []
}

beforeEach(() => {
  vi.useRealTimers()
  vi.stubGlobal('setInterval', () => 1)
  vi.stubGlobal('document', { visibilityState: 'hidden' })
  state.slots = []
  state.effects = []
  state.viewer = false
  state.notify.mockReset()
})
const answer = (screens: Record<string, unknown>) =>
  state.invoke.mockReset().mockImplementation(async (method, key) => {
    // The window above other apps may call nothing else, so an unlisted Stop would only show an error there.
    if (!liveMethodAllowed(method)) throw new Error('That is not available in the live view.')
    if (method === 'computer.session') return screens[key] ?? null
    if (method === 'computer.revoke') return null
  })

it('ends the access of each screen in use, whichever one is on show', async () => {
  answer({ task: screen('local', 'task'), 'test-device:task': screen('test-device:task', 'test-device:task') })
  const stops = (await menu()).filter((entry) => entry.key.startsWith('stop:'))
  expect(stops.map((entry) => entry.label)).toEqual(['Stop computer use', 'Stop using test device'])
  for (const stop of stops) stop.onSelect()
  await new Promise((resolve) => setTimeout(resolve))
  expect(state.notify).not.toHaveBeenCalled()
  expect(state.invoke.mock.calls.filter(([method]) => method === 'computer.revoke')).toEqual([
    ['computer.revoke', 'task'],
    ['computer.revoke', 'test-device:task'],
  ])
})

it('says when stopping fails', async () => {
  answer({ task: screen('test-device:task', 'test-device:task') })
  const stop = (await menu()).find((entry) => entry.key.startsWith('stop:'))!
  state.invoke.mockRejectedValueOnce(new Error('The host did not answer.'))
  stop.onSelect()
  await new Promise((resolve) => setTimeout(resolve))
  expect(state.invoke).toHaveBeenLastCalledWith('computer.revoke', 'test-device:task')
  expect(state.notify).toHaveBeenCalledWith('The host did not answer.')
})

it('offers no Stop to a view-only device', async () => {
  state.viewer = true
  answer({ task: screen('local', 'task') })
  expect(await menu()).toEqual([])
})
