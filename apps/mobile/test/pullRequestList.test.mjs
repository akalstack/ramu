import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as brands from '../../../packages/shared/src/brands.ts'
import * as pullRequests from '../../../packages/shared/src/pullRequests.ts'
import { sharedModule } from './tsModule.mjs'

const pullRequestState = sharedModule('pullRequestState')
import {
  PHONE_PULL_REQUEST_FILTERS,
  diffCount,
  hiddenAccess,
  offlineHosts,
  pullRequestRepoLabel,
} from '../src/runtime/pullRequestList.ts'

const require = createRequire(import.meta.url)

test('hidden access notices read back from their saved draft, and a broken one hides none', () => {
  assert.deepEqual(hiddenAccess(JSON.stringify(['a\ngithub\nsigned-out', 3])), ['a\ngithub\nsigned-out'])
  assert.deepEqual(hiddenAccess(undefined), [])
  assert.deepEqual(hiddenAccess('{broken'), [])
})

test('a host kept on the phone but out of reach lists its last rows as offline', () => {
  assert.deepEqual(offlineHosts(['a', 'b', 'c'], ['b']), ['a', 'c'])
})

test('a row names its repository, and the phone lists its open pull requests first', () => {
  assert.equal(pullRequestRepoLabel({ projectName: 'ai-brain', repoName: 'ai-brain-web' }), 'ai-brain / ai-brain-web')
  assert.equal(pullRequestRepoLabel({ projectName: 'hydra', repoName: 'hydra' }), 'hydra')
  assert.equal(PHONE_PULL_REQUEST_FILTERS[0], 'open')
  assert.equal(new Set(PHONE_PULL_REQUEST_FILTERS).size, 5)
})

test('a big diff reads in thousands, a small one in full', () => {
  assert.equal(diffCount(0), '0')
  assert.equal(diffCount(9999), '9999')
  assert.equal(diffCount(10_000), '10k')
  assert.equal(diffCount(41_600), '42k')
})

function loadRow() {
  const module = { exports: {} }
  const code = ts.transpileModule(
    readFileSync(new URL('../src/components/PullRequestListRow.tsx', import.meta.url), 'utf8'),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText
  runInNewContext(code, {
    exports: module.exports,
    require: (id) =>
      ({
        'react-native': { View: 'View', Pressable: 'Pressable' },
        '@ramu/shared/brands': brands,
        '@ramu/shared/tokens': { FONT_WEIGHTS: { medium: '500' }, ROW_LINE_GAP: 4 },
        '@ramu/shared/pullRequests': pullRequests,
        '@ramu/shared/pullRequestState': pullRequestState,
        '@ramu/shared/pullRequestRowModel': sharedModule('pullRequestRowModel'),
        '../icons': {
          Check: 'Check',
          X: 'X',
          MessageSquare: 'MessageSquare',
          MessagesSquare: 'MessagesSquare',
        },
        '../theme': {
          ROW_FONT_LIMIT: 1.3,
          font: { caption: 12, control: 13, rowSecondary: 13.5, rowTitle: 15 },
          radius: { s: 4, full: 99 },
          space: { s: 8, m: 12, l: 16 },
          useRowHeight: (base) => base,
          useTheme: () => ({ c: { text3: 'text3', bad: 'bad', warn: 'warn' } }),
        },
        '../i18n': {
          ago: (at) => (at === 4500 ? '5m' : '2h'),
          useSay: () => (text, values) =>
            values ? text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? '')) : text,
        },
        './ui': { T: 'T', paletteTone: (tone) => tone },
        './CommentAvatar': { CommentAvatar: 'CommentAvatar' },
        './Logos': { BrandIcon: 'BrandIcon' },
        './PullRequestParts': { PullRequestGlyph: 'PullRequestGlyph', StateBadge: 'StateBadge' },
        '../runtime/pullRequestList': {
          diffCount,
          pullRequestRepoLabel,
        },
        'react/jsx-runtime': require('react/jsx-runtime'),
      })[id] ?? {},
  })
  return module.exports
}

const flat = (node) =>
  !node || typeof node !== 'object'
    ? []
    : Array.isArray(node)
      ? node.flatMap(flat)
      : [node, ...flat(node.props?.children)]

const text = (nodes) => nodes.filter((n) => n.type === 'T').map((n) => n.props.children)

const entry = {
  host: 'mac',
  projectId: 'p1',
  projectName: 'ramu',
  repoId: 'r1',
  repoName: 'ramu',
  service: 'github',
  outside: false,
  threads: [{ taskId: 't1', title: 'Fix tests' }],
  sources: [],
  stage: 'changes-requested',
  pr: {
    number: 42,
    title: 'Polish pull requests',
    url: 'https://github.com/org/ramu/pull/42',
    state: 'open',
    draft: false,
    baseBranch: 'main',
    headBranch: 'feat/pr',
    author: 'ana',
    fork: false,
    reviewDecision: 'changes-requested',
    checks: 'failure',
    mergeable: 'clean',
    openThreads: 3,
    requestedReviewers: [],
    approvedBy: ['bo'],
    group: 'mine',
    updatedAt: 1000,
    additions: 120,
    deletions: 45,
  },
}
const draw = (extra = {}) =>
  loadRow().PullRequestListRow({ row: entry, elsewhere: 0, onOpen() {}, onMenu() {}, ...extra })

const statusIn = (nodes) => nodes.filter((n) => n.type === 'StateBadge').map((n) => n.props.state.label)

test('PullRequestListRow lays out title and age, repository line, then the facts line', () => {
  const tree = draw({ stack: { position: 2, total: 2 } })
  assert.equal(tree.type, 'Pressable')
  assert.equal(typeof tree.props.onLongPress, 'function')
  const nodes = flat(tree)
  // Line 1: the whole title, up to two lines, and the age.
  const title = nodes.find((n) => n.type === 'T' && n.props.children === 'Polish pull requests')
  assert.equal(title.props.numberOfLines, 2)
  assert.ok(text(nodes).includes('2h'))
  // Line 2: repository and number, then author and stack place.
  assert.ok(text(nodes).includes('ramu #42'))
  assert.ok(text(nodes).includes('ana · Stack 2/2'))
  assert.ok(nodes.some((n) => n.type === 'CommentAvatar' && n.props.name === 'ana'))
  // Line 3: its one status, reviewers, threads, linked thread and the diff.
  assert.deepEqual(statusIn(nodes), ['Checks failed'])
  assert.ok(
    nodes.some((n) => n.type?.name === 'ReviewerFace' && n.props.login === 'bo' && n.props.state === 'approved'),
  )
  assert.ok(nodes.some((n) => n.type === 'MessageSquare'))
  assert.ok(nodes.some((n) => n.type === 'MessagesSquare'))
  assert.ok(text(nodes).includes('+120') && text(nodes).includes('−45'))
  // Colour sits on the lead mark and the badge, not on the title.
  assert.equal(title.props.tone, undefined)
  assert.equal(nodes.find((n) => n.type === 'PullRequestGlyph').props.color, 'bad')
})

test('PullRequestListRow leaves out the status its section heading already says', () => {
  const ready = {
    ...entry,
    stage: 'ready',
    pr: { ...entry.pr, checks: 'success', reviewDecision: 'approved', openThreads: 0 },
  }
  assert.deepEqual(statusIn(flat(draw({ row: ready }))), ['Ready to merge'])
  assert.deepEqual(statusIn(flat(draw({ row: ready, section: 'ready' }))), [])
})

test('PullRequestListRow hides a fact whose data is missing or switched off', () => {
  const bare = flat(
    draw({
      row: {
        ...entry,
        threads: [],
        stage: 'review-required',
        pr: {
          ...entry.pr,
          openThreads: null,
          additions: undefined,
          deletions: undefined,
          approvedBy: undefined,
          checks: null,
          reviewDecision: null,
          author: null,
        },
      },
    }),
  )
  for (const type of ['MessageSquare', 'MessagesSquare', 'CommentAvatar'])
    assert.ok(!bare.some((n) => n.type === type), type)
  assert.ok(!bare.some((n) => n.type?.name === 'ReviewerFace'))
  assert.ok(!text(bare).some((t) => /^\+\d+$/.test(t)))
  const quiet = flat(draw({ showAuthor: false, showDiffSize: false }))
  assert.ok(!quiet.some((n) => n.type === 'CommentAvatar' && n.props.name === 'ana'))
  assert.ok(!text(quiet).includes('+120'))
})

test('PullRequestListRow says a conflict in its badge and shows the age that counts', () => {
  const conflict = flat(draw({ row: { ...entry, pr: { ...entry.pr, mergeable: 'conflicts' } } }))
  assert.deepEqual(statusIn(conflict), ['Has conflicts'])
  const replied = flat(
    draw({
      row: {
        ...entry,
        stage: 'review-required',
        pr: {
          ...entry.pr,
          group: 'review',
          viewerReview: { verdict: 'comment', current: true, reviewedAt: 2000, latestReplyAt: 4500, replyCount: 3 },
        },
      },
    }),
  )
  assert.ok(text(replied).includes('5m'))
})

test("the loading skeleton keeps a row's three-line height and is hidden from screen readers", () => {
  const tree = loadRow().PullRequestRowSkeleton()
  assert.equal(tree.props.accessibilityElementsHidden, true)
  assert.equal(tree.props.style.minHeight, 60)
})

test('the pull request glyph draws its attention dot inside its own box, so no row can cut it', () => {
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
        'react/jsx-runtime': require('react/jsx-runtime'),
        'react-native': { View: 'View' },
        '@ramu/shared/pullRequests': pullRequests,
        '@ramu/shared/pullRequestState': pullRequestState,
        '../theme': { useTheme: () => ({ c: {} }) },
        './ui': { paletteTone: (tone) => tone },
      })[id] ?? {},
  })
  const state = pullRequestState.taskPullRequestState({ state: 'open', draft: false, stage: 'checks-failing' })
  for (const size of [11, 15, 18]) {
    const tree = module.exports.PullRequestGlyph({
      pr: { state: 'open', draft: false },
      state,
      size,
    })
    const dot = flat(tree).find((node) => node.props?.style?.position === 'absolute')
    assert.ok(dot.props.style.right >= 0 && dot.props.style.bottom >= 0)
    assert.ok(dot.props.style.width < size && dot.props.style.height < size)
  }
})
