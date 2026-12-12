import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as pullRequests from '../../../packages/shared/src/pullRequests.ts'

const require = createRequire(import.meta.url)

function loadHeadline(chats) {
  const module = { exports: {} }
  const code = ts.transpileModule(
    readFileSync(new URL('../src/components/PullRequestOverview.tsx', import.meta.url), 'utf8'),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText
  const say = (text, values = {}) => text.replace(/\{(\d)\}/g, (_, key) => String(values[key]))
  runInNewContext(code, {
    exports: module.exports,
    require: (id) =>
      ({
        'react-native': { View: 'View', Pressable: 'Pressable' },
        '@ramu/shared/pullRequests': pullRequests,
        '@ramu/shared/i18n': { ordinal: (n) => `#${n}` },
        '@ramu/shared/chat/threadLifecycle': { DELIVERY_STEP_LABELS: { ci: 'Delivering · waiting for CI' } },
        '../runtime/store': { useStoreValue: (select) => select({ chats }) },
        '../runtime/pullRequestList': { diffCount: (n) => String(n) },
        '../theme': {
          font: { micro: 11, caption: 12, control: 13, heading: 17 },
          radius: { chip: 6, full: 99 },
          space: { xs: 4, s: 8, m: 12, l: 16 },
          useTheme: () => ({ c: { line: 'line', line2: 'line2' } }),
        },
        '../i18n': { ago: () => '2h', useSay: () => say },
        './ui': { T: 'T', iconRowDivider: () => ({}) },
        './PullRequestParts': { ChecksLine: 'ChecksLine', StageText: 'StageText' },
        './StatusGlyph': { StatusGlyph: 'StatusGlyph' },
        'react/jsx-runtime': require('react/jsx-runtime'),
      })[id] ?? {},
  })
  return module.exports.PullRequestHeadline
}

const flat = (node) =>
  !node || typeof node !== 'object'
    ? []
    : Array.isArray(node)
      ? node.flatMap(flat)
      : [node, ...flat(node.props?.children)]

/** Renders the nested function components too, so their own output is searchable. */
const deep = (node) => flat(node).flatMap((n) => (typeof n.type === 'function' ? [n, ...deep(n.type(n.props))] : [n]))

const text = (node) =>
  typeof node === 'string' || typeof node === 'number'
    ? String(node)
    : Array.isArray(node)
      ? node.map(text).join('')
      : node?.props
        ? text(node.props.children)
        : ''

const pr = {
  number: 42,
  title: 'Polish pull requests',
  url: 'https://github.com/org/ramu/pull/42',
  state: 'open',
  draft: false,
  baseBranch: 'main',
  headBranch: 'feat/pr',
  author: 'ana',
  fork: false,
  reviewDecision: null,
  checks: 'success',
  mergeable: 'clean',
  openThreads: 0,
  requestedReviewers: [],
  group: 'mine',
  updatedAt: 1000,
  additions: 120,
  deletions: 45,
  labels: ['ui'],
}

const render = (chats, props = {}) =>
  loadHeadline(chats)({ pr, service: 'github', stage: 'ready', computerId: 'mac', threadTaskId: 't1', ...props })

test('the headline leads with stage, checks and Deliver, then the title, then quiet details', () => {
  const chats = [{ computerId: 'mac', taskId: 't1', delivery: { position: 1, state: 'landing', step: 'ci' } }]
  const tree = render(chats)
  const [status, title, details] = tree.props.children.filter(Boolean)
  const statusNodes = deep(status)
  assert.ok(statusNodes.some((n) => n.type === 'StageText' && n.props.stage === 'ready'))
  assert.ok(statusNodes.some((n) => n.type === 'ChecksLine' && n.props.checks === 'success'))
  assert.ok(statusNodes.some((n) => n.type === 'StatusGlyph' && n.props.status === 'running'))
  assert.ok(statusNodes.some((n) => n.type === 'T' && n.props.children === 'Delivering · waiting for CI'))
  // The title keeps text selection and carries its number quietly.
  assert.equal(title.props.selectable, true)
  assert.equal(text(title), 'Polish pull requests #42')
  // Author, branches (head into base), size, time and labels sit in the secondary row.
  const detailNodes = flat(details)
  const branches = detailNodes.filter((n) => n.type?.name === 'BranchName').map((n) => n.props.name)
  assert.deepEqual(branches, ['feat/pr', 'main'])
  assert.ok(detailNodes.some((n) => n.props?.accessibilityLabel === 'into'))
  assert.ok(detailNodes.some((n) => n.props?.accessibilityLabel === '120 lines added, 45 removed'))
  assert.ok(detailNodes.some((n) => n.type === 'T' && n.props.children === 'ana'))
  assert.ok(detailNodes.some((n) => n.type === 'T' && n.props.children === 'Updated 2h'))
  assert.ok(detailNodes.some((n) => n.type === 'T' && n.props.children === 'ui'))
})

test('a branch in the details copies itself on tap and says so to a screen reader', () => {
  const details = render([]).props.children.filter(Boolean)[2]
  const branch = flat(details).find((n) => n.type?.name === 'BranchName')
  const pressable = branch.type(branch.props)
  assert.equal(pressable.type, 'Pressable')
  assert.equal(pressable.props.accessibilityLabel, 'Copy branch feat/pr')
})

test('a stage about the checks drops the separate checks word', () => {
  const status = render([], { stage: 'checks-failing', pr: { ...pr, checks: 'failure' } }).props.children[0]
  assert.equal(deep(status).find((n) => n.type === 'ChecksLine').props.checks, null)
})

test('Deliver shows its place in line, a delivery that came back, or nothing', () => {
  const words = (chat) =>
    deep(render(chat ? [{ computerId: 'mac', taskId: 't1', ...chat }] : []).props.children[0])
      .filter((n) => n.type === 'T')
      .map((n) => n.props.children)
  assert.deepEqual(words({ delivery: { position: 2, state: 'queued' } }), ['In line to deliver · #2'])
  assert.deepEqual(words({ deliveryReturn: { reason: 'checks', repo: 'ramu', files: [], at: 1 } }), [
    'A check failed while delivering',
  ])
  assert.deepEqual(words({ deliveryReturn: { reason: 'conflict', repo: 'ramu', files: [], at: 1 } }), [
    'Delivering conflicts with main',
  ])
  assert.deepEqual(words(null), [])
})
