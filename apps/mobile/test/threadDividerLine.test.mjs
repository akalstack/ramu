import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as shared from '@ramu/shared/chat/threadDivider'

const require = createRequire(import.meta.url)

// The phone's divider: one line whatever it says, measured unseen first, and all of it once tapped.

/** Draws the line `width` points wide with letters `letter` wide, laid out as the phone would, `open` or not. */
function draw(divider, { width, letter = 6, open = false, note }) {
  const states = []
  let at = 0
  const useState = (initial) => {
    const index = at++
    if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
    return [states[index], (next) => (states[index] = next)]
  }
  const module = { exports: {} }
  runInNewContext(
    ts.transpileModule(readFileSync(new URL('../src/components/ThreadDividerLine.tsx', import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      exports: module.exports,
      require: (id) => {
        if (id === 'react/jsx-runtime') return require(id)
        if (id === 'react') return { useState, Fragment: 'Fragment' }
        if (id === 'react-native')
          return { Pressable: 'Pressable', View: 'View', useWindowDimensions: () => ({ fontScale: letter / 6 }) }
        if (id === '@ramu/shared/chat/threadDivider') return shared
        if (id === '../theme')
          return {
            useTheme: () => ({ c: {} }),
            font: { caption: 12 },
            space: { xs: 4, s: 8, m: 12, xl: 24 },
            transcriptRow: { quiet: 32 },
          }
        if (id === './openRows') return { useRememberedOpen: () => [open, () => {}] }
        return new Proxy({}, { get: (_, key) => key })
      },
    },
  )
  const words = (node) => {
    if (Array.isArray(node)) return node.map(words).join('')
    if (typeof node !== 'object' || !node) return typeof node === 'string' ? node : ''
    return words(typeof node.type === 'function' ? node.type(node.props) : node.props.children)
  }
  /** Every element drawn, with what an effect of the layout would call. */
  const flat = (node, out = []) => {
    if (Array.isArray(node)) node.forEach((each) => flat(each, out))
    else if (node && typeof node === 'object') {
      if (typeof node.type === 'function') flat(node.type(node.props), out)
      else {
        out.push(node)
        flat(node.props.children, out)
      }
    }
    return out
  }
  const render = () => {
    at = 0
    return flat(module.exports.ThreadDividerLine({ divider, note, memoryKey: 'k' }))
  }
  for (const node of render())
    node.props.onLayout?.({
      nativeEvent: { layout: { width: node.props.style?.flexDirection ? words(node).length * letter : width } },
    })
  const nodes = render()
  const line = nodes.find((node) => node.type === 'Pressable')
  const body = nodes.find((node) => node.type === 'Collapse')
  return {
    line: words(line),
    label: line.props.accessibilityLabel,
    opens: !line.props.disabled,
    chevron: flat(line).some((node) => node.type === 'Disclosure'),
    cuts: flat(line).filter((node) => node.type === 'T' && node.props.style.flexShrink === 1),
    body: body ? flat(body).filter((node) => node.type === 'T') : [],
    words,
  }
}

const opus = { provider: 'claude-code', model: 'Opus 5.6', access: 'auto' }
const names = {
  model: (settings) => settings.model,
  effort: () => '',
  login: () => null,
  access: (settings) => settings.access,
  time: String,
}
const say = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => values[key])
const change = (settings, extra) => ({
  kind: 'settings',
  settings: { ...opus, ...settings },
  previous: opus,
  reason: 'Changed conversation settings',
  handoff: false,
  ...extra,
})
const dividerOf = (...events) => shared.threadDivider(events, names, say)

test('a line that says it all is plain text', () => {
  const { line, opens } = draw(dividerOf(change({ access: 'full' })), { width: 340 })
  assert.equal(line, 'Access: full')
  assert.equal(opens, false)
})

test('what does not fit is counted, and a tap shows all of it, one per line, to select', () => {
  const both = dividerOf(change({ provider: 'codex', model: 'GPT-5.5', access: 'full' }), {
    kind: 'compaction',
    state: 'cancelled',
  })
  const { line, label, opens, body, words } = draw(both, { width: 320, open: true })
  assert.equal(line, 'Opus 5.6 → GPT-5.5 · Access: full · +1')
  assert.equal(label, 'Opus 5.6 → GPT-5.5 · Access: full · Compaction cancelled')
  assert.equal(opens, true)
  assert.deepEqual(body.map(words), ['Opus 5.6 → GPT-5.5', 'Access: full', 'Compaction cancelled'])
  assert.ok(body.every((text) => text.props.selectable && !text.props.numberOfLines))
})

test('large text leaves out more, at the same width', () => {
  const divider = dividerOf(change({ provider: 'codex', model: 'GPT-5.5', access: 'full' }))
  assert.equal(draw(divider, { width: 390 }).line, 'Opus 5.6 → GPT-5.5 · Access: full')
  assert.equal(draw(divider, { width: 390, letter: 11 }).line, 'Opus 5.6 → GPT-5.5 · +1')
})

test('long names are cut in their middle, never the words around them, and a tap shows them whole in place', () => {
  const model = 'openrouter/qwen/qwen3-coder-480b-a35b-instruct-2507:free'
  const divider = dividerOf(change({ provider: 'opencode', model }))
  const long = draw(divider, { width: 320 })
  assert.deepEqual(long.cuts.map(long.words), ['Opus 5.6', model])
  assert.ok(long.cuts.every((text) => text.props.ellipsizeMode === 'middle' && text.props.numberOfLines === 1))
  assert.equal(long.opens, true)
  assert.equal(long.chevron, false)
  const whole = draw(divider, { width: 320, open: true })
  assert.equal(whole.line, `Opus 5.6 → ${model}`)
  assert.ok(whole.cuts.every((text) => !text.props.numberOfLines))
  assert.deepEqual(whole.body, [])
  const movedBranch = 'feat/a-very-long-branch-name-for-the-summary-threads'
  const moved = draw(dividerOf(change({}, { movedTo: '/w/feat', movedBranch })), { width: 320 })
  assert.deepEqual(moved.cuts.map(moved.words), [movedBranch])
})
