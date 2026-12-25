import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { sharedModule } from './tsModule.mjs'

// A waiting thread's messages on the phone: they go out with their files and show them.

const require = createRequire(import.meta.url)
const { createElement } = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const say = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))
const box = ({ children }) => createElement('div', null, children)
const calls = []
let parked = null
const store = { invoke: async (...args) => calls.push(args) }
const parts = {
  // The hook is read once, with the host's answer already there.
  react: {
    useState: (initial) => [initial === null ? parked : initial, () => {}],
    useEffect: () => {},
    useCallback: (work) => work,
  },
  'react-native': { View: box, Pressable: box },
  '../icons': new Proxy({}, { get: () => () => null }),
  '../i18n': { useSay: () => say },
  '../runtime/store': { useStore: () => store, useLatestStore: () => () => store },
  '../runtime/toast': { showError: () => {} },
  '../theme': { font: {}, space: {}, slopFor: () => 0, transcriptRow: {}, useTheme: () => ({ c: {} }) },
  './ChatActions': { offerThreadUndo: () => {} },
  './LimitMoves': {},
  './PlanUsage': {},
  './SheetOptions': {},
  './Transcript': {
    AttachmentTile: ({ file }) => createElement('i', null, file.name),
    UserBubble: ({ text, attachments }) => createElement('p', null, text, attachments?.map((file) => file.name).join()),
    IncomingRow: ({ status }) => createElement('div', null, status),
  },
  './ui': { Button: box, IconButton: box, Sheet: box, T: box, TextField: box },
}
const source = readFileSync(new URL('../src/components/ParkedThread.tsx', import.meta.url), 'utf8')
const view = {}
new Function(
  'exports',
  'require',
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText,
)(view, (id) =>
  id.startsWith('@ramu/shared/') ? sharedModule(id.slice('@ramu/shared/'.length)) : (parts[id] ?? require(id)),
)

const chat = { id: 'mac:web', computerId: 'mac', taskId: 'web', createdAt: 1 }
const file = (name) => ({ id: name, name, size: 1, mimeType: 'text/plain', path: '' })

test('a queued message takes its files to a host that keeps them, and words alone to an older one', async () => {
  parked = { takesFiles: true }
  await view.useParkedThread(chat).queue('Look', ['a'], [])
  parked = {}
  await view.useParkedThread(chat).queue('Look', [], [])
  assert.deepEqual(calls, [
    ['mac', 'threads.queueParked', 'web', 'Look', ['a'], []],
    ['mac', 'threads.queueParked', 'web', 'Look'],
  ])
})

test('each waiting message shows its files', () => {
  parked = null
  const page = renderToStaticMarkup(
    createElement(view.ParkedConversation, {
      chat,
      readOnly: false,
      onSave: async () => true,
      onRemove: () => {},
      parked: {
        prompt: 'Show the ETA',
        attachments: [file('spec.pdf')],
        settings: {},
        messages: [{ text: '', at: 2, attachments: [file('screen.png')] }],
        waiting: { kind: 'room' },
      },
    }),
  )
  assert.match(page, /spec\.pdf/)
  assert.match(page, /screen\.png/)
})
