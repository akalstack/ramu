import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { appModule } from './tsModule.mjs'

const require = createRequire(import.meta.url)
const GB = 1024 ** 3
const say = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))

/** Every text of Storage on a host that answered `data`. */
function texts(data) {
  const module = { exports: {} }
  runInNewContext(
    ts.transpileModule(readFileSync(new URL('../src/components/WorkHosts.tsx', import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      exports: module.exports,
      require: (id) => {
        if (id === 'react/jsx-runtime') return require(id)
        if (id === 'react')
          return { useState: (initial) => [initial === null ? data : initial, () => {}], useEffect() {} }
        if (id.startsWith('@ramu/shared/'))
          return appModule(`../../../packages/shared/src/${id.slice('@ramu/shared/'.length)}`)
        if (id === '../runtime/store') return { useStore: () => ({}) }
        if (id === '../i18n') return { useSay: () => say }
        if (id === '../theme')
          return {
            useTheme: () => ({ c: new Proxy({}, { get: (_, key) => key }) }),
            space: { s: 8, m: 12, l: 16 },
            font: {},
          }
        return new Proxy({}, { get: (_, key) => key })
      },
    },
  )
  const found = []
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!node || typeof node !== 'object') return
    if (typeof node.type === 'function') return walk(node.type(node.props))
    if (node.type === 'T') return found.push([node.props.children].flat().join(''))
    walk(node.props?.children)
  }
  walk(module.exports.HostStorage({ hostId: 'h1' }))
  return found
}

const space = { freeBytes: 18 * GB, totalBytes: 466 * GB }
const disk = (id, extra) => ({
  id,
  name: id,
  space,
  low: false,
  critical: false,
  uses: ['worktrees', 'repositories'],
  ramuBytes: 9 * GB,
  totals: { worktree: 9 * GB },
  ...extra,
})
const older = { disk: space, low: true, critical: false, ramuBytes: 9 * GB, totals: {}, items: [], measuredAt: 1 }

test('every disk has a row with its own state, and a drive that is away says so', () => {
  const shown = texts({
    ...older,
    disks: [disk('Drive', { low: true }), disk('Backup', { space: null, uses: ['repositories'], totals: {} })],
  })
  assert.deepEqual(shown, [
    'Storage',
    'Drive',
    'Low disk',
    '18 GB free of 466 GB',
    'Worktrees, Repositories',
    'Ramu holds 9.0 GB',
    'Backup',
    'Not connected',
    'Repositories',
  ])
})

test('one disk, or an older host, keeps its figures beside the heading', () => {
  const figures = ['Storage', 'Low disk', '18 GB free of 466 GB']
  assert.deepEqual(texts({ ...older, disks: [disk('Mac', { low: true })] }).slice(0, 3), figures)
  assert.deepEqual(texts({ ...older, totals: { logs: GB } }).slice(0, 3), figures)
})
