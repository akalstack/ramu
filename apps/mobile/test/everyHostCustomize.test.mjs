import { test, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { JSDOM } from 'jsdom'
import ts from 'typescript'
import { sharedModule } from './tsModule.mjs'

// Customize over every host on the phone, with plain elements in place of the native ones and three made-up hosts: a
// new one, one on 1.2.2 that knows no waiting changes, and one that is away.

const { window } = new JSDOM('<main></main>')
const { document } = window
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true })
after(() => window.close())
const require = createRequire(import.meta.url)
const React = require('react')
const { act, createElement: h } = React
const { createRoot } = require('react-dom/client')

const URL_DOCS = 'https://docs.example/mcp'
const say = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? key))
const button = ({ title, label, onPress, disabled }) => h('button', { onClick: onPress, disabled }, title ?? label)
const box = ({ children, title, right, footer }) => h('div', null, title, right, children, footer)

let hosts, calls, alerts, listeners, away
const tool = (url = URL_DOCS, name = 'docs') => ({
  kind: 'mcp',
  name,
  transport: { type: 'http', url, headers: [] },
  providers: ['codex'],
  tools: {},
})
const connection = (host, name, url, enabled) => ({
  connection: {
    id: `${name}-${host}`,
    hostId: host,
    name,
    revision: 'r',
    serviceAccountId: 'public',
    enabled,
    providers: ['codex'],
    scope: { hostWide: true, projectIds: [] },
    transport: { type: 'http', url, headerSecretRefs: {} },
  },
  status: enabled ? 'connected' : 'disabled',
  checkedAt: 1,
  granted: [{ provider: 'codex', accountId: 'default', tools: [] }],
})
const invoke = async (id, method, ...args) => {
  const host = hosts[id]
  if (away.has(id)) throw new Error('offline')
  const say = (...channels) => channels.forEach((channel) => listeners.forEach((each) => each(id, channel)))
  if (method === 'mcpConnectors.status')
    return {
      connections: host.servers.map(({ name, url, on }) => connection(id, name, url, on)),
      canAdminister: true,
      accounts: [],
    }
  if (method === 'toolSync.status')
    return {
      hostId: `sync-${id}`,
      portable: Object.fromEntries(host.servers.map(({ name, url }) => [`mcp:${name}`, tool(url, name)])),
      waiting: [],
      remotes: [],
      availability: {},
      ...(host.old ? {} : { pending: host.pending, asked: host.asked, links: [] }),
    }
  if (method === 'settings.app.get') return {}
  calls.push([id, method, ...args])
  if (method === 'mcpConnectors.save') {
    if (host.refuses) throw new Error('Host said no')
    const [{ name, enabled, transport }, own] = args
    const at = host.servers.findIndex((server) => `${server.name}-${id}` === own)
    const next = { name, url: transport.url, on: enabled }
    host.servers = at < 0 ? [...host.servers, next] : host.servers.with(at, next)
    say('mcp:changed')
    return connection(id, name, transport.url, enabled).connection
  }
  if (method === 'mcpConnectors.remove') {
    host.servers = host.servers.filter(({ name }) => `${name}-${id}` !== args[0])
    say('mcp:changed')
  }
  if (method === 'toolSync.hold') host.pending = [{ ...args[0], id: `held-${calls.length}` }]
  if (method === 'toolSync.unhold') host.pending = host.pending.filter(({ id }) => !args[0].includes(id))
  if (method === 'toolSync.ask') {
    host.asked = args[0]
    return args[0].map(({ id }) => id)
  }
  if (method === 'toolSync.answered') host.asked = []
  if (method.startsWith('toolSync.')) say('toolSync:changed')
  return {}
}
const store = {
  get computers() {
    return Object.entries(hosts).map(([id, { name }]) => ({
      id,
      name,
      hostId: `durable-${id}`,
      status: away.has(id) ? 'offline' : 'online',
    }))
  },
  isOnline: (id) => !away.has(id),
  invoke,
  subscribe: (id, listener) => {
    const each = (from, channel) => from === id && listener(channel, null)
    listeners.add(each)
    return () => listeners.delete(each)
  },
}
const parts = {
  'react-native': { View: box, Alert: { alert: (title, text, buttons) => alerts.push({ title, text, buttons }) } },
  '../i18n': { useSay: () => say },
  '../icons': { Plus: null },
  '../runtime/customize': { messageOf: (reason) => reason.message },
  '../runtime/store': { useStore: () => store },
  './store': { useStore: () => store },
  './customize': { messageOf: (reason) => reason.message },
  './hostSubscription': { saysChanged: (channel, ...channels) => channels.includes(channel) },
  '../runtime/hostSubscription': { saysChanged: (channel, ...channels) => channels.includes(channel) },
  '../theme': { font: {}, space: {} },
  './ExtensionIcon': { ExtensionIcon: () => null, EXTENSION_ROW_DIVIDER: {} },
  './LoadingLine': { LoadingLine: () => h('i', null, 'Loading') },
  './Screen': { ActionError: ({ children }) => h('p', { role: 'alert' }, children) },
  './SettingRows': {
    Hint: ({ children }) => h('p', null, children),
    RowLabel: ({ title, help }) => h('span', null, h('b', null, title), ' ', help),
  },
  './SheetOptions': {
    SheetGroup: box,
    SheetOption: ({ title, help, selected, disabled, onPress }) =>
      h('button', { onClick: onPress, disabled, 'aria-pressed': selected }, title, help ? ` (${help})` : null),
  },
  './ui': {
    Button: button,
    RowAction: button,
    Card: box,
    SectionLabel: box,
    Divider: () => null,
    T: box,
    Row: ({ children, onPress, action, accessibilityLabel }) =>
      h('div', { role: 'listitem', 'aria-label': accessibilityLabel }, h('a', { onClick: onPress }, children), action),
    Sheet: ({ open, title, onBack, children }) =>
      open
        ? h('section', null, h('h1', null, title), onBack && button({ title: 'Back', onPress: onBack }), children)
        : null,
    TextField: ({ label, value, error, onChangeText }) =>
      h('label', null, label, h('input', { value, onChange: (event) => onChangeText(event.target.value) }), error),
    Toggle: ({ accessibilityLabel, value, onValueChange }) =>
      h('button', { role: 'switch', 'aria-checked': value, onClick: () => onValueChange(!value) }, accessibilityLabel),
  },
}
const screenModule = (path) => {
  const module = {}
  new Function(
    'exports',
    'require',
    ts.transpileModule(readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText,
  )(module, (id) =>
    id.startsWith('@ramu/shared/') ? sharedModule(id.slice('@ramu/shared/'.length)) : (parts[id] ?? require(id)),
  )
  return module
}
parts['../runtime/hostSetups'] = screenModule('runtime/hostSetups.ts')
const { EveryHostCustomize } = screenModule('components/EveryHostCustomize.tsx')
const { AskedChanges } = screenModule('components/AskedChanges.tsx')

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))))
let opened, root
const draw = async (element) => {
  root = createRoot(document.querySelector('main'))
  await act(async () => root.render(element))
  await settle()
}
const list = () => draw(h(EveryHostCustomize, { kind: 'mcp', onOpenHost: (...to) => opened.push(to) }))
const page = () => document.querySelector('main').textContent
const press = async (name, within = document) => {
  const found = [...within.querySelectorAll('button, a')].find((each) =>
    typeof name === 'string' ? each.textContent.trim() === name : name.test(each.textContent),
  )
  assert.ok(found, `nothing called ${name} in: ${page()}`)
  assert.ok(!found.disabled, `${name} is disabled`)
  await act(async () => found.click())
  await settle()
}
/** One host's line in the open item. */
const line = (host) =>
  [...document.querySelectorAll('section [role="listitem"]')].find((row) => row.textContent.startsWith(host))
const changes = () => calls.filter(([, method]) => method !== 'mcpConnectors.turnOn')

beforeEach(async () => {
  if (root) await act(async () => root.unmount())
  const servers = () => [{ name: 'docs', url: URL_DOCS, on: true }]
  hosts = {
    mini: { name: 'Mac mini', servers: servers(), pending: [], asked: [] },
    older: { name: 'Old PC', servers: servers(), old: true },
    book: { name: 'MacBook', servers: servers(), pending: [], asked: [] },
  }
  calls = []
  alerts = []
  opened = []
  listeners = new Set()
  away = new Set(['book'])
})

test('lists an item once, and turns it off on the hosts that answer and on the one that is away later', async () => {
  await list()
  assert.equal(document.querySelectorAll('[role="listitem"]').length, 1)
  assert.match(page(), /Mac mini, Old PC/)
  assert.match(page(), /MacBook is not reachable, so what it has is not listed/)
  await press(/^Docs/)
  await press('Turn off everywhere')
  assert.deepEqual(
    changes()
      .map(([host, method]) => `${host} ${method}`)
      .sort(),
    ['mini mcpConnectors.save', 'mini toolSync.hold', 'older mcpConnectors.save'],
  )
  assert.equal(line('Mac mini').querySelector('[role="switch"]').getAttribute('aria-checked'), 'false')
  assert.match(line('MacBook').textContent, /Waiting to be turned off when it is back/)
  await press('Cancel', line('MacBook'))
  assert.match(line('MacBook').textContent, /Offline/)
  assert.deepEqual(hosts.mini.pending, [])
})

test('keeps one host’s failure beside it, with Try again', async () => {
  hosts.older.refuses = true
  await list()
  await press(/^Docs/)
  await press('Turn off everywhere')
  assert.match(line('Old PC').textContent, /Host said no/)
  assert.equal(line('Mac mini').querySelector('[role="switch"]').getAttribute('aria-checked'), 'false')
  hosts.older.refuses = false
  await press('Try again', line('Old PC'))
  assert.equal(line('Old PC').querySelector('[role="switch"]').getAttribute('aria-checked'), 'false')
})

test('asks once before removing, naming every host and the keys, and nothing goes before that', async () => {
  await list()
  await press(/^Docs/)
  await press('Remove')
  assert.deepEqual(changes(), [])
  const [{ title, text, buttons }] = alerts
  assert.equal(title, 'Remove Docs?')
  assert.match(text, /It is removed from: Mac mini, Old PC\./)
  assert.match(text, /Not reachable now: MacBook\. Removing it is confirmed there when it is back\./)
  assert.match(text, /keys and sign-ins saved for it are deleted on each of them/)
  await act(async () => buttons.find(({ style }) => style === 'destructive').onPress())
  await settle()
  assert.deepEqual(hosts.mini.servers, [])
  assert.deepEqual(hosts.older.servers, [])
  assert.deepEqual(
    hosts.mini.pending.map(({ want }) => want.do),
    ['remove'],
  )
  // What still waits can be seen and called off though no connected host has the item.
  assert.match(page(), /Waiting · MacBook/)
})

test('adds a web server to the ticked hosts, and asks the one that is away to review it', async () => {
  await list()
  await press('Add server')
  const [address] = document.querySelectorAll('input')
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  await act(async () => {
    set.call(address, 'https://wiki.example/mcp')
    address.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await press(/^Old PC/)
  await press('Add')
  assert.deepEqual(
    changes()
      .map(([host, method]) => `${host} ${method}`)
      .sort(),
    ['mini mcpConnectors.save', 'mini toolSync.hold'],
  )
  assert.equal(hosts.mini.pending[0].want.tool.transport.url, 'https://wiki.example/mcp')
})

test('hands a kept change over once its host is back, where a person agrees or keeps it', async () => {
  hosts.mini.pending = [
    {
      id: 'c1',
      to: { hostId: 'durable-book', name: 'MacBook' },
      from: 'Mac mini',
      at: Date.now(),
      kind: 'mcp',
      name: 'docs',
      shown: URL_DOCS,
      same: 'a'.repeat(64),
      want: { do: 'remove' },
    },
  ]
  away.clear()
  await list()
  assert.deepEqual(hosts.mini.pending, [])
  assert.equal(hosts.book.asked.length, 1)
  assert.equal(hosts.book.servers.length, 1, 'nothing goes by itself')

  await act(async () => root.unmount())
  hosts.book.asked = [{ ...hosts.book.asked[0], itemId: 'docs-book', changed: true, here: 'https://docs.example/v2' }]
  await draw(h(AskedChanges, { hostId: 'book', kind: 'mcp', locked: false }))
  assert.match(page(), /Asked from Mac mini: remove it here/)
  assert.match(page(), /It is different here now: https:\/\/docs\.example\/v2\. It was asked for: https:\/\/docs/)
  await press('Remove here')
  assert.deepEqual(hosts.book.servers, [])
  assert.deepEqual(hosts.book.asked, [])
})
