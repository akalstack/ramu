import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import {
  drawableItems,
  missingThread,
  OPEN_LIMIT_MS,
  shouldLookUpThread,
  threadView,
} from '../src/runtime/conversationOpen.ts'
import { appModule } from './tsModule.mjs'

const { hostThreadId, STARTED_THREADS_KEY, withStarted } = appModule('runtime/startedHere')

const require = createRequire(import.meta.url)

const view = (over = {}) =>
  threadView({
    rows: false,
    rowsVisible: false,
    start: false,
    starting: false,
    sessionId: 's1',
    openReady: null,
    transcriptRead: false,
    status: 'online',
    error: null,
    late: false,
    ...over,
  })
const read = { openReady: 's1', transcriptRead: true }

test('messages the phone holds show without waiting for the host', () => {
  assert.deepEqual(view({ rows: true, rowsVisible: true }), { state: 'rows', over: false })
  for (const status of ['offline', 'connecting', 'revoked'])
    assert.equal(view({ rows: true, rowsVisible: true, status }).state, 'rows')
})

test('while the list has not drawn its rows, the loading mark stands over them, then an error with Retry', () => {
  assert.deepEqual(view({ rows: true, ...read }), { state: 'loading', over: true })
  assert.deepEqual(view({ rows: true, ...read, late: true }), { state: 'error', over: true })
})

test('a thread opened with nothing held loads until its opening read ends', () => {
  assert.deepEqual(view(), { state: 'loading', over: true })
  // A cold start: the host is still being connected to.
  assert.equal(view({ status: 'connecting' }).state, 'loading')
  // The opening read of another thread ended, not this one's (switching quickly).
  assert.equal(view({ openReady: 's0', transcriptRead: true }).state, 'loading')
})

test('a read that ended with nothing says the thread is empty', () => {
  assert.equal(view(read).state, 'empty')
  assert.equal(view({ sessionId: null }).state, 'empty')
})

test('a read cut short by the background or a reconnect does not pass for an empty thread', () => {
  assert.equal(view({ openReady: 's1' }).state, 'loading')
  assert.equal(view({ openReady: 's1', late: true }).state, 'error')
})

test('a read that hangs ends in the error, whether its host answers or is still being connected to', () => {
  assert.deepEqual(view({ late: true }), { state: 'error', over: false })
  assert.deepEqual(view({ late: true, status: 'connecting' }), { state: 'error', over: false })
})

test('a failed opening read says so', () => {
  assert.equal(view({ ...read, error: 'Permission denied' }).state, 'error')
})

test('a host that went away mid-load says it is not reachable', () => {
  assert.equal(view({ status: 'offline' }).state, 'offline')
  assert.equal(view({ status: 'offline', openReady: 's1', error: 'Connection lost' }).state, 'offline')
  // While it reconnects the thread is loading again: the read runs once it is back.
  assert.equal(view({ status: 'connecting', openReady: 's1', error: 'Connection lost' }).state, 'loading')
})

test('a thread whose agent is about to run is loading, not empty, but not for ever', () => {
  assert.equal(view({ sessionId: null, starting: true }).state, 'loading')
  assert.equal(view({ sessionId: null, starting: true, late: true }).state, 'empty')
  assert.deepEqual(view({ start: true }), { state: 'start', over: false })
})

/** Every combination of what the screen can know. */
function* everything() {
  const flags = ['rows', 'rowsVisible', 'start', 'starting', 'transcriptRead', 'late']
  for (let bits = 0; bits < 2 ** flags.length; bits++)
    for (const status of [
      undefined,
      'online',
      'connecting',
      'offline',
      'revoked',
      'paused',
      'hostOutdated',
      'appOutdated',
    ])
      for (const sessionId of [null, 's1'])
        for (const openReady of [null, 's0', 's1'])
          for (const error of [null, 'Failed'])
            yield {
              ...Object.fromEntries(flags.map((flag, at) => [flag, !!(bits & (1 << at))])),
              status,
              sessionId,
              openReady,
              error,
            }
}

test('no combination draws nothing, claims rows the list hides, or loads past the limit', () => {
  const { ConversationState } = component('ConversationState')
  let seen = 0
  for (const known of everything()) {
    const { state, over } = threadView(known)
    seen++
    const at = JSON.stringify(known)
    if (state === 'rows') assert.ok(known.rows && known.rowsVisible, at)
    else if (state === 'start') assert.ok(known.start && !known.rows, at)
    else {
      assert.ok(ConversationState({ state, hostName: 'Studio', onRetry() {}, onLate() {} }), at)
      // Rows that exist but are not visible are covered, whatever the state.
      if (known.rows) assert.ok(over, at)
    }
    if (known.late) assert.notEqual(state, 'loading', at)
  }
  assert.equal(seen, 64 * 8 * 2 * 3 * 2)
})

test('a thread the phone does not hold is loading until its host has listed its threads', () => {
  assert.equal(missingThread('connecting', undefined), 'loading')
  assert.equal(missingThread('online', undefined), 'loading')
  assert.equal(missingThread('offline', undefined), 'offline')
  // Read and not listed: it is read on its own before anything says it is gone.
  assert.equal(missingThread('online', 'read'), 'loading')
  assert.equal(missingThread('online', 'read', 'deleted'), 'deleted')
  assert.equal(missingThread('online', 'read', 'project-deleted'), 'project-deleted')
  // A host that merely does not know it has not said that it was deleted.
  assert.equal(missingThread('online', 'read', 'missing'), 'unknown')
  assert.equal(missingThread(undefined, undefined), 'missing')
})

test('looking up a thread the phone does not hold ends in an error when it fails or hangs', () => {
  assert.equal(missingThread('online', 'read', 'failed'), 'error')
  assert.equal(missingThread('online', 'read', 'reading', true), 'error')
  assert.equal(missingThread('online', undefined, null, true), 'error')
  assert.equal(missingThread('connecting', undefined, null, true), 'error')
  // A host known to be away, or a thread known to be gone, still says that.
  assert.equal(missingThread('offline', 'read', 'reading', true), 'offline')
  assert.equal(missingThread('online', 'read', 'deleted', true), 'deleted')
})

test('the look-up hears its own answer, though asking redraws the screen', async () => {
  for (const [answer, expected] of [
    [() => Promise.resolve('deleted'), 'deleted'],
    [() => Promise.resolve('missing'), 'missing'],
    [() => Promise.reject(Error('no')), 'failed'],
  ]) {
    const slots = []
    let cursor = 0
    let effects = []
    const same = (a, b) => a?.length === b?.length && a.every((value, at) => Object.is(value, b[at]))
    const react = {
      useState(initial) {
        const at = cursor++
        if (!(at in slots)) slots[at] = initial
        return [slots[at], (next) => (slots[at] = next)]
      },
      useRef: (initial) => (slots[cursor++] ??= { current: initial }),
      useCallback: (fn) => (cursor++, fn),
      useEffect(fn, deps) {
        const at = cursor++
        if (slots[at] && same(slots[at].deps, deps)) return
        effects.push(() => {
          slots[at]?.cleanup?.()
          slots[at] = { deps, cleanup: fn() }
        })
      },
    }
    let asked = 0
    const latest = () => ({ drafts: {}, openThread: () => (asked++, answer()) })
    const { useThreadLookup } = component('../runtime/useThreadLookup', {
      react,
      './store': { useLatestStore: () => latest },
      './conversationOpen': { shouldLookUpThread },
      './startedHere': { hostThreadId },
    })
    const draw = () => {
      cursor = 0
      effects = []
      const result = useThreadLookup('h:t', false, 'online', 'read')
      for (const run of effects) run()
      return result
    }
    draw()
    assert.equal(draw().lookup, 'reading')
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(draw().lookup, expected)
    // Retry asks again.
    draw().again()
    draw()
    assert.equal(asked, 2)
  }
})

test('loading says it is late once, after the limit, and time in the background does not count', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let change
  let late = 0
  const { useOpenLimit } = component('../runtime/useOpenLimit', {
    react: { useRef: (current) => ({ current }), useEffect: (run) => run() },
    'react-native': { AppState: { addEventListener: (_, listener) => ((change = listener), { remove() {} }) } },
    './conversationOpen': { OPEN_LIMIT_MS },
  })
  useOpenLimit(() => late++)
  t.mock.timers.tick(OPEN_LIMIT_MS - 1)
  change('background')
  t.mock.timers.tick(OPEN_LIMIT_MS)
  assert.equal(late, 0)
  change('active')
  t.mock.timers.tick(OPEN_LIMIT_MS - 1)
  assert.equal(late, 0)
  t.mock.timers.tick(1)
  assert.equal(late, 1)
})

/** A component, drawn with stand-ins for the native modules: its tree is plain to read. */
function component(name, more = {}) {
  const code = ts.transpileModule(
    readFileSync(
      new URL(`../src/components/${name}${name.startsWith('..') ? '.ts' : '.tsx'}`, import.meta.url),
      'utf8',
    ),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText
  const named = new Proxy({}, { get: (_, key) => String(key) })
  const mocks = {
    'react-native': { View: 'View' },
    '../icons': named,
    react: { useLayoutEffect: (run) => void run() },
    'react-native-reanimated': {
      __esModule: true,
      default: { View: 'Reanimated.View' },
      cancelAnimation() {},
      useAnimatedStyle: (style) => style(),
      useSharedValue: (value) => ({ value }),
      withDelay: (ms, to) => ({ delayed: ms, to }),
      withTiming: (to) => to,
    },
    '@ramu/shared/loadState': { LOADING_DELAY_MS: 300 },
    '../runtime/motionPhysics': { EXIT_MS: 1 },
    '../runtime/useOpenLimit': { useOpenLimit() {} },
    './AnimatedMark': { LoadingMark: 'LoadingMark' },
    '../i18n': {
      useSay:
        () =>
        (text, values = {}) =>
          text.replace(/\{(\w+)\}/g, (_, key) => String(values[key])),
    },
    '../theme': {
      useTheme: () => ({ c: named }),
      font: { control: 13 },
      radius: { s: 8, l: 20 },
      space: { s: 8, m: 12, l: 16, xl: 24 },
    },
    './ui': { Button: 'Button', T: 'T' },
    ...more,
  }
  const module = { exports: {} }
  runInNewContext(code, {
    exports: module.exports,
    module,
    // Read when called, so a test's mocked timers are the ones used.
    setTimeout: (...args) => setTimeout(...args),
    clearTimeout: (timer) => clearTimeout(timer),
    require: (id) => mocks[id] ?? require(id),
  })
  return module.exports
}
const textOf = (node) =>
  node == null || typeof node === 'boolean'
    ? ''
    : typeof node === 'string' || typeof node === 'number'
      ? String(node)
      : Array.isArray(node)
        ? node.map(textOf).join(' ')
        : [node.props?.title ?? '', textOf(node.props?.children)].join(' ')
const find = (node, type) =>
  !node || typeof node !== 'object'
    ? []
    : Array.isArray(node)
      ? node.flatMap((child) => find(child, type))
      : [...(node.type === type ? [node] : []), ...find(node.props?.children, type)]

test('the state view says the same as the desktop for each state, with Retry only after a failure', () => {
  const { ConversationLoading, ConversationState } = component('ConversationState')
  assert.equal(ConversationState({ state: 'ready', hostName: 'Studio' }), null)
  assert.equal(ConversationState({ state: 'loading', hostName: 'Studio' }).type.name, 'ConversationLoading')
  const loading = ConversationLoading({ onLate() {} })
  const marks = find(loading, 'LoadingMark')
  assert.equal(marks.length, 1)
  assert.equal(marks[0].props.label, 'Loading conversation')
  const retry = () => {}
  const failed = ConversationState({ state: 'error', error: 'Permission denied', hostName: 'Studio', onRetry: retry })
  assert.match(textOf(failed), /This conversation could not load/)
  assert.match(textOf(failed), /Permission denied/)
  assert.equal(find(failed, 'Button')[0].props.onPress, retry)
  const away = ConversationState({ state: 'offline', hostName: 'Studio', onRetry: retry })
  assert.match(textOf(away), /Studio is not reachable/)
  assert.match(textOf(away), /This conversation opens by itself once the host is back\./)
  assert.equal(find(away, 'Button').length, 0)
  assert.match(textOf(ConversationState({ state: 'empty', hostName: 'Studio' })), /No messages yet/)
})

test('a thread an agent is starting shows that thread’s message and how the start goes, not an empty thread', () => {
  const { StartingBrief } = component('StartingThread', {
    react: { useState: (value) => [value, () => {}], useEffect() {}, useCallback: (call) => call },
    '../runtime/store': {},
    './Transcript': { IncomingRow: 'IncomingRow', UserBubble: 'UserBubble' },
    '@ramu/shared/chat/messageSender': { messageSender: (from) => ({ kind: from ? 'thread' : 'person' }) },
  })
  const from = { kind: 'thread-message', title: 'Orders', detail: 'Show the ETA' }
  const draw = (start) =>
    StartingBrief({ start: { prompt: 'Show the ETA', at: 1, ...start }, chat: { computerId: 'h' }, onRetry() {} })
  const agents = draw({ from, state: 'setting-up' })
  assert.equal(find(agents, 'IncomingRow')[0].props.from, from)
  assert.equal(find(agents, 'UserBubble').length, 0)
  assert.match(textOf(agents), /Creating worktrees…/)
  // The person's own, and any start an older host reports.
  const own = draw({ state: 'starting' })
  assert.equal(find(own, 'UserBubble')[0].props.text, 'Show the ETA')
  assert.match(textOf(own), /Starting the agent…/)
})

test('rows that are only a piece of a turn are not drawn until the thread was read whole', () => {
  const work = [{ kind: 'tool' }, { kind: 'text' }]
  assert.deepEqual(drawableItems(work, false), [])
  assert.equal(drawableItems(work, true), work)
  const turn = [{ kind: 'user' }, ...work]
  assert.equal(drawableItems(turn, false), turn)
})

test('an id this phone made up stands for the thread it became, and for nothing before that', () => {
  const drafts = { [STARTED_THREADS_KEY]: withStarted(undefined, 'h:pending-1', 't1') }
  assert.equal(hostThreadId(drafts, 'h:pending-1'), 't1')
  assert.equal(hostThreadId(drafts, 'h:pending-2'), undefined)
  assert.equal(hostThreadId(drafts, 'h:t9'), 't9')
  assert.equal(hostThreadId({ [STARTED_THREADS_KEY]: '{broken' }, 'h:pending-1'), undefined)
  let saved = drafts[STARTED_THREADS_KEY]
  for (let at = 0; at < 200; at++) saved = withStarted(saved, `h:pending-n${at}`, `n${at}`)
  assert.equal(JSON.parse(saved).length, 100)
  assert.equal(hostThreadId({ [STARTED_THREADS_KEY]: saved }, 'h:pending-n199'), 'n199')
})

test('a thread that cannot be opened says why, by its own name, and leads back to the lists', () => {
  const went = []
  const { GoneThread, isGone, useGoneTitle } = component('GoneThread', {
    'expo-router': { useRouter: () => ({ dismissTo: (to) => went.push(to) }) },
    '../i18n': { useSay: () => (text) => text },
    '../theme': { space: {} },
    './ui': { T: 'T', Button: 'Button' },
  })
  const title = useGoneTitle()
  assert.equal(title('deleted'), 'This thread was deleted')
  assert.equal(title('project-deleted'), 'This project was deleted')
  assert.equal(title('unknown'), 'Thread not found')
  for (const waiting of ['loading', 'offline', 'error']) {
    assert.equal(isGone(waiting), false)
    assert.equal(title(waiting), '')
  }
  const [body, back] = GoneThread({ missing: 'project-deleted' }).props.children
  assert.equal(body.props.children, 'This project is no longer on its host.')
  back.props.onPress()
  assert.deepEqual(went, ['/work'])
})
