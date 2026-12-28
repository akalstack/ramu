import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

/** The rule alone, without the native modules the icon draws with. */
const source = readFileSync(new URL('../src/components/RefreshIcon.tsx', import.meta.url), 'utf8')
const rule = source.slice(source.indexOf('export function turnEnd'), source.indexOf('/**\n * The arrows'))
const turnEnd = new Function(`${ts.transpile(rule.replace('export ', ''))}; return turnEnd`)()

test('a refresh stops at the end of the turn it is on', () => {
  assert.equal(turnEnd(3.2), 4)
  assert.equal(turnEnd(0.9), 1)
})

test('a read that ends before the icon moved still shows one whole turn', () => {
  assert.equal(turnEnd(0), 1)
})
