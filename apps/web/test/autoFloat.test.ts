import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  on: true,
  own: 'host',
  engine: true,
  effects: [] as (() => void | (() => void))[],
  emit: null as null | ((payload: unknown) => void),
}))
vi.mock('react', async () => ({
  ...(await vi.importActual<typeof import('react')>('react')),
  useEffect: (run: () => void | (() => void)) => void state.effects.push(run),
  useMemo: (read: () => unknown) => read(),
  useRef: (current: unknown) => ({ current }),
  useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read(),
}))
vi.mock('../src/hosts', () => ({ ownHostId: () => state.own }))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({ preferences: { liveViewDesktop: state.on } }),
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'host', invoke: async () => ({ engine: state.engine ? 'chromium' : undefined }) }),
}))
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
let useAutoFloat: typeof import('../src/liveView/useAutoFloat').useAutoFloat
const saved = new Map<string, string>()
const pin = () => store.useLiveViewPin()
/** Loads the view's saved state as a new window would. */
const reload = async () => {
  vi.resetModules()
  store = await import('../src/liveView/liveViewStore')
  ;({ useAutoFloat } = await import('../src/liveView/useAutoFloat'))
}
beforeEach(async () => {
  saved.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
  })
  Object.assign(state, { on: true, own: 'host', engine: true, effects: [], emit: null })
  await reload()
})
/** Draws the thread and returns what its agent's calls do. */
const Thread = (options: Partial<Parameters<typeof useAutoFloat>[0]> = {}) => {
  state.effects = []
  useAutoFloat({
    taskId: 'task',
    sessionId: 'session',
    events: [{ kind: 'user', text: 'Go', at: 1 }],
    active: true,
    ownDisplay: false,
    ...options,
  })
  for (const run of state.effects.splice(0)) run()
  return async (name: string, result: { isError?: boolean; sessionId?: string; agentId?: string } = {}) => {
    const { isError = false, sessionId = 'session', agentId } = result
    const call = { toolUseId: name, ...(agentId ? { agentId } : {}) }
    state.emit?.({ sessionId, event: { kind: 'tool-use', name, summary: '', ...call } })
    state.emit?.({ sessionId, event: { kind: 'tool-result', isError, summary: '', ...call } })
    await new Promise((resolve) => setTimeout(resolve))
  }
}
const onScreen = (kind: 'browser' | 'computer' | 'device') => {
  state.effects = []
  store.useSurfaceOnScreen('host', 'task', kind, true)
  return state.effects.splice(0)[0]!() as () => void
}

it('floats each surface the agent uses, and follows the one it used last', async () => {
  const uses = Thread()
  await uses('mcp__ramu__browser_open')
  expect(pin()).toMatchObject({ hostId: 'host', taskId: 'task', used: 'browser', auto: true })
  await uses('test_device_tap')
  expect(pin()).toMatchObject({ used: 'device' })
  await uses('computer_click')
  expect(pin()).toMatchObject({ used: 'computer' })
})

it('stays away when Float is off, the thread is not on screen, or nothing was opened', async () => {
  state.on = false
  await Thread()('browser_open')
  state.on = true
  await Thread({ active: false })('browser_open')
  const uses = Thread()
  await uses('browser_status')
  await uses('browser_open', { isError: true })
  await uses('browser_open', { sessionId: 'another' })
  await uses('browser_open', { agentId: 'helper' })
  expect(pin()).toBeNull()
})

it('never shows this computer’s own display to itself, or a browser that shares no picture', async () => {
  await Thread({ ownDisplay: true })('computer_click')
  expect(pin()).toBeNull()
  state.own = 'elsewhere'
  state.engine = false
  await Thread()('browser_open')
  expect(pin()).toBeNull()
  state.engine = true
  await Thread()('browser_open')
  expect(pin()).toMatchObject({ used: 'browser' })
})

it('does not open over a surface already on screen, and leaves once it comes on screen', async () => {
  const hide = onScreen('browser')
  await Thread()('browser_open')
  expect(pin()).toBeNull()
  hide()
  await Thread()('browser_click')
  expect(pin()).toMatchObject({ used: 'browser' })
  onScreen('browser')
  expect(pin()).toBeNull()
})

it('stays closed, also after a restart and through automatic turns, until the person’s next message', async () => {
  const first = { kind: 'user' as const, text: 'Go', at: 1 }
  await Thread()('browser_open')
  store.closeLiveView()
  await Thread()('browser_click')
  await Thread({ events: [first, { kind: 'user', text: 'Checks failed', at: 2, from: { kind: 'ramu', title: '' } }] })(
    'browser_click',
  )
  expect(pin()).toBeNull()
  await reload()
  await Thread()('browser_click')
  expect(pin()).toBeNull()
  await Thread({ events: [first, { kind: 'user', text: 'Again', at: 3 }] })('browser_click')
  expect(pin()).toMatchObject({ auto: true, request: '3' })
})

it('remembers closing a Float the person opened before the agent used anything', async () => {
  store.floatLiveView('host', 'task')
  Thread()
  store.closeLiveView()
  await Thread()('browser_open')
  expect(pin()).toBeNull()
})

it('never replaces or takes away a Float that is the person’s, and opens where they last put it', async () => {
  store.floatLiveView('host', 'other')
  await Thread()('browser_open')
  store.retireLiveView()
  expect(pin()).toMatchObject({ taskId: 'other' })
  store.placeLiveView({ x: 0.25, y: 0.5 })
  store.closeLiveView()
  await Thread()('browser_open')
  expect(pin()).toMatchObject({ taskId: 'task', auto: true, position: { x: 0.25, y: 0.5 } })
  // Moving the one that opened by itself keeps it.
  store.placeLiveView({ x: 0, y: 0 })
  expect(pin()?.auto).toBeUndefined()
  store.retireLiveView()
  expect(pin()).toMatchObject({ taskId: 'task' })
})
