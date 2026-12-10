import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as pullRequests from '../../../packages/shared/src/pullRequests.ts'

const require = createRequire(import.meta.url)

function loadStageText() {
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
        '../theme': {
          font: { caption: 12 },
          radius: { full: 99 },
          useTheme: () => ({ c: new Proxy({}, { get: (_, k) => k }) }),
        },
        '../i18n': { useSay: () => (text) => text },
        './ui': { T: 'T', paletteTone: (tone) => tone },
        './StatusGlyph': { StatusGlyph: 'StatusGlyph' },
        'react/jsx-runtime': require('react/jsx-runtime'),
      })[id] ?? {},
  })
  return module.exports.StageText
}

const words = (node) =>
  !node || typeof node !== 'object'
    ? typeof node === 'string'
      ? [node]
      : []
    : Array.isArray(node)
      ? node.flatMap(words)
      : words(node.props?.children)

const StageText = loadStageText()
const label = (props) => words(StageText(props)).join('')

test('the pull request screen names a review owed by the person as the list does, until they give it', () => {
  const asked = { group: 'review' }
  assert.equal(label({ stage: 'review-required', pr: asked }), 'Review requested')
  assert.equal(
    label({ stage: 'review-required', pr: { ...asked, viewerReview: { verdict: 'approve', current: true } } }),
    'You reviewed',
  )
  // Someone else's wait, and one's own pull request, keep the stage's own words.
  assert.equal(label({ stage: 'review-required', pr: { group: 'mine' } }), 'Waiting on review')
  assert.equal(label({ stage: 'review-required' }), 'Waiting on review')
  assert.equal(label({ stage: 'ready', pr: asked }), 'Ready to merge')
})
