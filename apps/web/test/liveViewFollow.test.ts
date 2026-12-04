import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  effects: [] as (() => void | (() => void))[],
  emit: null as null | ((payload: unknown) => void),
}))
vi.mock('react', async () => ({
  ...(await vi.importActual<typeof import('react')>('react')),
  useEffect: (run: () => void | (() => void)) => void state.effects.push(run),
  useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read(),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'host' }) }))
vi.mock('../src/workspace/workspace', () => ({
  useHostRuntime: () => ({
    on: (_channel: string, listener: (payload: unknown) => void) => {
      state.emit = listener
      return () => (state.emit = null)
    },
  }),
}))

type Store = typeof import('../src/liveView/liveViewStore')
let store: Store
let useFollowLiveUse: typeof import('../src/liveView/useFollowLiveUse').useFollowLiveUse
const saved = new Map<string, string>()
const pin = () => store.useLiveViewPin()
/** Loads the view's saved state as a new window would. */
const reload = async () => {
  vi.resetModules()
  store = await import('../src/liveView/liveViewStore')
  ;({ useFollowLiveUse } = await import('../src/liveView/useFollowLiveUse'))
}
beforeEach(async () => {
  saved.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
  })
  Object.assign(state, { effects: [], emit: null })
  await reload()
})
/** Draws the thread and returns what its agent's calls do. */
const Thread = () => {
  state.effects = []
  useFollowLiveUse({ taskId: 'task', sessionId: 'session' })
  for (const run of state.effects.splice(0)) run()
  return (name: string, result: { isError?: boolean; agentId?: string } = {}) => {
    const { isError = false, agentId } = result
    const call = { toolUseId: name, ...(agentId ? { agentId } : {}) }
    state.emit?.({ sessionId: 'session', event: { kind: 'tool-use', name, summary: '', ...call } })
    state.emit?.({ sessionId: 'session', event: { kind: 'tool-result', isError, summary: '', ...call } })
  }
}

it('never opens a view when the agent uses a browser, computer or test device', () => {
  const uses = Thread()
  uses('mcp__ramu__browser_open')
  uses('computer_click')
  uses('test_device_tap')
  expect(pin()).toBeNull()
})

it('keeps a view the person opened on the surface the agent used last', () => {
  store.floatLiveView('host', 'task')
  const uses = Thread()
  uses('mcp__ramu__browser_open')
  expect(pin()).toMatchObject({ hostId: 'host', taskId: 'task', used: 'browser' })
  uses('test_device_tap')
  expect(pin()).toMatchObject({ used: 'device' })
  // Reads, failures and helpers' calls leave it where it is.
  uses('computer_status')
  uses('computer_click', { isError: true })
  uses('computer_click', { agentId: 'helper' })
  expect(pin()).toMatchObject({ used: 'device' })
})

it('leaves a view of another thread alone', () => {
  store.floatLiveView('host', 'other')
  Thread()('browser_open')
  expect(pin()).toEqual({ hostId: 'host', taskId: 'other', hideFromSharing: true })
})

it('opens where the person last put it, also after a restart, and in the corner when that place is unreadable', async () => {
  store.floatLiveView('host', 'task')
  store.placeLiveView({ x: 0.25, y: 0.5 })
  store.closeLiveView()
  await reload()
  store.floatLiveView('host', 'task')
  expect(pin()?.position).toEqual({ x: 0.25, y: 0.5 })
  store.closeLiveView()
  saved.set('ramu.live-view-memory', JSON.stringify({ position: { x: 'left', y: 2 } }))
  store.floatLiveView('host', 'task')
  expect(pin()?.position).toBeUndefined()
  saved.set('ramu.live-view', JSON.stringify({ hostId: 'host', taskId: 'task', position: { x: null, y: 0 } }))
  await reload()
  expect(pin()).toEqual({ hostId: 'host', taskId: 'task' })
})
