import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { appModule, sharedModule } from './tsModule.mjs'

const require = createRequire(import.meta.url)
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values?.[key]))

/** Draws Free up space's sheet as it first opens from Hosts, given the figures that page already holds. */
function open(held) {
  const module = { exports: {} }
  const calls = []
  // HostStorage's first states: its figures, whether it is removing, then whether its sheet is open.
  const page = [held, false, true]
  const modules = {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: {
      useState: (initial) => [
        page.length ? page.shift() : typeof initial === 'function' ? initial() : initial,
        () => {},
      ],
      // Nothing the host would answer arrives before the first draw.
      useEffect() {},
    },
    'react-native': { Alert: { alert() {} }, View: 'View' },
    '../runtime/store': { useStore: () => ({ invoke: async (...args) => calls.push(args) }) },
    '../runtime/storageFree': appModule('runtime/storageFree'),
    '../runtime/mediaCopy': {},
    '../runtime/feedback': {},
    '../runtime/toast': {},
    '../i18n': { useSay: () => fill },
    '../theme': { useTheme: () => ({ c: {} }), space: {}, font: {} },
    './ui': { Button: 'Button', Sheet: 'Sheet', T: 'T' },
    './Spinner': { Spinner: 'Spinner' },
    './StatusGlyph': { StatusGlyph: 'StatusGlyph' },
  }
  new Function(
    'exports',
    'require',
    ts.transpileModule(readFileSync(new URL('../src/components/WorkHosts.tsx', import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
  )(module.exports, (id) =>
    id.startsWith('@ramu/shared/') ? sharedModule(id.slice('@ramu/shared/'.length)) : modules[id],
  )
  const nodes = []
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!node || typeof node !== 'object') return
    if (typeof node.type === 'function') return walk(node.type(node.props))
    nodes.push(node)
    walk(node.props?.children)
  }
  walk(module.exports.HostStorage({ hostId: 'h' }))
  const sheet = nodes.find((node) => node.type === 'Sheet')
  nodes.length = 0
  walk(sheet.props.children)
  return nodes.map((node) => [node.props.title ?? node.props.children].flat().join(''))
}

const figures = (extra) => ({
  disk: { freeBytes: 1e9, totalBytes: 1e11 },
  totals: {},
  ramuBytes: 0,
  measuredAt: 1,
  measuring: true,
  checksOnFree: true,
  items: [
    { id: 'c', category: 'build-cache', label: 'dist', path: '/c', bytes: 2e6, removable: true, undo: 'rebuilt' },
  ],
  ...extra,
})

test('Free up space opens on the figures the page holds, without waiting for a new measurement', () => {
  const shown = open(figures())
  assert.ok(shown.includes('dist'))
  assert.ok(shown.includes('Measuring again…'))
  assert.ok(shown.some((text) => text.startsWith('Remove ')))
  assert.ok(!shown.includes('Measuring…'))
})

test('it shows only Measuring… until a host that never measured, or an older one, has', () => {
  for (const held of [figures({ measuredAt: 0 }), figures({ checksOnFree: undefined })]) {
    const shown = open(held)
    assert.ok(shown.includes('Measuring…'))
    assert.ok(!shown.includes('dist'))
  }
})
