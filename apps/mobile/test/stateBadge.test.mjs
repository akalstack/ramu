import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as pullRequests from '../../../packages/shared/src/pullRequests.ts'
import { sharedModule } from './tsModule.mjs'

const pullRequestState = sharedModule('pullRequestState')

const require = createRequire(import.meta.url)

function loadStateBadge() {
  const module = { exports: {} }
  const code = ts.transpileModule(
    readFileSync(new URL('../src/components/PullRequestParts.tsx', import.meta.url), 'utf8'),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText
  runInNewContext(code, {
    exports: module.exports,
    require: (id) =>
      ({
        'react-native': { View: 'View' },
        '@ramu/shared/pullRequests': pullRequests,
        '@ramu/shared/pullRequestState': pullRequestState,
        '../theme': {
          font: { caption: 12 },
          radius: { full: 99 },
          useTheme: () => ({ c: new Proxy({}, { get: (_, k) => k }) }),
        },
        '../i18n': {
          useSay: () => (text, values) => text.replace(/\{(\w+)\}/g, (slot, name) => String(values?.[name] ?? slot)),
        },
        './ui': { T: 'T', paletteTone: (tone) => tone },
        './StatusGlyph': { StatusGlyph: 'StatusGlyph' },
        'react/jsx-runtime': require('react/jsx-runtime'),
      })[id] ?? {},
  })
  return module.exports
}

const words = (node) =>
  !node || typeof node !== 'object'
    ? typeof node === 'string'
      ? [node]
      : []
    : Array.isArray(node)
      ? node.flatMap(words)
      : words(node.props?.children)

const StateBadge = loadStateBadge().StateBadge
const label = (state) => words(StateBadge({ state })).join('')
const colour = (state) => StateBadge({ state }).props.style.backgroundColor

test('the badge says the shared status in words, with one colour per status', () => {
  const badgeOf = pullRequestState.pullRequestStageBadge
  assert.equal(label(badgeOf('review-required')), 'Waiting on review')
  assert.equal(label(badgeOf('ready')), 'Ready to merge')
  assert.equal(label(badgeOf('checks-failing')), 'Checks failed')
  assert.equal(colour(badgeOf('checks-failing')), 'badWash')
  assert.equal(colour(badgeOf('ready')), 'okWash')
  assert.equal(colour(badgeOf('review-required')), 'fill')
  assert.equal(colour(badgeOf('merged')), 'accentWash')
})
