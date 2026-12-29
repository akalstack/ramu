import * as tokens from '../../../packages/shared/src/tokens.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const palette = { window: 'window', page: 'page', pressed: 'pressed', raised2: 'raised2', line: 'line' }
const TEXT_SCALE = { default: 1, large: 1.12, larger: 1.25 }
const font = { control: 13, rowTitle: tokens.PHONE_TYPE.title, rowSecondary: tokens.PHONE_TYPE.secondary }

// Loads ListRow with the theme and its children stubbed, so the row's sizes and parts can be read.
function load(textSize = 'default', fontScale = 1, part = 'ListRow', useState = (first) => [first, () => {}]) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(new URL('../src/components/ListRow.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText
  runInNewContext(code, {
    exports: module.exports,
    require: (id) =>
      ({
        '@ramu/shared/tokens': tokens,
        'react-native': { Pressable: 'Pressable', View: 'View' },
        '../theme': {
          ROW_FONT_LIMIT: 1.3,
          // The theme's own rule: the in-app size, then the OS text size up to 1.3.
          useRowHeight: (base) => base * TEXT_SCALE[textSize] * Math.min(Math.max(fontScale, 1), 1.3),
          font,
          radius: { row: 8, full: 999 },
          space: { s: 8, m: 12, l: 16 },
          useTheme: () => ({ c: palette, textSize }),
        },
        './StatusGlyph': { StatusGlyph: 'StatusGlyph' },
        './ui': { T: 'T' },
        react: { useState },
        'react/jsx-runtime': require('react/jsx-runtime'),
      })[id] ?? {},
  })
  return module.exports[part]
}

const flat = (node) =>
  !node || typeof node !== 'object'
    ? []
    : Array.isArray(node)
      ? node.flatMap(flat)
      : [node, ...flat(node.props?.children)]
const rowStyle = (tree, pressed = false) => tree.props.style({ pressed })
const row = {
  lead: '🧭',
  title: 'Orchestration and autonomy',
  reason: 'a migration · MacBook',
  meta: 'now',
  onPress() {},
}

test('the row keeps one fixed height, scaled by the text sizes, and its text stops growing at 1.3x', () => {
  assert.equal(rowStyle(load()(row)).height, tokens.ROW_HEIGHT.phone)
  assert.equal(rowStyle(load('default', 2)(row)).height, tokens.ROW_HEIGHT.phone * 1.3)
  const texts = flat(load()(row)).filter((node) => node.type === 'T')
  assert.ok(texts.length && texts.every((node) => node.props.maxFontSizeMultiplier === 1.3))
  assert.equal(rowStyle(load()({ ...row, reason: undefined, meta: undefined })).height, tokens.ROW_HEIGHT.phone)
  assert.equal(rowStyle(load('larger')(row)).height, tokens.ROW_HEIGHT.phone * TEXT_SCALE.larger)
  assert.equal(rowStyle(load()(row), true).backgroundColor, 'pressed')
})

test('title and reason are one line each, ending in an ellipsis rather than growing the row', () => {
  const texts = flat(load()(row)).filter((node) => node.type === 'T')
  const title = texts.find((node) => node.props.children === row.title)
  assert.equal(title.props.numberOfLines, 1)
  assert.equal(title.props.size, tokens.PHONE_TYPE.title)
  const reason = texts.find((node) => node.props.size === tokens.PHONE_TYPE.secondary && node.props.tone === 'text2')
  assert.equal(reason.props.numberOfLines, 1)
})

test('a badge is a status glyph on the avatar corner, ringed in the list’s own colour', () => {
  const ListRow = load()
  assert.ok(!flat(ListRow(row)).some((node) => node.type === 'StatusGlyph'))
  const nodes = flat(ListRow({ ...row, badge: 'needs-you' }))
  const glyph = nodes.find((node) => node.type === 'StatusGlyph')
  assert.equal(glyph.props.status, 'needs-you')
  const ring = nodes.find((node) => flat(node.props?.children).includes(glyph) && node.props.style?.position)
  assert.equal(ring.props.style.position, 'absolute')
  assert.equal(ring.props.style.borderColor, 'page')
  assert.ok(ring.props.style.right < 0 && ring.props.style.bottom < 0)
})

test('the meta sits right of the title in tabular numbers', () => {
  const nodes = flat(load()(row))
  const meta = nodes.find((node) => node.type === 'T' && node.props.children === 'now')
  assert.deepEqual([...meta.props.style.fontVariant], ['tabular-nums'])
  assert.equal(meta.props.tone, 'text3')
  const line = nodes.find(
    (node) => node.type === 'View' && Array.isArray(node.props.children) && node.props.children.includes(meta),
  )
  assert.equal(line.props.style.flexDirection, 'row')
  assert.equal(line.props.children.at(-1), meta)
})

test('the state word comes first in its own colour, then the reason in grey', () => {
  const ListRow = load()
  const word = (props) =>
    flat(ListRow({ ...row, ...props })).find((node) => node.type === 'T' && node.props.tone === 'need')
  assert.equal(word({ word: 'Wants to run', wordTone: 'need' }).props.children, 'Wants to run ')
  assert.equal(word({}), undefined)
  const reason = flat(ListRow({ ...row, word: 'Wants to run', wordTone: 'need' })).find(
    (node) => node.type === 'T' && node.props.tone === 'text2',
  )
  assert.equal(reason.props.children.at(-1), 'a migration · MacBook')
  // A row with nothing to say keeps its second line, so its height does not change while it loads.
  const empty = flat(ListRow({ ...row, reason: undefined })).filter(
    (node) => node.type === 'T' && node.props.size === tokens.PHONE_TYPE.secondary && node.props.tone === 'text2',
  )
  assert.equal(empty.length, 1)
})

test('a press fills a grouped row under its own button too, and a press on that button leaves the row unlit', () => {
  let pressed = false
  const GroupRow = load('default', 1, 'GroupRow', () => [pressed, (next) => (pressed = next)])
  const props = { icon: 'Icon', title: 'Update', action: 'Fix', onPress() {} }
  const draw = (more) => GroupRow({ ...props, ...more })
  const button = (tree) => flat(tree).find((node) => node.type === 'Pressable')
  assert.equal(draw().props.style.backgroundColor, 'transparent')
  button(draw()).props.onPressIn()
  assert.equal(draw().props.style.backgroundColor, 'pressed')
  // The row's own button stands beside what is pressed, so its press never reaches the row's.
  assert.ok(!flat(button(draw())).some((node) => node.props?.children === 'Fix'))
  assert.equal(draw({ onPress: undefined }).props.style.backgroundColor, 'transparent')
  button(draw()).props.onPressOut()
  assert.equal(draw().props.style.backgroundColor, 'transparent')
})

test('a grouped row keeps room above and below text of several lines, and one line stays as tall as before', () => {
  const GroupRow = load('default', 1, 'GroupRow')
  const press = flat(GroupRow({ icon: 'Icon', title: 'Telegram', detail: 'One\nTwo\nThree', detailLines: 5 })).find(
    (node) => node.type === 'Pressable',
  )
  assert.equal(press.props.style.minHeight, tokens.ROW_HEIGHT.phone)
  assert.ok(press.props.style.paddingVertical >= 8)
  // The icon tile and the row's padding stay under its height, so padding never makes a short row taller.
  assert.ok(press.props.style.paddingVertical * 2 + 32 <= tokens.ROW_HEIGHT.phone)
})
