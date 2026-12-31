import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const compile = (path) =>
  ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText

/** What ties the list to its closing keyboard. */
const FREEZE = { value: false }

/** React as far as these screens use it: state and refs kept between draws, effects run after each one. */
function fakeReact() {
  const slots = []
  let index = 0
  let effects = []
  const slot = (make) => ((slots[index] ??= { value: make() }), slots[index++])
  return {
    react: {
      useState: (initial) => {
        const held = slot(() => (typeof initial === 'function' ? initial() : initial))
        return [held.value, (next) => (held.value = typeof next === 'function' ? next(held.value) : next)]
      },
      useRef: (current) => slot(() => ({ current })).value,
      useMemo: (make) => make(),
      useCallback: (callback) => callback,
      useEffect: (effect) => effects.push(effect),
      useLayoutEffect: (effect) => effects.push(effect),
    },
    draw(component) {
      index = 0
      effects = []
      const tree = component()
      for (const effect of effects) effect()
      return tree
    },
  }
}

/** The first element of `type` in the drawn tree. */
function find(node, type) {
  if (Array.isArray(node)) return node.reduce((found, child) => found ?? find(child, type), undefined)
  if (!node?.props) return undefined
  if (node.type === type) return node
  return Object.values(node.props).reduce((found, value) => found ?? find(value, type), undefined)
}

/** Draws a screen with a message box over a list, with everything it imports but `useSendScroll` stood in for. */
function open(path, mocks) {
  const { react, draw } = fakeReact()
  const scrolls = []
  let keysAway
  const stub = new Proxy(function stub() {}, {
    get: (_, key) => (key === '__esModule' ? false : key === Symbol.toPrimitive ? () => 0 : stub),
    apply: () => stub,
  })
  const run = (file, modules) => {
    const module = { exports: {} }
    runInNewContext(compile(file), {
      exports: module.exports,
      module,
      Date,
      setTimeout: () => 0,
      clearTimeout: () => {},
      requestAnimationFrame: (callback) => (callback(), 0),
      cancelAnimationFrame: () => {},
      require: (id) => modules[id] ?? stub,
    })
    return module.exports
  }
  const sendScroll = run('../src/components/sendScroll.ts', {
    react,
    'react-native': { Platform: { OS: 'ios' } },
    'react-native-reanimated': { runOnUI: (work) => work, runOnJS: (work) => work },
    '@legendapp/list/keyboard': {
      useKeyboardScrollToEnd: () => ({
        freeze: FREEZE,
        scrollMessageToEnd: ({ closeKeyboard }) => {
          scrolls.push(`end ${closeKeyboard}`)
          return new Promise((resolve) => (keysAway = resolve))
        },
      }),
    },
  })
  const screen = run(path, {
    react,
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-native': { Alert: { alert() {} }, Platform: { OS: 'ios' }, View: 'View' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    'react-native-reanimated': { useSharedValue: (value) => ({ value, set() {} }) },
    '../../../theme': { font: {}, radius: {}, space: { s: 8, m: 12, l: 16 }, useTheme: () => ({ c: {} }) },
    '../../../components/Keyboard': { useKeyboardHeight: () => ({ height: 336 }) },
    '../../../components/Screen': { PageKeyboardLegendList: 'List', Screen: 'Screen', Header: 'Header' },
    '../../../components/Composer': { Composer: 'Composer' },
    '../../../components/sendScroll': sendScroll,
    ...mocks,
  }).default
  return {
    scrolls,
    closed: async () => (keysAway(), await new Promise((resolve) => setImmediate(resolve))),
    draw() {
      const tree = draw(screen)
      const list = find(tree, 'List').props
      if (list.ref) {
        list.ref.current = {
          scrollToEnd: () => void scrolls.push('end'),
          cancelScroll: () => void scrolls.push('stop'),
        }
      }
      return { list, composer: find(tree, 'Composer').props }
    },
  }
}

const task = { agentId: 'a1', name: 'Explore', canMessage: true }
const chat = {
  id: 't1',
  computerId: 'studio',
  sessionId: 's1',
  title: 'Thread',
  provider: 'claude',
  items: [{ kind: 'agents', agents: [task] }],
}
const store = {
  language: 'en',
  drafts: {},
  computers: [{ id: 'studio' }],
  setDraft() {},
  eventsOf: () => [],
  isOnline: () => true,
  invoke: () => new Promise(() => {}),
}
const runtime = {
  '../../../runtime/store': { useChat: () => chat, useStore: () => store, useLatestStore: () => () => store },
  '../../../runtime/viewerAccess': { canWriteHost: () => true, VIEW_ONLY_WRITE_NOTICE: {} },
  '@ramu/shared/i18n': { translate: (_, text) => text },
}

const aside = () =>
  open('../src/app/chat/[id]/aside.tsx', {
    ...runtime,
    'expo-router': { useLocalSearchParams: () => ({ id: 't1' }), useRouter: () => ({}) },
    '../../../runtime/useThreadAsides': { useThreadAsides: () => ({ asides: [], load: async () => [] }) },
    '../../../runtime/asideQuestion': { takeAside: () => undefined },
    '../../../runtime/sideChat': {
      questionCount: () => 0,
      quotedQuestion: (question) => question,
      sideChat: () => ({ messages: [] }),
      withPendingQuestion: (_, pending) => ({
        messages: pending ? [{ id: 'asking', role: 'user', text: pending.text }] : [],
        waiting: !!pending,
      }),
    },
  })

const agent = () =>
  open('../src/app/chat/[id]/agent.tsx', {
    ...runtime,
    'expo-router': { useLocalSearchParams: () => ({ id: 't1', agent: 'a1' }), useRouter: () => ({}) },
    '../../../runtime/transcript': { transcript: (rows) => rows },
    '../../../runtime/turns': { foldTurns: (rows) => rows },
    '@ramu/shared/chat/agentTasks': {
      helperConversation: () => [],
      helperThread: (rows) => rows,
      pendingTaskMessage: (...args) => ({ id: 'sent', text: args[3] }),
      stillPending: (_, pending) => pending,
      withPendingMessages: (_, pending) => pending.map((entry) => ({ ...entry, kind: 'user' })),
    },
    '@ramu/shared/chat/helperPresentation': {
      helperActions: () => ({ canMessage: true }),
      helperActive: () => true,
      helperMessageNotice: () => ({ reason: 'offline' }),
      helperModelLabel: () => '',
      helperStatusLabel: () => '',
    },
  })

for (const [name, screen] of [
  ['a side question', aside],
  ["a sub-agent's message box", agent],
])
  test(`sending from ${name} brings what was sent to the end`, async () => {
    const view = screen()
    const before = view.draw()
    assert.deepEqual(view.scrolls, [])
    void before.composer.onSend('And the tests?', 'send', [])
    // A scroll still waiting is dropped, then the keys take the list down with them; it follows nothing of its own.
    assert.deepEqual(view.scrolls, ['stop', 'end with-keys'])
    const closing = view.draw()
    assert.equal(closing.list.freeze, FREEZE)
    assert.equal(closing.list.maintainScrollAtEnd, false)
    assert.deepEqual(view.scrolls, ['stop', 'end with-keys'])
    // With the keys gone it follows again, from its end.
    await view.closed()
    const after = view.draw()
    assert.equal(after.list.maintainScrollAtEnd.on.footerLayout, true)
    assert.deepEqual(view.scrolls, ['stop', 'end with-keys', 'end'])
    // The same nudge of the end as the thread's transcript still counts as there.
    assert.equal(after.list.maintainScrollAtEndThreshold, 0.02)
  })
