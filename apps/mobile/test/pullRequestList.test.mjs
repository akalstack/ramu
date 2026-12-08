import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PHONE_PULL_REQUEST_FILTERS,
  checksAside,
  diffCount,
  hiddenAccess,
  offlineHosts,
  pullRequestRepoLabel,
  pullRequestRowWord,
  pullRequestSections,
} from '../src/runtime/pullRequestList.ts'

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
})

const row = (id, group, stage = 'review-required', extra = {}) => ({
  id,
  stage,
  pr: { state: 'open', group, ...extra },
})

test('All open groups rows by whose move it is, keeping the list order and leaving empty groups out', () => {
  const rows = [row(1, 'mine'), row(2, 'other'), row(3, 'review'), row(4, 'mine')]
  assert.deepEqual(
    pullRequestSections(rows).map(({ section, rows }) => [section, rows.map((entry) => entry.id)]),
    [
      ['review', [3]],
      ['mine', [1, 4]],
      ['others', [2]],
    ],
  )
  assert.deepEqual(
    pullRequestSections([row(1, 'other')]).map((entry) => entry.section),
    ['others'],
  )
  assert.equal(PHONE_PULL_REQUEST_FILTERS[0], 'open')
  assert.equal(new Set(PHONE_PULL_REQUEST_FILTERS).size, 5)
})

test('a row leads with a review asked of you, else its stage in the stage colour', () => {
  assert.deepEqual(pullRequestRowWord(row(1, 'review')), { word: 'Review asked', tone: 'need' })
  assert.deepEqual(pullRequestRowWord(row(1, 'review', 'review-required', { viewerReview: { current: true } })), {
    word: 'You reviewed',
    tone: 'ok',
  })
  assert.deepEqual(pullRequestRowWord(row(1, 'mine', 'checks-failing')), { word: 'Checks failing', tone: 'bad' })
  assert.deepEqual(pullRequestRowWord(row(1, 'mine', 'changes-requested')), { word: 'Changes requested', tone: 'need' })
  assert.deepEqual(pullRequestRowWord(row(1, 'other', 'draft')), { word: 'Draft', tone: 'text2' })
})

test('a big diff reads in thousands, a small one in full', () => {
  assert.equal(diffCount(0), '0')
  assert.equal(diffCount(9999), '9999')
  assert.equal(diffCount(10_000), '10k')
  assert.equal(diffCount(41_600), '42k')
})
