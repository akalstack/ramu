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
        '@ramu/shared/pullRequestState': pullRequestState,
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
        './PullRequestParts': { StateBadges: 'StateBadges' },
        './PullRequestOwners': { PullRequestOwners: 'PullRequestOwners' },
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

test('the headline leads with every side of its state, then the title, then quiet details', () => {
  const tree = render([])
  const [status, title, details] = tree.props.children.filter(Boolean)
  const badges = deep(status).find((n) => n.type === 'StateBadges').props.state.badges
  assert.deepEqual(
    badges.map((badge) => badge.label),
    ['Open', 'Checks passed', 'Ready to merge'],
  )
  // The title keeps text selection and carries its number quietly.
  assert.equal(title.props.selectable, true)
  assert.equal(text(title), 'Polish pull requests #42')
  // Author, branches (head into base), size, time and labels sit in the secondary row.
  const detailNodes = flat(details)
  const branches = detailNodes.filter((n) => n.type?.name === 'BranchName').map((n) => n.props.name)
  assert.deepEqual(branches, ['feat/pr', 'main'])
  assert.ok(detailNodes.some((n) => n.props?.accessibilityLabel === 'into'))
  assert.ok(detailNodes.some((n) => n.props?.accessibilityLabel === '120 lines added, 45 removed'))
  // Who it belongs to, through the host its pictures come from.
  assert.ok(
    detailNodes.some((n) => n.type === 'PullRequestOwners' && n.props.computerId === 'mac' && n.props.pr === pr),
  )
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

test('a pull request in several states at once shows each once, its checks among them', () => {
  const failing = { ...pr, checks: 'failure', mergeable: 'conflicts', reviewDecision: 'changes-requested' }
  const status = render([], { stage: 'conflicts', pr: failing }).props.children[0]
  const badges = deep(status).find((n) => n.type === 'StateBadges').props.state.badges
  assert.deepEqual(
    badges.map((badge) => badge.key),
    ['open', 'changes-requested', 'checks-failed', 'conflicts'],
  )
})
