import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as brands from '../../../packages/shared/src/brands.ts'
import * as pullRequests from '../../../packages/shared/src/pullRequests.ts'
import {
  PHONE_PULL_REQUEST_FILTERS,
  checksAside,
  diffCount,
  hiddenAccess,
  offlineHosts,
  pullRequestRepoLabel,
  pullRequestRowStage,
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

test('a row adds its checks only when its stage is about something else', () => {
  assert.equal(checksAside({ stage: 'checks-failing', pr: { checks: 'failure' } }), false)
  assert.equal(checksAside({ stage: 'changes-requested', pr: { checks: 'failure' } }), true)
  assert.equal(checksAside({ stage: 'ready', pr: { checks: 'success' } }), false)
  assert.equal(pullRequestRepoLabel({ projectName: 'ai-brain', repoName: 'ai-brain-web' }), 'ai-brain / ai-brain-web')
  assert.equal(pullRequestRepoLabel({ projectName: 'hydra', repoName: 'hydra' }), 'hydra')
  assert.equal(PHONE_PULL_REQUEST_FILTERS[0], 'open')
  assert.equal(new Set(PHONE_PULL_REQUEST_FILTERS).size, 5)
})

const row = (id, group, stage = 'review-required', extra = {}) => ({
  id,
  stage,
  pr: { state: 'open', group, ...extra },
})

test('row stage matches the desktop StageWord wording, colour and running indicator', () => {
  assert.deepEqual(pullRequestRowStage(row(1, 'review')), {
    label: 'Review requested',
    tone: 'need',
    running: false,
  })
  assert.deepEqual(pullRequestRowStage(row(1, 'review', 'review-required', { viewerReview: { current: true } })), {
    label: 'You reviewed',
    tone: 'text2',
    running: false,
  })
  assert.deepEqual(
    pullRequestRowStage(row(1, 'review', 'review-required', { viewerReview: { current: true, reviewedAt: 1000 } })),
    {
      label: 'Waiting on author',
      tone: 'text2',
      running: false,
    },
  )
  assert.deepEqual(
    pullRequestRowStage(
      row(1, 'review', 'review-required', {
        viewerReview: { current: false, reviewedAt: 1000, latestCommitAt: 2000 },
      }),
    ),
    {
      label: 'New commits since your review',
      tone: 'need',
      running: false,
    },
  )
  assert.deepEqual(
    pullRequestRowStage(
      row(1, 'review', 'review-required', {
        viewerReview: { current: true, reviewedAt: 1000, latestReplyAt: 2000, replyCount: 2 },
      }),
    ),
    {
      label: '{0} new replies',
      values: { 0: 2 },
      tone: 'need',
      running: false,
    },
  )
  assert.deepEqual(
    pullRequestRowStage(
      row(1, 'review', 'review-required', {
        viewerReview: { current: true, reviewedAt: 1000, reRequestedAt: 3000 },
      }),
    ),
    {
      label: 'Re-review requested',
      tone: 'need',
      running: false,
    },
  )
  assert.deepEqual(pullRequestRowStage(row(1, 'mine', 'checks-failing')), {
    label: 'Checks failing',
    tone: 'bad',
    running: false,
  })
  assert.deepEqual(pullRequestRowStage(row(1, 'mine', 'changes-requested')), {
    label: 'Changes requested',
    tone: 'need',
    running: false,
  })
  assert.deepEqual(pullRequestRowStage(row(1, 'other', 'checks-failing')), {
    label: 'Checks failing',
    tone: 'text2',
    running: false,
  })
  assert.deepEqual(pullRequestRowStage(row(1, 'mine', 'checks-pending')), {
    label: 'Checks running',
    tone: 'text2',
    running: true,
  })
  assert.deepEqual(pullRequestRowStage(row(1, 'other', 'draft')), {
    label: 'Draft',
    tone: 'text2',
    running: false,
  })
  assert.deepEqual(pullRequestRowStage(row(1, 'mine', 'merged', { state: 'merged' })), {
    label: 'Merged',
    tone: 'accent',
    running: false,
  })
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
        'react-native': { View: 'View' },
        '@ramu/shared/brands': brands,
        '@ramu/shared/pullRequests': pullRequests,
        '../icons': { MessageSquare: 'MessageSquare', MessagesSquare: 'MessagesSquare' },
        '../theme': {
          ROW_FONT_LIMIT: 1.3,
          font: { caption: 12, control: 13, rowSecondary: 13.5 },
          useTheme: () => ({ c: { text3: 'text3' } }),
        },
        '../i18n': {
          ago: (at) => (at === 4500 ? '5m' : '2h'),
          useSay: () => (text, values) =>
            values ? text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? '')) : text,
        },
        './ui': { T: 'T' },
        './ListRow': { ListRow: 'ListRow' },
        './Logos': { BrandIcon: 'BrandIcon' },
        './PullRequestParts': { PullRequestGlyph: 'PullRequestGlyph' },
        './StatusGlyph': { StatusGlyph: 'StatusGlyph' },
        '../runtime/pullRequestList': {
          checksAside,
          diffCount,
          pullRequestRepoLabel,
          pullRequestRowStage,
        },
        'react/jsx-runtime': require('react/jsx-runtime'),
      })[id] ?? {},
  })
  return module.exports.PullRequestListRow
}

const flat = (node) =>
  !node || typeof node !== 'object'
    ? []
    : Array.isArray(node)
      ? node.flatMap(flat)
      : [node, ...flat(node.props?.children)]

test('PullRequestListRow places PR state and checks beside time on the first line, matching desktop', () => {
  const PullRequestListRow = loadRow()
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
      group: 'mine',
      updatedAt: 1000,
      additions: 120,
      deletions: 45,
    },
  }
  const tree = PullRequestListRow({
    row: entry,
    elsewhere: 0,
    onOpen() {},
    onMenu() {},
  })
  assert.equal(tree.type, 'ListRow')
  // Lead uses state shape without stage colour override, matching desktop PullRequestIcon.
  assert.equal(tree.props.lead.type, 'PullRequestGlyph')
  assert.equal(tree.props.lead.props.color, undefined)
  // State word, compact failing checks glyph and time sit together in meta on line 1.
  const metaNodes = flat(tree.props.meta)
  assert.ok(
    metaNodes.some((n) => n.type === 'T' && n.props.children === 'Changes requested' && n.props.tone === 'need'),
  )
  assert.ok(metaNodes.some((n) => n.type === 'StatusGlyph' && n.props.status === 'failed'))
  assert.ok(metaNodes.some((n) => n.type === 'T' && n.props.children === '2h'))
  // Line 2 holds forge icon, repo + ref + author, open threads count and linked thread mark.
  const detailNodes = flat(tree.props.detailRow)
  assert.ok(detailNodes.some((n) => n.type === 'BrandIcon'))
  assert.ok(detailNodes.some((n) => n.type === 'T' && n.props.children === 'ramu #42 · ana'))
  assert.ok(detailNodes.some((n) => n.type === 'MessageSquare'))
  assert.ok(detailNodes.some((n) => n.type === 'MessagesSquare'))
  // Diff size sits at the trailing end of line 2.
  const endNodes = flat(tree.props.end)
  assert.ok(endNodes.some((n) => n.type === 'T' && n.props.children === '+120'))
  assert.ok(endNodes.some((n) => n.type === 'T' && n.props.children === '−45'))

  // Hiding author and diff size via Customize removes them cleanly.
  const compact = PullRequestListRow({
    row: entry,
    elsewhere: 0,
    showAuthor: false,
    showDiffSize: false,
    onOpen() {},
    onMenu() {},
  })
  assert.ok(flat(compact.props.detailRow).some((n) => n.type === 'T' && n.props.children === 'ramu #42'))
  assert.equal(compact.props.end, undefined)

  // A reviewed PR with new replies shows the reply count label and the reply timestamp, not updatedAt.
  const withReplies = PullRequestListRow({
    row: {
      ...entry,
      stage: 'review-required',
      pr: {
        ...entry.pr,
        group: 'review',
        updatedAt: 1000,
        viewerReview: { verdict: 'comment', current: true, reviewedAt: 2000, latestReplyAt: 4500, replyCount: 3 },
      },
    },
    elsewhere: 0,
    onOpen() {},
    onMenu() {},
  })
  const replyMeta = flat(withReplies.props.meta)
  assert.ok(replyMeta.some((n) => n.type === 'T' && n.props.children === '3 new replies' && n.props.tone === 'need'))
  assert.ok(replyMeta.some((n) => n.type === 'T' && n.props.children === '5m'))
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
        '../theme': { useTheme: () => ({ c: {} }) },
        './ui': { paletteTone: (tone) => tone },
      })[id] ?? {},
  })
  for (const size of [11, 15, 18]) {
    const tree = module.exports.PullRequestGlyph({
      pr: { state: 'open', draft: false },
      stage: 'checks-failing',
      size,
    })
    const dot = flat(tree).find((node) => node.props?.style?.position === 'absolute')
    assert.ok(dot.props.style.right >= 0 && dot.props.style.bottom >= 0)
    assert.ok(dot.props.style.width < size && dot.props.style.height < size)
  }
})
