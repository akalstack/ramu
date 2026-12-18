import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { TYPE_SCALE } from '../../../packages/shared/src/tokens.ts'
import {
  TOUCH_TARGET,
  control,
  radius,
  sheetLayout,
  slopFor,
  space,
  surfaceRadius,
  typeScale,
} from '../src/theme/scale.ts'

test('the phone type ladder keeps the desktop hierarchy within readable platform minimums', () => {
  const ladder = ['micro', 'caption', 'control', 'body', 'heading', 'title', 'hero'].map((step) => typeScale[step])
  assert.deepEqual(
    ladder,
    [...ladder].sort((a, b) => a - b),
    'each step is larger than the one before it',
  )
  assert.ok(
    Object.values(typeScale).every((size) => size >= 11),
    'nothing is smaller than 11pt',
  )
  assert.ok(typeScale.caption >= 12)
  assert.ok(typeScale.body >= 15 && typeScale.body <= 16, 'reading text sits at 15–16pt')
  assert.ok(typeScale.rowTitle >= typeScale.body && typeScale.rowSecondary >= typeScale.control)
  // A title sits one step above the line under it: a card's over a caption, a list row's over its secondary line.
  const steps = [...new Set(Object.values(typeScale))].sort((a, b) => a - b)
  const above = (size) => steps[steps.indexOf(size) + 1]
  assert.equal(typeScale.cardTitle, above(typeScale.caption), 'a card title is one step above its caption line')
  assert.equal(typeScale.rowTitle, above(typeScale.rowSecondary), 'a row title is one step above its secondary line')
  assert.ok(typeScale.cardTitle <= typeScale.body, 'a card title never outgrows reading text')
  // Chrome text matches the desktop point for point; only reading text and titles grow for the phone.
  assert.equal(typeScale.micro, TYPE_SCALE.micro)
  assert.equal(typeScale.caption, TYPE_SCALE.caption)
  assert.equal(typeScale.control, TYPE_SCALE.control)
  assert.equal(typeScale.title, TYPE_SCALE.heading)
  assert.equal(typeScale.hero, TYPE_SCALE.hero)
})

test('every control reaches the 44pt touch target, with slop when it is drawn smaller', () => {
  assert.equal(TOUCH_TARGET, 44)
  for (const [size, height] of Object.entries(control.height)) {
    assert.ok(height + 2 * slopFor(height) >= TOUCH_TARGET, `${size} buttons are tappable`)
    assert.ok(control.label[size] >= typeScale.control, `${size} button words stay readable`)
  }
  assert.ok(control.height.sm < control.height.default && control.height.default <= control.height.lg)
  assert.equal(control.field, control.height.lg, 'a field lines up with the large button beside it, as on the desktop')
  assert.equal(slopFor(60), 0)
})

test('controls share the desktop corner and cards stay below a bubble', () => {
  assert.equal(radius.s, 8, 'buttons, fields, chips and menu rows')
  assert.ok(radius.card <= 12, 'cards and grouped lists')
  assert.equal(radius.full, 999)
})

test('sheets and dialogs share the composer corner family, without making buttons capsules', () => {
  assert.ok(radius.sheet >= 28 && radius.sheet <= 32 && radius.sheet >= radius.xl)
  assert.ok(surfaceRadius.card >= 20 && surfaceRadius.card <= radius.xl, 'inner cards')
  assert.ok(surfaceRadius.button >= 16 && surfaceRadius.button <= 20 && surfaceRadius.button < control.height.lg / 2)
  // Android's confirm dialog is native, so its theme carries the same number.
  const plugin = readFileSync(new URL('../plugins/withRoundedDialogs.cjs', import.meta.url), 'utf8')
  assert.match(plugin, new RegExp(`const RADIUS = ${radius.sheet}\\b`))
})

test('no screen hard-codes text below the minimum', () => {
  const root = new URL('../src/', import.meta.url).pathname
  const files = []
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else if (path.endsWith('.tsx')) files.push(path)
    }
  }
  walk(root)
  const tiny = files.flatMap((path) =>
    [...readFileSync(path, 'utf8').matchAll(/(?:fontSize: ?|<T[^>]*\bsize=\{)(\d+(?:\.\d+)?)\b/g)]
      .filter((match) => Number(match[1]) < 11)
      .map((match) => `${path.slice(root.length)}: ${match[0]}`),
  )
  assert.deepEqual(tiny, [])
})

test('a sheet sets its primary action a clear step below the content, on the shared spacing scale', () => {
  const steps = Object.values(space)
  assert.ok(sheetLayout.footerGap >= space.m && steps.includes(sheetLayout.footerGap), 'the gap is on the scale')
  assert.ok(steps.includes(sheetLayout.footerBottom), 'the bottom padding is on the scale')
  assert.ok(sheetLayout.maxHeightRatio > 0.5 && sheetLayout.maxHeightRatio < 0.9, 'the page behind stays visible')
})
