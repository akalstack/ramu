import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { sharedModule } from './tsModule.mjs'

// What the phone's Remove sheet names before anything goes, drawn with plain elements in place of the native ones.

const require = createRequire(import.meta.url)
const { createElement } = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { claudeCodePluginRemoval, pluginRemoval } = sharedModule('pluginRemoval')

const say = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))
const box = ({ children, title }) => createElement('div', null, title, children)
const parts = {
  'react-native': { View: box },
  '../i18n': { useSay: () => say },
  '../runtime/customize': { messageOf: (reason) => reason.message },
  '../runtime/store': { useStore: () => ({}) },
  '../theme': { font: {}, space: {} },
  './Screen': { ActionError: box },
  './SettingRows': { RowLabel: ({ title, help }) => `${help}: ${title}` },
  './SheetOptions': { SheetGroup: box, SheetOption: box },
  './ui': { Button: ({ title }) => createElement('button', null, title), Row: box, T: box },
}
const source = readFileSync(new URL('../src/components/PluginRemoveSheet.tsx', import.meta.url), 'utf8')
const sheet = {}
new Function(
  'exports',
  'require',
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText,
)(sheet, (id) =>
  id.startsWith('@ramu/shared/') ? sharedModule(id.slice('@ramu/shared/'.length)) : (parts[id] ?? require(id)),
)
const draw = (removal) =>
  renderToStaticMarkup(
    createElement(sheet.PluginRemoveBody, { hostId: 'mac', removal, onDone: () => {}, onCancel: () => {} }),
  )

const plugin = (more) => ({
  id: 'p1',
  name: 'acme',
  parts: { connectors: [], skills: [{ id: 's', name: 'acme-logs' }], mcp: [], routines: [], cli: null, ...more },
})
const command = 'claude plugin uninstall alpha@other'
const claude = (removal) => ({
  id: 'alpha@other',
  name: 'alpha',
  parts: { skills: ['one'], commands: [], agents: [], mcp: [], claudeOnly: ['Hooks'] },
  removal,
})

test('a Ramu plugin names its parts and the keys that go with them', () => {
  const removal = pluginRemoval(plugin({ connectors: [{ id: 'c', name: 'acme', label: 'Acme cloud' }] }))
  assert.equal(sheet.removalTitle(removal, say), 'Remove Acme?')
  const page = draw(removal)
  assert.match(page, /Connectors: Acme cloud/)
  assert.match(page, /Skills: acme-logs/)
  assert.match(page, /The keys and sign-ins saved for it are deleted\./)
  assert.match(page, /<button>Remove<\/button>/)
  assert.doesNotMatch(page, /claude plugin/)
})

test('a Claude Code plugin shows the command and both places it leaves', () => {
  const page = draw(claudeCodePluginRemoval(claude({ command, projects: [], managed: false }), plugin()))
  assert.match(page, /From Claude Code.*Skills: one.*Claude Code only: Hooks/)
  assert.match(page, /From other providers.*Skills: acme-logs/)
  assert.ok(page.includes(command))
})

test('one a project or an organisation keeps says so and has no Remove', () => {
  const project = { path: '/work/site', command: `${command} --scope project` }
  const removal = claudeCodePluginRemoval(claude({ command: null, projects: [project], managed: true }), null)
  assert.equal(sheet.removalTitle(removal, say), 'Alpha cannot be removed here')
  const page = draw(removal)
  assert.match(page, /Your organisation added it/)
  assert.ok(page.includes(project.path) && page.includes(project.command))
  assert.doesNotMatch(page, /<button>Remove/)
  assert.match(page, /<button>Done<\/button>/)
})
