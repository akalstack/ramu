// The phone's real store in Node, against a host whose every answer and event the test decides: what it asks, how long
// each answer takes, and how long the one JavaScript thread is kept from anything else, such as a tap.
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { JSDOM } from 'jsdom'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const src = new URL('../src/', import.meta.url)
const packages = new URL('../../../packages/', import.meta.url)

/** Loads the app's sources as the app bundles them, with `stand` in place of the modules only a phone has. */
function loader(stand, timers = { setTimeout }) {
  const loaded = new Map()
  const load = (url) => {
    const path = [url, ...['.ts', '.tsx', '/index.ts'].map((end) => new URL(url.href + end))].find(
      (candidate) => /\.tsx?$/.test(candidate.href) && existsSync(candidate),
    )
    if (!path) throw Error(`No module at ${url.href}`)
    const name = path.href.replace(src.href, '')
    if (stand[name]) return stand[name]
    if (loaded.has(path.href)) return loaded.get(path.href).exports
    const module = { exports: {} }
    loaded.set(path.href, module)
    const code = ts.transpileModule(readFileSync(path, 'utf8'), {
      // Its name says whether `<T>` is a type or an element.
      fileName: path.pathname,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText
    new Function('setTimeout', 'module', 'exports', 'require', code)(
      timers.setTimeout,
      module,
      module.exports,
      (id) => {
        if (stand[id]) return stand[id]
        if (id.startsWith('.')) return load(new URL(id, path))
        const own = /^@ramu\/([^/]+)(?:\/(.+))?$/.exec(id)
        return own ? load(new URL(`${own[1]}/src/${own[2] ?? 'index'}`, packages)) : require(id)
      },
    )
    return module.exports
  }
  return (path) => load(new URL(path, src))
}

/** How much longer a time limit is on a shared build machine, which runs other tests beside this one. */
export const HEADROOM = process.env.CI ? 3 : 1
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** Waits until `ready` says so, and fails with `what` when it never does. */
export async function until(ready, what, ms = 5000) {
  const ends = Date.now() + ms
  while (!ready()) {
    if (Date.now() > ends) throw new Error(`Timed out waiting for ${what}`)
    await wait(2)
  }
}

/**
 * The store paired with one host, `h`. `answer(method, args)` gives the host's answer, or a promise of it; `profile` is
 * what the phone saved when it last ran. Its timers end with `test`, passed or failed, so nothing is left running.
 * `network` is whether the phone has one as it starts. `pages` holds the pages of threads it saved, as its files do. `within(load, React)` draws something of the app inside the store.
 */
export async function phoneStore(
  test,
  { answer, profile = {}, pages = new Map(), within = () => null, network = true },
) {
  const dom = new JSDOM('<div id="app"></div>')
  const before = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: dom.window, document: dom.window.document })
  const calls = []
  let saved
  let appState = () => {}
  let networkState = () => {}
  const listeners = new Set()
  // A wait the app began, such as one a minute long for a sent message, ends with the test too.
  const waits = new Set()
  const later = (run, ms, ...args) => {
    const timer = setTimeout(run, ms, ...args)
    waits.add(timer)
    return timer
  }
  const load = loader(
    {
      'react-native': {
        Alert: { alert() {} },
        AppState: {
          currentState: 'active',
          addEventListener: (event, listener) => (event === 'change' && (appState = listener), { remove() {} }),
        },
        NativeModules: {},
        Platform: { OS: 'ios' },
      },
      'expo/fetch': { fetch: async () => Promise.reject(new Error('No network')) },
      'expo-device': {},
      'expo-network': {
        addNetworkStateListener: (listener) => ((networkState = listener), { remove() {} }),
        getNetworkStateAsync: async () => ({ isConnected: network }),
        getIpAddressAsync: async () => '',
      },
      'expo-constants': { default: {} },
      'runtime/socketTransport.ts': {},
      'runtime/readPicked.ts': { pickedBase64: async () => 'YWJj' },
      'runtime/account.ts': { relay: async () => {} },
      'runtime/toast.ts': { showError() {} },
      'runtime/deviceOs.ts': { thisDeviceOs: () => ({}) },
      'runtime/secureRandom.ts': { secureRandom: async () => null },
      'runtime/phoneSealed.ts': { phoneSealed: { fetch: (plain) => plain } },
      'runtime/deviceKey.ts': { ensurePhoneProver: async () => null },
      'storage/index.ts': {
        deleteToken: async () => {},
        readLocal: (defaults) => ({
          ...defaults,
          computers: [{ id: 'h', name: 'Studio', address: 'https://studio.test', status: 'online' }],
          ...structuredClone(profile),
        }),
        oneTabAtATime: (_, work) => work(),
        onOtherTab: () => () => {},
        readKeyBound: async () => true,
        readRenewedAt: async () => Date.now(),
        readDrafts: () => null,
        readFailuresSeen: () => ({}),
        readLastVisit: () => 0,
        saveLastVisit() {},
        readOutbox: () => null,
        readSendJournal: () => [],
        writeDrafts() {},
        readPageCopy: async (thread) => structuredClone(pages.get(thread) ?? null),
        writePageCopy: async (thread, page) => void pages.set(thread, structuredClone(page)),
        dropPageCopies: (kept) => [...pages.keys()].forEach((thread) => kept(thread) || pages.delete(thread)),
        readToken: async () => 'token',
        saveKeyBound: async () => {},
        saveRenewedAt: async () => {},
        saveToken: async () => {},
        writeLocal: async (next) => void (saved = structuredClone({ chats: next.chats, projects: next.projects })),
        writeOutbox() {},
        writeSendJournal() {},
      },
    },
    { setTimeout: later },
  )
  load('runtime/transport').registerSocketProvider(
    () => ({
      state: 'ready',
      whenReady: async () => {},
      invoke: async (method, args) => {
        const call = { method, args, bytes: 0 }
        calls.push(call)
        const result = await answer(method, structuredClone(args))
        await wait(0)
        // As it arrives: text, parsed on the one thread.
        const text = JSON.stringify(result ?? null)
        call.bytes = text.length
        return JSON.parse(text)
      },
      watch: () => () => {},
      listen: (listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    }),
    () => {
      for (const listener of listeners) listener.state?.('closed')
    },
  )
  const { StoreProvider, useStore } = load('runtime/store')
  const React = require('react')
  const { createRoot } = require('react-dom/client')
  let store
  const Reader = () => ((store = useStore()), null)
  const root = createRoot(dom.window.document.getElementById('app'))
  root.render(React.createElement(StoreProvider, null, React.createElement(Reader), within(load, React)))
  await until(() => store, 'the store')

  let closed = false
  const close = async () => {
    if (closed) return
    closed = true
    root.unmount()
    await wait(5)
    waits.forEach(clearTimeout)
    dom.window.close()
    Object.assign(globalThis, before)
  }
  test.after(close)
  return {
    get store() {
      return store
    },
    calls,
    /** One of the app's own modules, as the store has it. */
    load,
    /** What was asked since `from`, by method, with how often and how much came back. */
    asked(from = 0) {
      const by = {}
      for (const { method, bytes } of calls.slice(from)) {
        by[method] ??= { times: 0, bytes: 0 }
        by[method].times++
        by[method].bytes += bytes
      }
      return by
    },
    saved: () => saved,
    push(channel, payload) {
      for (const listener of [...listeners]) listener.event(channel, payload)
    },
    app: (state) => appState(state),
    /** The phone joins or loses its network. */
    network: (isConnected) => networkState({ isConnected }),
    /** Runs `work` and answers how long the thread was kept busy at a stretch meanwhile, at most. */
    async longestTask(work) {
      let longest = 0
      let last = performance.now()
      let used = process.cpuUsage()
      const timer = setInterval(() => {
        const now = performance.now()
        const { user, system } = process.cpuUsage(used)
        // Time this process spent waiting for a busy computer is not work it did.
        longest = Math.max(longest, Math.min(now - last - 1, (user + system) / 1000))
        last = now
        used = process.cpuUsage()
      }, 1)
      try {
        await work()
        await wait(5)
      } finally {
        clearInterval(timer)
      }
      return longest
    },
    close,
  }
}

const words = 'the quick brown fox edits src/runtime/store.tsx and runs the tests again; '
/** A thread's transcript of `count` events in turns of forty: messages, replies, tool calls and their results. */
export const transcriptOf = (count) =>
  Array.from({ length: count }, (_, at) => {
    const step = at % 40
    const event =
      step === 0
        ? { kind: 'user', text: `Question ${at}. ${words}`, at: 1_790_000_000_000 + at * 1000, messageId: `m${at}` }
        : step === 39
          ? { kind: 'result', isError: false, text: 'Done.', costUsd: null, at: 1_790_000_000_000 + at * 1000 }
          : step % 3 === 0
            ? { kind: 'text', text: `## Step ${at}\n\n${words.repeat(4)}\n\n- **One** ${words}` }
            : step % 3 === 1
              ? { kind: 'tool-use', toolUseId: `u${at}`, name: 'Bash', summary: words, input: words.repeat(2) }
              : { kind: 'tool-result', toolUseId: `u${at - 1}`, isError: false, summary: words }
    return { seq: at + 1, event }
  })

/** `agent.page` as the host gives it, a page being `size` rows and the rest of the turn they begin in. */
function pageOf({ events, edits = 0, apart = [] }, { held, before }, size = 300) {
  const cursor = events.length + edits
  const markAt = (count) => `${count}.${JSON.stringify(events[count - 1]?.event)?.slice(0, 200) ?? ''}`
  const same = !!held && held.cursor <= cursor && held.mark === markAt(parseInt(held.mark))
  const position = { cursor, mark: markAt(events.length), lastSeq: events.length, revision: cursor }
  const around = (from) => ({ from, complete: from <= 1, apart: apart.filter(({ seq }) => seq < from) })
  const start = (last, rows) => {
    const from = Math.max(1, last - rows + 1)
    const turn = events.slice(0, from).findLast(({ event }) => event.kind === 'user')
    return turn && turn.seq > from - size ? turn.seq : from
  }
  if (same && before) {
    const from = start(held.from - 1, before === 'wide' ? 2000 : size)
    const rows = events.slice(from - 1, held.from - 1)
    return { ...position, ...held, reset: false, ...around(from), events: rows }
  }
  if (same && cursor - held.cursor <= 1000)
    return { reset: false, ...position, ...around(held.from), events: events.slice(held.cursor) }
  const from = events.length ? start(events.length, size) : 0
  return { reset: true, ...(same ? { same } : {}), ...position, ...around(from), events: events.slice(from - 1) }
}

/**
 * A host with these threads, `{ id, events }`, that answers as Ramu does. `older` leaves out what a new host adds;
 * without `pages` it is only from before a thread could be read a page at a time.
 */
export function hostOf(threads, { older = false, pages = !older, helpers = 0 } = {}) {
  const settings = { provider: 'claude-code', model: 'opus', effort: 'high', access: 'full', autoFallback: true }
  const of = (sessionId) => threads.find((thread) => `s-${thread.id}` === sessionId)
  const session = (thread) => ({
    id: `s-${thread.id}`,
    taskId: thread.id,
    provider: 'claude-code',
    settings,
    cwd: '/work',
    additionalDirs: [],
    covers: ['/work'],
    state: thread.state ?? 'idle',
    providerSessionId: null,
    parentId: null,
    createdAt: 1,
    title: thread.id,
  })
  return (method, args) => {
    switch (method) {
      case 'background.status':
        return { protocol: PROTOCOL_VERSION, platform: 'darwin' }
      case 'tasks.list':
        return threads.map((thread, at) => ({
          id: thread.id,
          projectId: 'standalone',
          title: thread.id,
          mode: 'current',
          workspaceId: null,
          status: thread.state === 'running' ? 'running' : 'idle',
          createdAt: at + 1,
          lastActiveAt: thread.movedAt ?? at + 1,
          pinnedAt: null,
          executionState: thread.state ?? 'idle',
          snapshotAt: Date.now(),
          ...(older
            ? {}
            : {
                branch: 'main',
                mainSession: {
                  id: `s-${thread.id}`,
                  settings,
                  cursor: thread.events.length + (thread.edits ?? 0),
                  lastSeq: thread.events.length,
                },
              }),
        }))
      case 'agent.all':
        return [
          ...threads.map(session),
          ...Array.from({ length: helpers }, (_, at) => ({
            ...session(threads[0]),
            id: `helper-${at}`,
            parentId: `s-${threads[0].id}`,
            title: words,
          })),
        ]
      case 'agent.tail':
        return { complete: false, events: of(args[0]).events.slice(-300) }
      case 'agent.page': {
        if (!pages) throw new Error('Unknown method agent.page')
        return pageOf(of(args[0]), args[1])
      }
      case 'agent.changes': {
        const thread = of(args[0])
        const [, cursor] = args
        const cursorNow = thread.events.length + (thread.edits ?? 0)
        const base = { cursor: cursorNow, lastSeq: thread.events.length, revision: cursorNow }
        return cursor && cursor <= cursorNow
          ? { reset: false, ...base, events: thread.events.slice(cursor) }
          : { reset: true, ...base, events: thread.events }
      }
      case 'projects.list':
      case 'agent.catalog':
      case 'tasks.bindings':
      case 'notices.list':
      case 'activity.status':
        return []
      case 'usage.get':
      case 'settings.app':
        return {}
      case 'agent.goal':
        return null
      default:
        throw new Error(`This host does not answer ${method}`)
    }
  }
}
export const PROTOCOL_VERSION = loader({})('../../../packages/contracts/src/index').PROTOCOL_VERSION
