import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { missingThread, openThreadLoad, ramuChatLoad } from '../src/runtime/conversationOpen.ts'

const require = createRequire(import.meta.url)

const open = (over = {}) =>
  openThreadLoad({ held: false, sessionId: 's1', openReady: null, status: 'online', error: null, ...over })

test('a thread opened with nothing held shows its loading shape until its opening read settles', () => {
  assert.equal(open(), 'loading')
  // A cold start: the host is still being connected to.
  assert.equal(open({ status: 'connecting' }), 'loading')
  // The opening read of another thread settled, not this one's (switching quickly).
  assert.equal(open({ openReady: 's0' }), 'loading')
})

test('held rows show at once and are caught up behind', () => {
  assert.equal(open({ held: true }), 'ready')
  assert.equal(open({ held: true, status: 'offline' }), 'ready')
})

test('a read that settled with nothing says the thread is empty, not a blank page', () => {
  assert.equal(open({ openReady: 's1' }), 'empty')
})

test('a failed opening read says so, with Retry, instead of lifting the cover onto an empty list', () => {
  assert.equal(open({ openReady: 's1', error: 'Permission denied' }), 'error')
})

test('a host that went away mid-load says it is not reachable', () => {
  assert.equal(open({ status: 'offline' }), 'offline')
  assert.equal(open({ status: 'offline', openReady: 's1', error: 'Connection lost' }), 'offline')
  // While it reconnects the thread is loading again: the read runs once it is back.
  assert.equal(open({ status: 'connecting', openReady: 's1', error: 'Connection lost' }), 'loading')
})

test("Ramu's chat and topics wait, fail and go offline the same way", () => {
  assert.equal(ramuChatLoad('online', null), 'loading')
  assert.equal(ramuChatLoad('connecting', null), 'loading')
  assert.equal(ramuChatLoad('offline', null), 'offline')
  assert.equal(ramuChatLoad('online', 'No chat'), 'error')
})

test('a thread the phone does not hold is loading until its host has listed its threads', () => {
  assert.equal(missingThread('connecting', undefined), 'loading')
  assert.equal(missingThread('online', undefined), 'loading')
  assert.equal(missingThread('offline', undefined), 'offline')
  assert.equal(missingThread('online', 'read'), 'missing')
  assert.equal(missingThread(undefined, undefined), 'missing')
})

/** The state view, drawn with stand-ins for the native modules: its tree is plain to read. */
function conversationState() {
  const code = ts.transpileModule(
    readFileSync(new URL('../src/components/ConversationState.tsx', import.meta.url), 'utf8'),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText
  const named = new Proxy({}, { get: (_, key) => String(key) })
  const mocks = {
    'react-native': { View: 'View' },
    'react-native-reanimated': { __esModule: true, default: { View: 'Animated.View' }, ...named },
    '../icons': named,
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
  }
  const module = { exports: {} }
  runInNewContext(code, {
    exports: module.exports,
    module,
    require: (id) => mocks[id] ?? require(id),
  })
  return module.exports.ConversationState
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
  const ConversationState = conversationState()
  assert.equal(ConversationState({ state: 'ready', hostName: 'Studio' }), null)
  assert.equal(ConversationState({ state: 'loading', hostName: 'Studio' }).type.name, 'ConversationSkeleton')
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
