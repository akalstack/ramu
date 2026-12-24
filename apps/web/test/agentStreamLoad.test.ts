import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  session: null as Error | null,
  history: null as Error | null,
  // One function for the life of the test, as the host's own is: a new one each render would load again.
  invoke: (async () => null) as (method: string) => Promise<unknown>,
  on: (_channel: string, _listener: (payload: never) => void) => () => {},
  /** Holds back the next history reads until it resolves. */
  gate: null as Promise<void> | null,
  listeners: new Map<string, (payload: unknown) => void>(),
}))
state.on = (channel, listener) => {
  state.listeners.set(channel, listener as (payload: unknown) => void)
  return () => {}
}
state.invoke = async (method) => {
  if (method === 'agent.get') {
    if (state.session) throw state.session
    return { id: 's', state: 'idle' }
  }
  if (method === 'agent.changes') {
    if (state.history) throw state.history
    await state.gate
    return { reset: false, cursor: 1, lastSeq: 0, revision: 1, events: [] }
  }
  if (method === 'agent.tail') return null
  throw new Error(`unexpected ${method}`)
}
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({}) }))
vi.mock('../src/dataQueries', () => ({
  cachedDataOn: () => undefined,
  ipcQueryKeyOn: () => [],
  queryClient: { setQueryData: () => {} },
}))
vi.mock('../src/ipc', () => ({ ramu: {} }))
vi.mock('../src/hosts', () => ({ ownHostId: () => '' }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: (error: Error) => error.message }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: '', invoke: state.invoke, status: 'connected' }),
}))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: () => ({ on: state.on }) }))
vi.mock('../src/views/agent/lib/threadFollow', () => ({ followThread: () => null }))
vi.mock('../src/hostStorage', () => ({ storeForHost: () => null }))
vi.mock('../src/workspace/offlineCopy', () => ({ keepsOfflineCopy: () => false }))

const { holdTranscript } = await import('../src/views/agent/lib/heldTranscripts')
const { useAgentStream } = await import('../src/views/agent/hooks/useAgentStream')

let root: Root | null = null
let stream: ReturnType<typeof useAgentStream> | null = null
function Harness() {
  stream = useAgentStream('s')
  return null
}
async function open() {
  const container = {
    nodeType: 1,
    nodeName: 'DIV',
    tagName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    ownerDocument: { defaultView: globalThis.window, addEventListener() {}, removeEventListener() {} },
    addEventListener() {},
    removeEventListener() {},
  }
  await act(async () => {
    root = createRoot(container as unknown as Element)
    root.render(createElement(Harness))
  })
  for (let turn = 0; turn < 5; turn++) await act(async () => {})
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('window', {
    event: undefined,
    HTMLIFrameElement: class {},
    addEventListener() {},
    removeEventListener() {},
  })
  state.session = null
  state.history = null
  state.gate = null
  state.listeners.clear()
})
afterEach(() => {
  act(() => root?.unmount())
  root = null
  stream = null
  vi.unstubAllGlobals()
})

it('gives the message box its session when the history cannot be read', async () => {
  state.history = new Error('a shape this app does not know')
  await open()
  expect(stream!.session).toMatchObject({ id: 's' })
  expect(stream!.loadError).toBe('a shape this app does not know')
})

it('keeps why the session could not be read, and drops it once a retry reads it', async () => {
  state.session = new Error('Host busy')
  await open()
  expect(stream!.session).toBeNull()
  expect(stream!.sessionError).toBe('Host busy')
  state.session = null
  await act(async () => stream!.retry())
  for (let turn = 0; turn < 5; turn++) await act(async () => {})
  expect(stream!.session).toMatchObject({ id: 's' })
  expect(stream!.sessionError).toBeNull()
})

const turns = async () => {
  for (let turn = 0; turn < 5; turn++) await act(async () => {})
}
/** A read that waits, and what lets it go. */
function held() {
  let release!: () => void
  state.gate = new Promise<void>((done) => (release = done))
  return async () => {
    release()
    await turns()
  }
}

it('is catching up until the first read returns when it opens on a kept copy', async () => {
  holdTranscript('', 's', { rows: new Map([[1, { event: { kind: 'text', text: 'Saved' } }]]), cursor: 1 })
  const release = held()
  await open()
  expect(stream!.events).toHaveLength(1)
  expect(stream!.seeded).toBe(true)
  expect(stream!.catchingUp).toBe(true)
  await release()
  expect(stream!.catchingUp).toBe(false)
})

it('is catching up from a dropped connection until what it missed is read', async () => {
  await open()
  expect(stream!.catchingUp).toBe(false)
  const connection = state.listeners.get('background:connection')!
  await act(async () => connection({ connected: false }))
  expect(stream!.catchingUp).toBe(true)
  const release = held()
  await act(async () => connection({ connected: true }))
  await turns()
  expect(stream!.catchingUp).toBe(true)
  await release()
  expect(stream!.catchingUp).toBe(false)
})
