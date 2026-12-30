import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const shared = new URL('../../../packages/shared/src/', import.meta.url)
const loaded = new Map()
/** A shared module as the app bundles it: TypeScript with extensionless relative imports, so Node cannot load it alone. */
function sharedModule(url) {
  const path = url.href.endsWith('.ts') ? url : new URL(`${url.href}.ts`)
  if (loaded.has(path.href)) return loaded.get(path.href)
  const module = { exports: {} }
  loaded.set(path.href, module.exports)
  runInNewContext(
    ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    {
      exports: module.exports,
      require: (id) =>
        sharedModule(
          id.startsWith('@ramu/shared/') ? new URL(id.slice('@ramu/shared/'.length), shared) : new URL(id, path),
        ),
    },
  )
  return module.exports
}
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values?.[key]))
const MB = 1024 * 1024

/**
 * Loads the Resources page with a fake store and React, then draws it to plain elements for one host, the first unless
 * named. `snapshots` stand in for what the hosts answered; `open` draws every thread opened; `poll` runs its reads.
 */
function draw({
  computers,
  shown = computers[0]?.id ?? '',
  chats = [],
  snapshots = {},
  servers = {},
  open = false,
  calls = [],
  alerts = [],
  poll = false,
}) {
  const module = { exports: {} }
  const source = readFileSync(new URL('../src/components/HostResources.tsx', import.meta.url), 'utf8')
  const answers = [snapshots[shown] ?? null, servers[shown] ?? null]
  const store = {
    computers,
    chats,
    invoke: async (...args) => {
      calls.push(args)
      if (args[1] === 'servers.list') return []
      if (args[1] === 'agent.list') return [{ id: `session-of-${args[2]}`, createdAt: 1 }]
    },
  }
  runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      exports: module.exports,
      require: (id) => {
        if (id === 'react/jsx-runtime') return require(id)
        if (id === 'react')
          return {
            // The hook's two readings come first, in order; a thread's `open` is the only other false.
            useState: (initial) => [
              typeof initial === 'object' && answers.length ? answers.shift() : initial === false ? open : initial,
              () => {},
            ],
            useEffect(effect) {
              if (poll) effect()
            },
          }
        if (id === 'react-native')
          return { Alert: { alert: (...args) => alerts.push(args) }, Pressable: 'Pressable', View: 'View' }
        if (id === '@ramu/shared/repeat') return { repeat: () => () => {} }
        if (id.startsWith('@ramu/shared/')) return sharedModule(new URL(id.slice('@ramu/shared/'.length), shared))
        if (id === '../runtime/store') return { useStore: () => store }
        if (id === '../runtime/viewerAccess')
          return {
            canWriteHost: (computer) => computer?.status === 'online' && computer.access !== 'viewer',
          }
        if (id === '../runtime/keptState')
          return { useKeptState: (_key, initial) => [initial === false ? open : initial, () => {}] }
        if (id === '../runtime/feedback') return { failed: (error) => assert.fail(String(error)) }
        if (id === '../theme')
          return {
            useTheme: () => ({ c: new Proxy({}, { get: (_, key) => key }) }),
            radius: {},
            space: { xs: 4, s: 8, m: 12, l: 16 },
            font: {},
            control: { height: { sm: 32 } },
          }
        if (id === '../i18n') return { useSay: () => fill }
        if (id === './ui')
          return { Button: 'Button', IconButton: 'IconButton', Segmented: 'Segmented', T: 'T', tap() {} }
        // Its words count as any text's do.
        if (id === './HostUnreachable') return { OfflineNote: 'T' }
        if (id === './CutText') return { CutText: 'T' }
        if (id === './paneContext') return { useOpenThread: () => (chatId) => calls.push(['open', chatId]) }
        return new Proxy({}, { get: (_, key) => key })
      },
    },
  )
  const { HostResources } = module.exports
  const flat = []
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!node || typeof node !== 'object') return
    if (typeof node.type === 'function') return walk(node.type(node.props))
    flat.push(node)
    walk(node.props?.children)
  }
  const onClose = () => calls.push(['close'])
  walk(HostResources({ host: shown, onClose }))
  const text = (node) =>
    [node.props?.children]
      .flat(Infinity)
      .map((child) => (typeof child === 'string' || typeof child === 'number' ? String(child) : ''))
      .join('')
  return { flat, texts: flat.filter((node) => node.type === 'T').map(text), calls, alerts }
}

const host = { id: 'h1', name: 'Studio', status: 'online', system: { family: 'macos' } }
const snapshot = {
  memory: { totalBytes: 16 * 1024 * MB, availableBytes: 8 * 1024 * MB },
  cores: 8,
  hostCpu: 300,
  ramuBytes: 400 * MB,
  ramuCpu: 20,
  threads: [
    {
      taskId: 't-working',
      rssBytes: 600 * MB,
      cpu: 40,
      items: [{ kind: 'agent', id: 's-working', name: '', rssBytes: 600 * MB }],
    },
    {
      taskId: 't-idle',
      rssBytes: 359 * MB,
      cpu: 0,
      idle: true,
      items: [
        { kind: 'agent', id: 's-idle', name: '', rssBytes: 300 * MB },
        { kind: 'command', id: 'c1', name: 'vite', rssBytes: 59 * MB },
      ],
    },
  ],
}
const chats = [
  { id: 'chat-working', computerId: 'h1', taskId: 't-working', title: 'Fix login', status: 'running' },
  { id: 'chat-idle', computerId: 'h1', taskId: 't-idle', title: 'Tidy styles', status: 'idle' },
]

test('one host: its name as other screens show it, the bars, a compact idle action and one Stop per row', () => {
  const { flat, texts } = draw({ computers: [host], chats, snapshots: { h1: snapshot } })
  assert.ok(texts.includes('Studio'))
  assert.ok(!texts.some((text) => text === 'STUDIO'))
  assert.ok(texts.includes('Threads'))
  assert.ok(texts.includes('Other apps'))
  const titles = flat.filter((node) => node.type === 'Button').map((node) => node.props.title)
  assert.ok(titles.includes('Stop 1 idle · 300 MB'))
  assert.ok(flat.some((node) => node.props?.accessibilityLabel?.startsWith('Memory 8.0 GB of 16 GB')))
  assert.ok(flat.some((node) => node.props?.accessibilityLabel?.startsWith('Processor 38%')))
  // No full-width buttons: each thread is one tappable row and one small Stop; Stop idle agents is a small link.
  assert.ok(flat.filter((node) => node.type === 'Button').every((node) => node.props.size === 'sm'))
  const stops = flat.filter((node) => node.type === 'IconButton').map((node) => node.props.label)
  assert.deepEqual(stops, ['Stop everything Fix login left running', 'Stop everything Tidy styles left running'])
  const rows = flat.filter((node) => node.type === 'Pressable' && node.props.accessibilityState?.expanded === false)
  assert.deepEqual(
    rows.map((node) => node.props.accessibilityLabel),
    ['Fix login, Working, 600 MB, 5% CPU', 'Tidy styles, Idle, 359 MB, 0% CPU'],
  )
  assert.ok(!texts.includes('Open thread'))
})

test('Stop confirms before stopping a working or idle thread, and Stop idle agents confirms too', async () => {
  const calls = []
  const alerts = []
  const { flat } = draw({ computers: [host], chats, snapshots: { h1: snapshot }, calls, alerts })
  const [working, idle] = flat.filter((node) => node.type === 'IconButton')
  working.props.onPress()
  assert.equal(alerts.length, 1)
  assert.equal(alerts[0][0], 'Stop Fix login?')
  assert.equal(calls.length, 0)
  alerts[0][2].find((button) => button.style === 'destructive').onPress()
  idle.props.onPress()
  assert.equal(alerts.length, 2)
  assert.equal(alerts[1][0], 'Stop Tidy styles?')
  alerts[1][2].find((button) => button.style === 'destructive').onPress()
  const stopIdle = flat.find(
    (node) =>
      node.type === 'Button' &&
      node.props?.accessibilityHint?.includes('Each starts again with its thread’s next message'),
  )
  stopIdle.props.onPress()
  assert.equal(alerts.length, 3)
  assert.equal(alerts[2][0], 'Stop 1 idle agents?')
  alerts[2][2].find((button) => button.style === 'destructive').onPress()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(calls, [
    ['h1', 'agent.stop', 's-working'],
    ['h1', 'agent.stop', 's-idle'],
    ['h1', 'agent.list', 't-idle'],
    ['h1', 'term.background.stop', 't-idle', 'c1'],
    ['h1', 'agent.stop', 'session-of-t-idle'],
  ])
})

test('an opened thread lists what it runs, confirms before stopping a server or daemon, and opens its thread after closing the sheet', async () => {
  const calls = []
  const alerts = []
  const server = (pid, port, daemon) => ({
    taskId: 't-idle',
    pid,
    port,
    host: '127.0.0.1',
    process: 'node',
    web: true,
    owner: { kind: 'command', id: 'c1', name: 'vite' },
    orphaned: false,
    daemon,
  })
  const { flat, texts } = draw({
    computers: [host],
    chats,
    snapshots: { h1: snapshot },
    servers: { h1: [server(10, 5173), server(11, 4000, 'Gradle daemon'), server(11, 4001, 'Gradle daemon')] },
    open: true,
    calls,
    alerts,
  })
  assert.ok(texts.includes('localhost:5173'))
  assert.ok(texts.includes('Gradle daemon'))
  assert.ok(texts.includes('Build daemons'))
  const stopButtons = flat.filter((node) => node.type === 'IconButton')
  const labels = stopButtons.map((node) => node.props.label)
  assert.ok(labels.includes('Stop vite'))
  assert.ok(labels.includes('Stop localhost:5173'))
  assert.ok(labels.includes('Stop build daemons'))
  stopButtons.find((node) => node.props.label === 'Stop localhost:5173').props.onPress()
  assert.equal(alerts.length, 1)
  assert.equal(alerts[0][0], 'Stop localhost:5173?')
  assert.equal(calls.length, 0)
  alerts[0][2].find((button) => button.style === 'destructive').onPress()
  stopButtons.find((node) => node.props.label === 'Stop build daemons').props.onPress()
  assert.equal(alerts.length, 2)
  assert.equal(alerts[1][0], 'Stop build daemons?')
  alerts[1][2].find((button) => button.style === 'destructive').onPress()
  const open = flat.filter(
    (node) =>
      node.props?.accessibilityLabel === 'Open thread' ||
      (node.type === 'Button' && node.props.title === 'Open thread'),
  )
  assert.equal(open.length, 2)
  open[1].props.onPress()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(calls, [
    ['h1', 'servers.stop', 't-idle', 10, 5173],
    ['h1', 'servers.stop', 't-idle', 11, 4001],
    ['close'],
    ['open', 'chat-idle'],
  ])
})

test('what waits shows why, in line, and Start now runs threads.startNow; nothing shows while nothing waits', async () => {
  const calls = []
  const running = { agents: 2, devices: 1, heavyCommands: 1, servers: 0, subagents: 0 }
  const waiting = (entry) => ({ ...snapshot, waits: { running, waiting: entry ? [entry] : [] } })
  const since = Date.now() - 5 * 60_000
  const { flat, texts } = draw({
    computers: [host],
    chats,
    snapshots: {
      h1: waiting({ taskId: 't-wait', title: 'Write docs', position: 1, why: 'disk', disk: 'Drive', since }),
    },
    calls,
    open: true,
  })
  assert.ok(texts.includes('1 thread waits · disk almost full'))
  assert.ok(texts.includes('Write docs'))
  assert.ok(texts.includes('Waiting for space on Drive · 5m'))
  const startNow = flat.find(
    (node) => node.type === 'Button' && node.props?.accessibilityLabel === 'Start now, Write docs',
  )
  assert.ok(startNow)
  startNow.props.onPress()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(calls, [['h1', 'threads.startNow', 't-wait']])
  const calm = draw({ computers: [host], chats, snapshots: { h1: waiting() } })
  assert.ok(!calm.texts.some((text) => /waits|Waiting|limit|at once/.test(text)))
  // A host that still counts agents is read too.
  const older = { ...snapshot, room: { waiting: [{ taskId: 't-old', title: 'Old', position: 1, why: 'agents' }] } }
  assert.ok(draw({ computers: [host], chats, snapshots: { h1: older }, open: true }).texts.includes('Waiting for room'))
})

const other = { id: 'h2', name: 'Build box', status: 'online' }

test('with a second linked host every read and action goes to the host shown', async () => {
  const calls = []
  const alerts = []
  const { flat, texts } = draw({
    computers: [host, other],
    shown: 'h2',
    snapshots: { h1: snapshot, h2: snapshot },
    calls,
    alerts,
    poll: true,
  })
  // The header names the host, so the page does not repeat it.
  assert.ok(!texts.includes('Studio') && !texts.includes('Build box'))
  assert.equal(flat.find((node) => node.type === 'HostStorage').props.hostId, 'h2')
  flat.find((node) => node.type === 'IconButton').props.onPress()
  alerts[0][2].find((button) => button.style === 'destructive').onPress()
  await new Promise((resolve) => setImmediate(resolve))
  assert.ok(calls.some((call) => call[1] === 'resources.snapshot'))
  assert.ok(calls.some((call) => call[1] === 'agent.stop'))
  assert.deepEqual([...new Set(calls.map((call) => call[0]))], ['h2'])
})

test('an offline host shown says so and is not read, whatever the other hosts answer', () => {
  const calls = []
  const { texts } = draw({
    computers: [host, { ...other, status: 'offline' }],
    shown: 'h2',
    snapshots: { h1: snapshot, h2: snapshot },
    calls,
    poll: true,
  })
  assert.deepEqual(texts, ['Host is offline'])
  assert.deepEqual(calls, [])
})

/** The header's host choice, with React's state kept between calls so a choice can be followed. */
function hostChoice(store, asked, onChosen) {
  const module = { exports: {} }
  const source = readFileSync(new URL('../src/components/SettingsChrome.tsx', import.meta.url), 'utf8')
  const state = []
  let slot = 0
  runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } })
      .outputText,
    {
      exports: module.exports,
      require: (id) => {
        if (id === 'react/jsx-runtime') return require(id)
        if (id === 'react')
          return {
            useState: (initial) => {
              const at = slot++
              if (at >= state.length) state.push(typeof initial === 'function' ? initial() : initial)
              return [state[at], (value) => (state[at] = value)]
            },
          }
        if (id === '../runtime/store') return { useStoreFields: (select) => select(store) }
        if (id === '../i18n') return { useT: () => ({ offline: 'Offline' }), useSay: () => fill }
        return new Proxy({}, { get: (_, key) => key })
      },
    },
  )
  return () => {
    slot = 0
    return module.exports.useHostChoice(asked, onChosen)
  }
}

test('the header switcher starts on the browsing host, chooses without moving it, and labels an offline host', () => {
  const store = { computers: [host, other], selected: 'h2' }
  const choose = hostChoice(store)
  assert.equal(choose().host, 'h2')
  assert.equal(choose().subtitle.props.label, 'Build box')
  choose().sheet.props.onChoose('h1')
  assert.equal(choose().host, 'h1')
  assert.equal(choose().sheet.props.value, 'h1')
  assert.equal(store.selected, 'h2')
  // It stays on the chosen host when that one drops offline, rather than moving its actions to another.
  store.computers = [{ ...host, status: 'offline' }, other]
  assert.equal(choose().host, 'h1')
  assert.equal(choose().subtitle.props.label, 'Studio · Offline')
})

test('a link’s host wins, an offline browsing host is passed over, and one linked host has no switcher', () => {
  const offline = { ...other, status: 'offline' }
  assert.equal(hostChoice({ computers: [host, offline], selected: 'h2' })().host, 'h1')
  assert.equal(hostChoice({ computers: [host, offline], selected: 'h1' }, 'h2')().host, 'h2')
  const alone = hostChoice({ computers: [host, { ...other, status: 'revoked' }], selected: 'h1' })()
  assert.equal(alone.subtitle, undefined)
  assert.equal(alone.sheet, null)
})

test('Customize keeps the host chosen in it, shows it while offline, and leaves the browsing host alone', () => {
  const kept = []
  const store = { computers: [host, other], selected: 'h1' }
  const choose = hostChoice(store, undefined, (id) => kept.push(id))
  choose().choose('h2')
  assert.deepEqual([choose().host, store.selected, kept], ['h2', 'h1', ['h2']])
  store.computers = [host, { ...other, status: 'offline' }]
  assert.equal(hostChoice(store, kept[0])().host, 'h2')
})

test('a thread without a title is named by what it runs, and an empty host says so', () => {
  const empty = draw({ computers: [host], snapshots: { h1: { ...snapshot, threads: [] } } })
  assert.ok(empty.texts.includes('No thread is running anything'))
  assert.ok(empty.texts.includes('Threads'))
  const leftover = draw({ computers: [host], snapshots: { h1: { ...snapshot, threads: [snapshot.threads[1]] } } })
  assert.ok(leftover.texts.includes('vite'))
})

test('with no connected host the sheet says the host is offline, and a viewer-only host explains full access is needed', () => {
  assert.ok(draw({ computers: [{ ...host, status: 'offline' }] }).texts.includes('Host is offline'))
  assert.ok(
    draw({ computers: [{ ...host, access: 'viewer' }] }).texts.includes(
      'This device is view-only. Host resources require full access.',
    ),
  )
  assert.ok(draw({ computers: [host] }).texts.includes('Reading resources…'))
})
