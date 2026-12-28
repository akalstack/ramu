import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { sharedModule } from './tsModule.mjs'

// The plugin permission sheet, drawn with plain elements in place of the native ones.

const require = createRequire(import.meta.url)
const { createElement } = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { installAsk, PluginReviews } = sharedModule('pluginReviews')
const { pluginLabel } = sharedModule('pluginOrigin')

const box = ({ children, title }) => createElement('div', null, title, children)
const parts = {
  'react-native': { Alert: {}, Pressable: box, View: box, useWindowDimensions: () => ({ width: 390, height: 844 }) },
  '../i18n': {
    useSay:
      () =>
      (text, values = {}) =>
        text.replace(/\{(\w+)\}/g, (_, key) => String(values[key])),
  },
  '../runtime/customize': { messageOf: (reason) => reason.message },
  '../runtime/accountNames': { useAccountLabel: () => () => undefined },
  '../runtime/store': { useStore: () => ({ appPreferences: {} }) },
  '../theme': { font: {}, space: {}, sheetLayout: { maxHeightRatio: 0.8 } },
  './ClaudeBatchStatus': { ClaudeBatchStatus: () => null },
  './CutText': { CutText: box },
  './ExtensionIcon': { ExtensionIcon: () => null },
  './LoadingLine': { LoadingLine: ({ label }) => label },
  './PickSheet': { PickGroup: box },
  './PluginUsePicker': {
    PluginUsePicker: () => createElement('div', null, 'All providers, all logins, all repositories'),
  },
  './Screen': { ActionError: box },
  './SettingRows': { RowLabel: ({ title, help }) => `${help}: ${title}` },
  './SheetOptions': { SheetGroup: box, SheetOption: box },
  './TrustPill': { TrustPill: ({ trust, origin }) => pluginLabel(trust, origin).title },
  './ui': {
    Button: ({ title, disabled }) => createElement('button', { disabled }, title),
    Card: box,
    Row: box,
    SectionLabel: box,
    T: box,
    Toggle: box,
  },
}
const source = readFileSync(new URL('../src/components/PluginSheets.tsx', import.meta.url), 'utf8')
const sheets = {}
new Function(
  'exports',
  'require',
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText,
)(sheets, (id) =>
  id.startsWith('@ramu/shared/') ? sharedModule(id.slice('@ramu/shared/'.length)) : (parts[id] ?? require(id)),
)

const none = { connectors: [], skills: [], mcpServers: [], cli: [], deployTargets: [], routines: [], secrets: [] }
const review = {
  id: 'r1',
  name: 'acme',
  description: 'Deploys with Acme',
  version: '1.2.0',
  author: 'Akalstack',
  license: null,
  trust: 'official',
  source: { location: 'https://example.com/index', commit: 'c'.repeat(40), signedBy: 'Akalstack' },
  permissions: { ...none, commands: [], network: ['api.acme.com'] },
  update: null,
  extraConfirm: false,
  unused: [],
  scripts: [],
}
const ask = installAsk('acme', {
  name: 'acme',
  description: 'Deploys with Acme',
  version: '1.2.0',
  author: 'Akalstack',
  trust: 'official',
  adds: { skills: 2 },
  commit: review.source.commit,
})
const draw = (reviews) =>
  renderToStaticMarkup(createElement(sheets.PluginReviewBody, { hostId: 'mac', ask, reviews, onDone: () => {} }))

test('the permission sheet opens on what the list knows, with Install off until the permissions are in it', async () => {
  const reviews = new PluginReviews({ read: async () => review, drop: () => {} })
  const waiting = draw(reviews)
  assert.match(waiting, /Deploys with Acme/)
  assert.match(waiting, /Version 1\.2\.0 · Akalstack/)
  assert.match(waiting, /Skills: 2/)
  assert.match(waiting, /You can continue once its permissions are shown\./)
  assert.match(waiting, /<button disabled="">Install<\/button>/)
  assert.doesNotMatch(waiting, /api\.acme\.com/)

  await reviews.read(ask)
  const read = draw(reviews)
  assert.match(read, /Network domains ▸/)
  assert.match(read, /Source ▸/)
  assert.match(read, /<button>Install<\/button>/)
  assert.doesNotMatch(read, /You can continue once/)
})

test('never folds commands, secrets or scripts on the phone sheet', async () => {
  const scripted = {
    ...review,
    permissions: { ...none, commands: ['acme ls'], secrets: ['Acme token'], network: ['api.acme.com'] },
    scripts: [{ skill: 'deploy', path: 'run.sh', text: 'echo hi' }],
  }
  const reviews = new PluginReviews({ read: async () => scripted, drop: () => {} })
  await reviews.read(ask)
  const html = draw(reviews)
  assert.match(html, /acme ls/)
  assert.match(html, /Acme token/)
  assert.match(html, /echo hi/)
  assert.match(html, /Network domains ▸/)
})

test('a Claude Code plugin shows where it comes from, and no version when it states none', async () => {
  const shared = {
    ...review,
    trust: 'community',
    version: '0.0.0',
    author: null,
    source: { location: '/plugins/atlassian', commit: null, signedBy: null },
    claudeCode: { providers: ['codex'], claudeOnly: [] },
  }
  const drawn = async (origin) => {
    const reviews = new PluginReviews({ read: async () => ({ ...shared, origin }), drop: () => {} })
    await reviews.read(ask)
    return draw(reviews)
  }
  const official = await drawn({ kind: 'claude-official' })
  assert.match(official, /Claude official/)
  assert.match(official, /Listed in Anthropic’s official marketplace\./)
  assert.doesNotMatch(official, /Community|0\.0\.0|Version/)
  const company = await drawn({ kind: 'marketplace', name: 'acme', source: 'acme/tools' })
  assert.match(company, /marketplace at acme\/tools\. Nothing vouches for it/)
})
