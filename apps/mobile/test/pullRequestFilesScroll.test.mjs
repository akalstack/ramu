import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { boundedRevealOffset } from '../src/runtime/revealOffset.ts'

const compile = (path) =>
  ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText

function loadFilesList() {
  let slots = []
  let cursor = 0
  let effects = []
  const timers = new Map()
  let nextTimer = 0
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]))
  const react = {
    useState: (initial) => {
      const i = cursor++
      if (!(i in slots)) slots[i] = { value: typeof initial === 'function' ? initial() : initial }
      const slot = slots[i]
      return [slot.value, (next) => (slot.value = typeof next === 'function' ? next(slot.value) : next)]
    },
    useMemo: (make, deps) => {
      const i = cursor++
      if (!same(slots[i]?.deps, deps)) slots[i] = { deps, value: make() }
      return slots[i].value
    },
    useRef: (current) => (slots[cursor++] ??= { current }),
    useEffect: (effect, deps) => {
      const i = cursor++
      if (same(slots[i]?.deps, deps)) return
      slots[i]?.cleanup?.()
      slots[i] = { deps }
      const slot = slots[i]
      effects.push(() => (slot.cleanup = effect()))
    },
  }
  const element = (type, { children, ...props }) => ({ type, props, children: [children].flat(Infinity) })
  const named = new Proxy({}, { get: (_, key) => String(key) })
  const module = { exports: {} }
  runInNewContext(compile('../src/components/PullRequestFilesList.tsx'), {
    module,
    exports: module.exports,
    setTimeout: (fn) => {
      const id = ++nextTimer
      timers.set(id, fn)
      return id
    },
    clearTimeout: (id) => timers.delete(id),
    require: (id) => {
      if (id === 'react') return react
      if (id === 'react/jsx-runtime') return { jsx: element, jsxs: element, Fragment: 'Fragment' }
      if (id === 'react-native') return { Pressable: 'Pressable', View: 'View' }
      if (id === '../icons') return named
      if (id === '@ramu/shared/pullRequests') return { patchRows: () => [] }
      if (id === '../theme') return { font: named, radius: named, space: named, useTheme: () => ({ c: named }) }
      if (id === '../i18n') return { useSay: () => (s) => s }
      if (id === './ui') return { ...named, tap: () => {} }
      if (id === './LargeDiff') return { FileJumpSheet: 'FileJumpSheet', LargeDiffBar: 'LargeDiffBar' }
      if (id === '@ramu/shared/largeDiff') return { isLargeDiff: (count) => count >= 20 }
      if (id === './DiffLines') return { DiffLines: 'DiffLines' }
      if (id === './PullRequestMarkdown') return { PullRequestMarkdown: 'PullRequestMarkdown' }
      if (id === '../runtime/diff') return { patchDiffLines: () => [] }
      if (id === './PullRequestReview') return { commentLines: () => '' }
      if (id === '../runtime/store') return { useStore: () => ({ drafts: {}, setDraft: () => {} }) }
      throw new Error(`Unexpected require: ${id}`)
    },
  })
  const render = (props) => {
    cursor = 0
    effects = []
    const tree = module.exports.PullRequestFilesList(props)
    for (const fn of effects) fn()
    return tree
  }
  const flushTimers = () => {
    for (const [id, fn] of [...timers]) {
      timers.delete(id)
      fn()
    }
  }
  return { render, flushTimers }
}

function find(node, type) {
  if (!node || typeof node !== 'object') return null
  if (node.type === type) return node
  for (const child of node.children ?? []) {
    const hit = find(child, type)
    if (hit) return hit
  }
  return null
}

function findFocusedView(node) {
  if (!node || typeof node !== 'object') return null
  if (node.type === 'View' && node.props?.ref) return node
  for (const child of node.children ?? []) {
    const hit = findFocusedView(child)
    if (hit) return hit
  }
  return null
}

const makeFiles = (count) =>
  Array.from({ length: count }, (_, i) => ({
    path: `src/file-${i + 1}.ts`,
    status: 'modified',
    additions: i === 1 ? 6 : 200,
    deletions: 0,
    patch: '@@ -1,1 +1,2 @@\n+line',
  }))

test('paging to a small file does not scroll when content fits, while paging to a large file scrolls cleanly once', () => {
  const { render, flushTimers } = loadFilesList()
  const files = makeFiles(25)
  const scrolls = []
  let metrics = { offset: -98, viewport: 852, content: 620, insetTop: 98, insetBottom: 34 }
  const band = { top: 150, bottom: 720 }
  const props = {
    files,
    more: false,
    threads: [],
    onReveal: (y, height) => {
      const to = boundedRevealOffset({ top: y, height }, band, metrics)
      if (to !== null) scrolls.push(to)
    },
  }

  let tree = render(props)
  const bar = find(tree, 'LargeDiffBar')
  assert.ok(bar)

  // Stepping backwards at index 0 is a no-op: no reveal scheduled.
  bar.props.onStep(-1)
  tree = render(props)
  flushTimers()
  assert.deepEqual(scrolls, [])

  // Step to file 2 (a small 6-line file whose page fits in the viewport): no scrollTo!
  bar.props.onStep(1)
  tree = render(props)
  const smallCard = findFocusedView(tree)
  smallCard.props.ref.current = { measureInWindow: (cb) => cb(0, 440, 390, 160) }
  flushTimers()
  assert.deepEqual(scrolls, [])

  // Re-rendering without changing file never triggers another reveal.
  tree = render(props)
  flushTimers()
  assert.deepEqual(scrolls, [])

  // Step to file 3 (a large 200-line file overflowing the viewport): scrolls cleanly to bring card into band.
  metrics = { offset: -98, viewport: 852, content: 3400, insetTop: 98, insetBottom: 34 }
  find(tree, 'LargeDiffBar').props.onStep(1)
  tree = render(props)
  const largeCard = findFocusedView(tree)
  largeCard.props.ref.current = { measureInWindow: (cb) => cb(0, 440, 390, 2600) }
  flushTimers()
  assert.deepEqual(scrolls, [192])
})
