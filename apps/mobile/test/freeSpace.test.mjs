// Free up space on the phone, drawn to plain elements with a small stateful React: what a group's checkbox takes, what it
// leaves out, and the one confirmation before anything that cannot be undone goes.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { appModule } from './tsModule.mjs'

const require = createRequire(import.meta.url)
const GB = 1024 ** 3
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values?.[key]))

const item = (id, extra) => ({
  id,
  label: id,
  path: `/r/${id}`,
  bytes: GB,
  taskId: id,
  thread: 'done',
  removable: true,
  undo: 'none',
  ...extra,
})
const items = [
  item('worktree:a', { category: 'worktree', label: 'Booking page', work: 'saved' }),
  item('scratchpad:b', { category: 'caches', label: 'Release notes', held: true, goesAt: 1 }),
  item('scratchpad:c', { category: 'caches', label: 'Sign in', held: true, only: { why: 'key', name: 'site.key' } }),
]

function sheet(held) {
  const module = { exports: {} }
  const state = []
  let cursor = 0
  const asked = []
  const alerts = []
  runInNewContext(
    ts.transpileModule(readFileSync(new URL('../src/components/FreeSpace.tsx', import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      exports: module.exports,
      require: (id) => {
        if (id === 'react/jsx-runtime') return require(id)
        if (id === 'react')
          return {
            useState: (initial) => {
              const at = cursor++
              if (!(at in state)) state[at] = typeof initial === 'function' ? initial() : initial
              return [state[at], (next) => (state[at] = typeof next === 'function' ? next(state[at]) : next)]
            },
            useEffect() {},
          }
        if (id === 'react-native')
          return { Alert: { alert: (...args) => alerts.push(args) }, Pressable: 'Pressable', View: 'View' }
        if (id.startsWith('@ramu/shared/'))
          return appModule(`../../../packages/shared/src/${id.slice('@ramu/shared/'.length)}`)
        if (id === '../runtime/storageFree') return appModule('runtime/storageFree')
        if (id === '../runtime/store') return { useStore: () => ({ invoke: async () => held }) }
        if (id === '../theme')
          return {
            useTheme: () => ({ c: new Proxy({}, { get: (_, key) => key }) }),
            space: { xs: 4, s: 8, m: 12, l: 16 },
            font: {},
          }
        if (id === '../i18n') return { useSay: () => fill }
        if (id === './ui') return { Button: 'Button', Chip: 'Chip', T: 'T', tap() {} }
        return new Proxy({}, { get: (_, key) => key })
      },
    },
  )
  const draw = () => {
    cursor = 0
    const flat = []
    const walk = (node) => {
      if (Array.isArray(node)) return node.forEach(walk)
      if (!node || typeof node !== 'object') return
      flat.push(node)
      walk(node.props?.children)
    }
    walk(module.exports.FreeSpace({ hostId: 'h1', held, onFree: (request) => asked.push(request) }))
    return flat
  }
  const boxes = () =>
    draw()
      .filter((node) => node.props?.accessibilityRole === 'checkbox')
      .map((node) => ({
        label: node.props.accessibilityLabel,
        ...node.props.accessibilityState,
        press: node.props.onPress,
      }))
  const remove = () => draw().find((node) => node.type === 'Button' && node.props.kind === 'destructive').props
  const texts = () =>
    draw()
      .filter((node) => node.type === 'T')
      .map((node) => [node.props.children].flat().join(''))
  const chips = () =>
    draw()
      .filter((node) => node.type === 'Chip')
      .map((node) => node.props)
  return { boxes, chips, remove, texts, asked, alerts }
}

const figures = { items, measuredAt: 1, measuring: false, checksOnFree: true }
const box = (view, start) => view.boxes().find((entry) => entry.label.startsWith(start))

test('only what is safe starts checked, and removing it asks nothing more', () => {
  const view = sheet(figures)
  assert.equal(box(view, 'Everything in Safe to remove').checked, true)
  assert.equal(box(view, 'Everything in Can’t be undone').checked, false)
  assert.equal(view.remove().title, 'Remove 1.0 GB · 1 checked')
  view.remove().onPress()
  assert.equal(view.alerts.length, 0)
  assert.deepEqual([...view.asked[0].ids], ['worktree:a'])
  assert.deepEqual([...view.asked[0].safe], ['worktree:a'])
})

test('a group’s checkbox leaves out what may be the only copy, and all the rest is confirmed once', () => {
  const view = sheet(figures)
  box(view, 'Everything in Can’t be undone').press()
  const group = box(view, 'Everything in Can’t be undone')
  assert.equal(group.checked, true)
  assert.match(group.label, /1 left out/)
  assert.equal(view.remove().title, 'Remove 2.0 GB · 2 checked')
  view.remove().onPress()
  assert.equal(view.asked.length, 0)
  assert.equal(view.alerts.length, 1)
  assert.equal(view.alerts[0][0], 'Remove 2 things, 2.0 GB?')
  view.alerts[0][2].find((button) => button.style === 'destructive').onPress()
  assert.deepEqual([...view.asked[0].ids].sort(), ['scratchpad:b', 'worktree:a'])
  assert.deepEqual([...view.asked[0].confirmed], ['scratchpad:b'])
})

test('the figures the page holds show at once, also while the host measures again', () => {
  const view = sheet({ ...figures, measuring: true })
  assert.ok(view.texts().includes('Booking page'))
  assert.ok(!view.texts().includes('Measuring…'))
})

test('it shows only Measuring… until a host that never measured, or an older one, has', () => {
  for (const held of [
    { ...figures, measuredAt: 0 },
    { ...figures, checksOnFree: undefined },
  ]) {
    assert.deepEqual(sheet(held).texts(), ['Measuring…'])
  }
})

const space = { freeBytes: 1, totalBytes: 2 }
const disk = (id) => ({ id, name: id, space, low: false, critical: false, uses: [], ramuBytes: 4 * GB, totals: {} })

test('with two disks each row says its disk, and choosing one removes only from it', () => {
  const view = sheet({
    ...figures,
    disks: [disk('Drive'), disk('Mac')],
    items: [
      { ...items[0], disk: 'Drive' },
      item('worktree:d', { category: 'worktree', label: 'Menu page', work: 'saved', disk: 'Mac' }),
    ],
  })
  assert.match(box(view, 'Booking page').label, /Drive/)
  assert.equal(view.remove().title, 'Remove 1.0 GB from Drive, 1.0 GB from Mac · 2 checked')
  assert.deepEqual(
    view.chips().map((chip) => chip.label),
    ['All disks', 'Drive', 'Mac'],
  )
  view.chips()[2].onPress()
  assert.equal(box(view, 'Booking page'), undefined)
  assert.equal(view.remove().title, 'Remove 1.0 GB from Mac · 1 checked')
  assert.ok(view.texts().includes('Everything else Ramu keeps'))
  view.remove().onPress()
  assert.deepEqual([...view.asked[0].ids], ['worktree:d'])
})

test('a worktree of no thread shows its branch and state, starts unchecked, and one in use cannot be checked', () => {
  const left = (name, extra) =>
    item(`worktree:/w/${name}`, {
      category: 'worktree',
      label: name,
      path: `/w/${name}`,
      taskId: undefined,
      thread: 'none',
      work: 'saved',
      branch: `fix/${name}`,
      ...extra,
    })
  const view = sheet({
    ...figures,
    items: [
      left('merged', { merged: true }),
      left('used', { removable: false, blocked: { text: 'A running program uses it' } }),
    ],
  })
  assert.match(box(view, 'merged').label, /Merged · fix\/merged/)
  assert.equal(box(view, 'merged').checked, false)
  assert.equal(box(view, 'used').disabled, true)
  assert.match(box(view, 'used').label, /A running program uses it/)
  assert.equal(view.chips().length, 0)
})
