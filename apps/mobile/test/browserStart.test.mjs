import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as browserStart from '../../../packages/shared/src/browserStart.ts'
import * as closedBrowserTabs from '../../../packages/shared/src/closedBrowserTabs.ts'
import * as servers from '../../../packages/shared/src/servers.ts'

const nodes = (node) =>
  !node || typeof node !== 'object'
    ? []
    : Array.isArray(node)
      ? node.flatMap(nodes)
      : [node, ...(node.children ?? []).flatMap(nodes)]

/** The phone's start page, drawn once with these servers. */
function draw(listed, onOpen) {
  const numbers = new Proxy({}, { get: () => 8 })
  const named = (given = {}) => new Proxy(given, { get: (target, name) => (name in target ? target[name] : name) })
  const jsx = (type, { children, ...props }) => ({ type, props, children: [children].flat(Infinity) })
  const mocks = {
    react: { useEffect() {}, useState: (value) => [value, () => {}] },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@ramu/shared/browserStart': browserStart,
    '@ramu/shared/closedBrowserTabs': closedBrowserTabs,
    '@ramu/shared/servers': servers,
    '../i18n': { useSay: () => (text) => text },
    '../runtime/store': { useLatestStore: () => () => ({}) },
    '../runtime/useThreadServers': {
      useThreadServers: () => ({ servers: listed }),
      serverAddress: (server) => `localhost:${server.port}`,
    },
    '../theme': { font: numbers, space: numbers },
  }
  const module = { exports: {} }
  const source = readFileSync(new URL('../src/components/BrowserStart.tsx', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  })
  runInNewContext(outputText, { module, exports: module.exports, require: (id) => mocks[id] ?? named() })
  const chat = { computerId: 'host', taskId: 'thread' }
  return nodes(module.exports.BrowserStart({ chat, hostName: 'Mac', onProfile() {}, onOpen }))
}
const quiet = (tree) => tree.some((node) => node.children?.includes('Type an address or search'))

test('the start page is one quiet line with no servers and nothing closed', () => {
  const tree = draw([], () => {})
  assert.ok(quiet(tree))
  assert.equal(tree.filter((node) => node.type === 'ListRow').length, 0)
})

test('it lists the servers with a page and the tabs closed here, without what an address carried', () => {
  const server = { pid: 1, host: '127.0.0.1', process: 'node', owner: { kind: 'agent' } }
  closedBrowserTabs.rememberClosedTabs('host', 'thread', [
    { url: 'https://docs.test/guide?token=secret', title: 'Guide', profileId: 'default' },
    { url: 'https://docs.test/login', title: 'Sign in', profileId: 'default' },
  ])
  const opened = []
  const tree = draw(
    [
      { ...server, port: 3000, name: 'web', web: true },
      { ...server, port: 9229, name: 'debugger', web: false },
    ],
    (url) => opened.push(url),
  )
  const rows = tree.filter((node) => node.type === 'ListRow')
  for (const row of rows) row.props.onPress()
  assert.deepEqual(opened, ['http://localhost:3000', 'https://docs.test/guide'])
  assert.equal(rows[1].props.title, 'Guide')
  assert.ok(!quiet(tree))
})
