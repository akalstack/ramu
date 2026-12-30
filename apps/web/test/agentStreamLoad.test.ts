import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PageRequest } from '@ramu/shared/transcriptPage'

const state = vi.hoisted(() => ({
  session: null as Error | null,
  history: null as Error | null,
  // One function for the life of the test, as the host's own is: a new one each render would load again.
  invoke: (async () => null) as (method: string, ...args: unknown[]) => Promise<unknown>,
  on: (_channel: string, _listener: (payload: never) => void) => () => {},
  /** Holds back the next history reads until it resolves. */
  gate: null as Promise<void> | null,
  listeners: new Map<string, (payload: unknown) => void>(),
  /** The thread as its host sends it, and the work it left there. */
  rows: [] as { seq: number; event: object }[],
  work: [] as { seq: number; event: object }[],
  /** The last rows a host sends of a long thread before the rest. */
  tail: null as { complete: boolean; events: { seq: number; event: object }[] } | null,
  asked: 0,
  newest: { seq: 0 } as { seq: number; reply?: { seq: number; length: number } },
  checks: 0,
  noted: [] as unknown[][],
  /** What runs when a host that could not be told which threads to stream has been told after all. */
  late: null as (() => void) | null,
  refused: false,
  host: '',
  viewer: false,
  /** What a host that gives pages answers, and what it was asked; none is a host without them. */
  pages: null as ((request: PageRequest) => object) | null,
  requests: [] as object[],
}))
state.on = (channel, listener) => {
  state.listeners.set(channel, listener as (payload: unknown) => void)
  return () => {}
}
state.invoke = async (method, ...args) => {
  if (method === 'agent.get') {
    if (state.session) throw state.session
    return { id: 's', state: 'idle' }
  }
  if (method === 'agent.changes') {
    if (state.history) throw state.history
    await state.gate
    return { reset: false, cursor: 1, lastSeq: 0, revision: 1, events: state.rows }
  }
  if (method === 'agent.page') {
    if (!state.pages) throw new Error("Unknown method 'agent.page'")
    state.requests.push(args[1] as object)
    await state.gate
    return state.pages(args[1] as PageRequest)
  }
  if (method === 'agent.newest') {
    state.checks++
    return state.newest
  }
  if (method === 'agent.tail') return state.tail
  if (method === 'agent.work') {
    state.asked++
    const [, from, to] = args as [string, number, number]
    return state.work.filter(({ seq }) => seq >= from && seq <= to)
  }
  throw new Error(`unexpected ${method}`)
}
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({}) }))
vi.mock('../src/dataQueries', () => ({
  cachedDataOn: () => undefined,
  ipcQueryKeyOn: () => [],
  queryClient: { setQueryData: () => {} },
}))
vi.mock('../src/ipc', () => ({
  ramu: {},
  bridge: { invoke: async (method: string, ...args: unknown[]) => void state.noted.push([method, ...args]) },
}))
vi.mock('../src/hosts', () => ({ ownHostId: () => '' }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: (error: Error) => error.message }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: state.host, invoke: state.invoke, status: 'connected' }),
}))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: () => ({ on: state.on }) }))
vi.mock('../src/views/agent/lib/threadFollow', () => ({
  followThread: (_host: string, _session: string, late: () => void) => {
    state.late = late
    return { ready: state.refused ? Promise.reject(new Error('busy')) : Promise.resolve(), stop() {} }
  },
}))
const disk = new Map<string, string>()
vi.mock('../src/hostStorage', () => ({
  storeForHost: () => ({
    getItem: (key: string) => disk.get(key) ?? null,
    setItem: (key: string, value: string) => void disk.set(key, value),
    removeItem: (key: string) => void disk.delete(key),
  }),
}))
vi.mock('../src/workspace/offlineCopy', () => ({ keepsOfflineCopy: (host: string) => host !== '' }))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => state.viewer }))

const { transcriptsAhead } = await import('../src/views/agent/lib/transcriptsAhead')
const { heldTranscript, holdTranscript } = await import('../src/views/agent/lib/heldTranscripts')
const kept = await import('../src/views/agent/lib/keptThreads')
const { useEarlierWork } = await import('../src/views/agent/hooks/useEarlierWork')
const { useAgentStream } = await import('../src/views/agent/hooks/useAgentStream')

let root: Root | null = null
let stream: ReturnType<typeof useAgentStream> | null = null
let earlier: ReturnType<typeof useEarlierWork> | null = null
let sessionId = 's'
function Harness({ searching = false }: { searching?: boolean }) {
  stream = useAgentStream(sessionId)
  earlier = useEarlierWork(sessionId, stream.events, searching, () => {})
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
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  vi.stubGlobal('window', {
    event: undefined,
    HTMLIFrameElement: class {},
    addEventListener() {},
    removeEventListener() {},
  })
  state.session = null
  state.history = null
  state.gate = null
  state.rows = []
  state.tail = null
  state.newest = { seq: 0 }
  state.checks = 0
  state.noted = []
  state.refused = false
  state.host = ''
  state.viewer = false
  state.pages = null
  state.requests = []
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

it('draws a thread read ahead before its host answers, and keeps those rows as the rest arrives', async () => {
  const row = (seq: number, text: string) => ({ seq, event: { kind: 'user', text } as never })
  const tail = vi.spyOn(transcriptsAhead, 'tail')
  tail.mockReturnValue({ rows: new Map([[2, row(2, 'end')]]), cursor: 0 })
  const current = vi.spyOn(transcriptsAhead, 'isCurrent').mockReturnValue(true)
  let answer = () => {}
  state.gate = new Promise((resolve) => (answer = resolve))
  state.rows = [row(1, 'start'), row(2, 'end')]
  // One this window holds nothing of.
  sessionId = 'ahead'
  await open()
  expect(stream).toMatchObject({ hydrating: false, seeded: true, fresh: true })
  const [shown] = stream!.events
  expect(shown).toMatchObject({ text: 'end' })
  answer()
  for (let turn = 0; turn < 5; turn++) await act(async () => {})
  expect(stream!.events).toMatchObject([{ text: 'start' }, { text: 'end' }])
  expect(stream!.events[1]).toBe(shown)
  tail.mockRestore()
  current.mockRestore()
  sessionId = 's'
})

describe('a piece of a turn', () => {
  const work = (seq: number) => ({ seq, event: { kind: 'tool-use', toolUseId: `u${seq}`, name: 'Bash' } })
  const all = [{ seq: 1, event: { kind: 'user', text: 'Asked' } }, work(2), work(3), work(4)]
  beforeEach(() => void (sessionId = `piece-${Math.random()}`))
  afterEach(() => void (sessionId = 's'))

  it('is not drawn as the conversation while the rest is read', async () => {
    const release = held()
    state.tail = { complete: false, events: [work(3), work(4)] }
    state.rows = all
    await open()
    expect(stream).toMatchObject({ hydrating: true, events: [] })
    await release()
    expect(stream).toMatchObject({ hydrating: false, loadError: null })
    expect(stream!.events).toHaveLength(4)
  })

  it('is not drawn or kept when it is a live row that came before the first read', async () => {
    const release = held()
    state.rows = all
    await open()
    await act(async () => state.listeners.get('agent:event')!({ sessionId, ...work(4) }))
    await turns()
    expect(stream).toMatchObject({ hydrating: true, events: [] })
    // Left before the read ended, it is not what the thread opens on next time.
    act(() => root?.unmount())
    expect(heldTranscript('', sessionId)).toBeUndefined()
    await release()
  })

  it('says why the rest could not be read, and is whole after a retry', async () => {
    state.tail = { complete: false, events: [work(3), work(4)] }
    state.history = new Error('The host took too long')
    await open()
    expect(stream).toMatchObject({ hydrating: false, events: [], loadError: 'The host took too long' })
    state.history = null
    state.rows = all
    await act(async () => stream!.retry())
    await turns()
    expect(stream).toMatchObject({ hydrating: false, loadError: null })
    expect(stream!.events).toHaveLength(4)
  })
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

const marker = (from: number, to: number) => ({
  seq: from - 0.5,
  event: { kind: 'earlier-work', from, to, steps: 1 },
})
const thought = (seq: number, text: string) => ({ seq, event: { kind: 'thinking', text } })
function longThread() {
  holdTranscript('', 's', { rows: new Map(), cursor: 0 })
  state.asked = 0
  state.rows = [marker(1, 2), { seq: 3, event: { kind: 'text', text: 'One' } }, marker(4, 5)]
  state.work = [thought(1, 'Weigh walnuts'), thought(2, 'Then act'), thought(4, 'Weigh pecans'), thought(5, 'Stop')]
}

it('searches earlier work without holding it: closed again, the thread and its held copy are as they were', async () => {
  longThread()
  await open()
  const before = stream!.events
  expect(before).toHaveLength(3)
  await act(async () => root!.render(createElement(Harness, { searching: true })))
  await turns()
  expect([...earlier!.work.values()].flat()).toHaveLength(4)
  expect(earlier!.loading).toBe(false)
  expect(state.asked).toBe(1)
  expect(stream!.events).toBe(before)
  await act(async () => root!.render(createElement(Harness, { searching: false })))
  expect(earlier!.work.size).toBe(0)
  expect(stream!.events).toBe(before)
  await act(async () => root!.unmount())
  expect(heldTranscript('', 's')!.rows.size).toBe(3)
})

it('puts back only the earlier work a quote stands in', async () => {
  longThread()
  await open()
  await act(async () => stream!.openQuotedWork('weigh pecans'))
  expect(stream!.events.map((event) => event.kind)).toEqual(['earlier-work', 'text', 'thinking', 'thinking'])
})

const textRow = (seq: number, text: string) => ({ seq, event: { kind: 'text', text } })
const texts = () => stream!.events.map((event) => ('text' in event ? event.text : event.kind))
const send = (seq: number | undefined, event: object) =>
  act(async () => state.listeners.get('agent:event')!({ sessionId, seq, event }))
const pass = async (ms: number) => {
  await act(async () => vi.advanceTimersByTimeAsync(ms))
  await turns()
}
describe('a reply that did not arrive', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }))
  afterEach(() => vi.useRealTimers())
  /** An open thread of one question, read up to date. */
  async function asked() {
    holdTranscript('', 's', { rows: new Map(), cursor: 0 })
    state.rows = [{ seq: 1, event: { kind: 'user', text: 'Question' } }]
    await open()
    expect(texts()).toEqual(['Question'])
  }

  it('is read when a later row shows that some were left out', async () => {
    await asked()
    state.rows = [textRow(2, 'Answer'), { seq: 3, event: { kind: 'result' } }]
    await send(3, { kind: 'result' })
    expect(texts()).toEqual(['Question', 'result'])
    await pass(600)
    expect(texts()).toEqual(['Question', 'Answer', 'result'])
    expect(state.noted).toEqual([['computers.missedRows', '', 's', 'gap', 1]])
  })

  it('is read when the turn ends and nothing of it came', async () => {
    await asked()
    state.rows = [textRow(2, 'Answer')]
    state.newest = { seq: 2, reply: { seq: 2, length: 6 } }
    await send(undefined, { kind: 'state', state: 'idle' })
    await pass(1_600)
    expect(texts()).toEqual(['Question', 'Answer'])
    expect(state.noted).toEqual([['computers.missedRows', '', 's', 'turn', 1]])
  })

  it('is read to its end when only its first words came', async () => {
    await asked()
    await send(2, { kind: 'text', text: 'Ans' })
    state.rows = [textRow(2, 'Answer')]
    state.newest = { seq: 2, reply: { seq: 2, length: 6 } }
    await send(undefined, { kind: 'state', state: 'idle' })
    await pass(1_600)
    expect(texts()).toEqual(['Question', 'Answer'])
  })

  it('costs one question and no read when nothing is missing', async () => {
    await asked()
    await send(2, { kind: 'text', text: 'Answer' })
    await send(3, { kind: 'result' })
    state.newest = { seq: 3, reply: { seq: 2, length: 6 } }
    state.history = new Error('nothing should be read')
    await send(undefined, { kind: 'state', state: 'idle' })
    await pass(60_000)
    expect(state.checks).toBe(1)
    expect(state.noted).toEqual([])
  })

  it('is read again after the read that follows a dropped connection failed', async () => {
    await asked()
    state.rows = [textRow(2, 'Answer')]
    state.history = new Error('too many remote requests')
    const connection = state.listeners.get('background:connection')!
    await act(async () => connection({ connected: false }))
    await act(async () => connection({ connected: true }))
    await turns()
    expect(stream!.catchingUp).toBe(false)
    expect(texts()).toEqual(['Question'])
    await pass(1_000)
    state.history = null
    await pass(3_000)
    expect(texts()).toEqual(['Question', 'Answer'])
    expect(state.noted).toEqual([['computers.missedRows', '', 's', 'failed', 1]])
  })

  it('is read from another host that could not be told at first which threads to stream', async () => {
    holdTranscript('mini', 's', { rows: new Map(), cursor: 0 })
    state.host = 'mini'
    state.refused = true
    state.rows = [{ seq: 1, event: { kind: 'user', text: 'Question' } }]
    await open()
    expect(texts()).toEqual(['Question'])
    state.rows = [textRow(2, 'Answer')]
    await act(async () => state.late!())
    await turns()
    expect(texts()).toEqual(['Question', 'Answer'])
  })
})

describe('a host that gives pages', () => {
  const { keptThreads } = kept
  const row = (seq: number) => ({
    seq,
    event: seq % 10 === 1 ? { kind: 'user', text: `Asked ${seq}` } : { kind: 'text', text: `Said ${seq}` },
  })
  /** A thread of `last` rows, given ten at a time. */
  const thread = { last: 100, mark: 'a' }
  const between = (from: number, to: number) =>
    Array.from({ length: Math.max(0, to - from + 1) }, (_, at) => row(from + at))
  const place = (from: number) => ({
    cursor: thread.last,
    mark: `${thread.mark}`,
    lastSeq: thread.last,
    revision: thread.last,
    from,
    complete: from === 1,
    apart: [],
  })
  const pages = ({ held, before }: PageRequest) => {
    const same = !!held && held.mark === thread.mark
    if (same && before)
      return { ...place(held.from - 10), reset: false, events: between(held.from - 10, held.from - 1) }
    if (same) return { ...place(held.from), reset: false, events: between(held.cursor + 1, thread.last) }
    return { ...place(thread.last - 9), reset: true, events: between(thread.last - 9, thread.last) }
  }
  const seqs = () => stream!.events.map((event) => stream!.eventSequences.get(event))
  beforeEach(() => {
    sessionId = `paged-${Math.random()}`
    state.pages = pages
    state.host = 'studio'
    Object.assign(thread, { last: 100, mark: 'a' })
    disk.clear()
    // The hosts of the tests before gave none.
    state.listeners.clear()
  })
  afterEach(() => {
    vi.useRealTimers()
    sessionId = 's'
  })

  it('opens on one page, and reads earlier turns when asked without touching the rows drawn', async () => {
    await open()
    // The second goes on from the first, once the host knows to stream this thread.
    expect(state.requests).toEqual([{}, { held: { cursor: 100, mark: 'a', from: 91 } }])
    expect(seqs()).toEqual([91, 92, 93, 94, 95, 96, 97, 98, 99, 100])
    expect(stream).toMatchObject({ earlierLeft: true, hydrating: false })
    const drawn = stream!.events
    await act(async () => void (await Promise.all([stream!.readEarlier('page'), stream!.readEarlier('page')])))
    expect(seqs()[0]).toBe(81)
    expect(stream!.events.slice(10).every((event, index) => event === drawn[index])).toBe(true)
    for (let part = 0; part < 9; part++) await act(async () => stream!.readEarlier('wide'))
    expect(seqs()).toHaveLength(100)
    expect(stream!.earlierLeft).toBe(false)
  })

  it('goes on from what it held, and from what it saved after a restart', async () => {
    await open()
    act(() => root?.unmount())
    thread.last = 102
    state.requests = []
    await open()
    expect(state.requests[0]).toEqual({ held: { cursor: 100, mark: 'a', from: 91 } })
    expect(seqs().at(-1)).toBe(102)
    act(() => root?.unmount())
    keptThreads.flushAll()
    // A window that holds nothing in memory.
    holdTranscript('studio', 'other', { rows: new Map(), cursor: 0 })
    const saved = keptThreads.read('studio', sessionId)!
    expect(saved.position).toMatchObject({ cursor: 102, from: 91 })
    expect([...saved.rows.keys()]).toHaveLength(12)
  })

  it('holds and saves a thread opened from the copy read ahead, though nothing came since', async () => {
    const rows = new Map(between(91, 100).map((item) => [item.seq, item as never]))
    const position = { cursor: 100, mark: 'a', from: 91, complete: false } as never
    const tail = vi.spyOn(transcriptsAhead, 'tail').mockReturnValue({ rows, cursor: 100, position })
    await open()
    tail.mockRestore()
    expect(state.requests[0]).toEqual({ held: { cursor: 100, mark: 'a', from: 91 } })
    // Reading ahead after a reconnect asks this first, and would read the whole page again without it.
    expect(heldTranscript('studio', sessionId)?.position).toMatchObject({ cursor: 100, from: 91 })
    keptThreads.flushAll()
    expect(keptThreads.read('studio', sessionId)?.rows.size).toBe(10)
  })

  it('takes the thread as it is now after a rewind or a restored database', async () => {
    await open()
    act(() => root?.unmount())
    Object.assign(thread, { last: 40, mark: 'b' })
    await open()
    expect(seqs()).toEqual([31, 32, 33, 34, 35, 36, 37, 38, 39, 40])
  })

  it('keeps nothing on a view-only device', async () => {
    state.viewer = true
    await open()
    keptThreads.flushAll()
    expect([...disk]).toEqual([])
  })

  it('leaves a changed row older than its page for when that is read, and shows it as it is then', async () => {
    await open()
    const release = held()
    const reading = stream!.readEarlier('page')
    await send(85, { kind: 'text', text: 'Changed' })
    expect(seqs()).not.toContain(85)
    await release()
    await act(async () => reading)
    expect(texts()).toContain('Changed')
  })
})
