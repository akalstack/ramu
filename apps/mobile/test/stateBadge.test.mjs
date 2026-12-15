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

const loadParts = loadStateBadge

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

test('the badge says the shared state in words, a mark and a wash, for each person alike', () => {
  const stateOf = (stage, view) => pullRequestState.pullRequestStageBadge(stage, view)
  assert.equal(label(stateOf('review-required', { asked: true })), 'Review requested')
  assert.equal(label(stateOf('review-required', { asked: true, reviewed: true })), 'You reviewed')
  assert.equal(label(stateOf('review-required', {})), 'Waiting on review')
  assert.equal(label(stateOf('ready', {})), 'Ready to merge')
  assert.equal(label(stateOf('checks-failing', {})), 'Checks failed')
  // Amber, red and green only while the next step is the person's; merged keeps the services' violet.
  assert.equal(colour(stateOf('checks-failing', { yours: true })), 'badWash')
  assert.equal(colour(stateOf('checks-failing', { yours: false })), 'fill')
  assert.equal(colour(stateOf('merged', { yours: false })), 'accentWash')
})

test('a list row shows its most urgent badge and counts the rest; the detail shows them all', () => {
  const ListStateBadges = loadParts().ListStateBadges
  const StateBadges = loadParts().StateBadges
  const fields = {
    state: 'open',
    draft: false,
    checks: 'failure',
    mergeable: 'conflicts',
    reviewDecision: 'changes-requested',
    openThreads: 0,
    group: 'mine',
    updatedAt: 1,
    requestedReviewers: [],
  }
  const state = pullRequestState.pullRequestStateOf(fields)
  const row = ListStateBadges({ state })
  const [badge, more] = row.props.children
  assert.equal(badge.props.state.key, 'conflicts')
  assert.equal(words(more).join(''), '+2')
  assert.equal(more.props.accessibilityLabel, 'Also: Changes requested, Checks failed')
  const header = StateBadges({ state })
  assert.deepEqual(
    header.props.children.map((node) => node.props.state.key),
    ['open', 'changes-requested', 'checks-failed', 'conflicts'],
  )
})
