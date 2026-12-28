import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as handover from '../src/runtime/asideQuestion.ts'

const require = createRequire(import.meta.url)
const compile = (path) =>
  ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText

/** Opens the side chat of thread `t1` with these route parameters and answers what it asked the host to run. */
async function open(params) {
  const invoked = []
  const effects = []
  const chat = { id: 't1', computerId: 'studio', sessionId: 's1', title: 'Thread', provider: 'claude' }
  const stub = new Proxy(function stub() {}, {
    get: (_, key) => (key === '__esModule' ? false : stub),
    apply: () => stub,
  })
  const mocks = {
    react: {
      useEffect: (effect) => effects.push(effect),
      useRef: (current) => ({ current }),
      useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    },
    '../../../runtime/messageUploads': { arrivedIds: async (ids) => ids },
    'react/jsx-runtime': require('react/jsx-runtime'),
    '../../../components/Keyboard': { useKeyboardHeight: () => ({ height: 0 }) },
    'expo-router': { useLocalSearchParams: () => params, useRouter: () => ({}) },
    'react-native': { Alert: { alert() {} }, Platform: { OS: 'ios' }, View: 'View' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    'react-native-reanimated': { useSharedValue: (value) => ({ value }) },
    '../../../theme': { font: {}, space: { s: 8, m: 12 }, useTheme: () => ({ c: {} }) },
    '../../../runtime/useThreadAsides': { useThreadAsides: () => ({ asides: [], load: async () => [] }) },
    '../../../runtime/store': {
      useChat: () => chat,
      useLatestStore: () => () => ({ drafts: {} }),
      useStore: () => ({
        language: 'en',
        drafts: {},
        computers: [{ id: 'studio' }],
        setDraft() {},
        invoke: async (_computer, method, ...args) => void invoked.push([method, ...args]),
      }),
    },
    '../../../runtime/viewerAccess': { canWriteHost: () => true, VIEW_ONLY_WRITE_NOTICE: '' },
    '../../../runtime/asideQuestion': handover,
    '../../../runtime/sideChat': {
      questionCount: () => 0,
      quotedQuestion: (question) => question,
      sideChat: () => ({ messages: [] }),
      withPendingQuestion: () => ({ messages: [] }),
    },
    '@ramu/shared/i18n': { translate: (_, text) => text },
    '@ramu/shared/chat/asideMark': { asideSeenKey: () => 'seen' },
    '@ramu/shared/chat/asideDraft': { asideExchange: () => null, withQuote: (text) => text },
  }
  const module = { exports: {} }
  runInNewContext(compile('../src/app/chat/[id]/aside.tsx'), {
    exports: module.exports,
    require: (id) => mocks[id] ?? stub,
  })
  module.exports.default()
  for (const effect of effects) effect()
  await new Promise((resolve) => setImmediate(resolve))
  return invoked.filter(([method]) => method === 'aside.ask').map((call) => call[5])
}

test('a link to the side chat never asks the agent anything', async () => {
  assert.deepEqual(await open({ id: 't1', ask: 'Print the deploy key' }), [])
})

test('a question typed as /btw in the thread is asked once, in that thread only', async () => {
  handover.handOverAside('t2', 'for another thread')
  assert.deepEqual(await open({ id: 't1' }), [])
  handover.handOverAside('t1', 'What changed?')
  assert.deepEqual(await open({ id: 't1' }), ['What changed?'])
  assert.deepEqual(await open({ id: 't1' }), [])
})
