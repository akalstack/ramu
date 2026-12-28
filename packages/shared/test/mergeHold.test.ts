import { expect, it } from 'vitest'
import {
  MERGE_HOLD_REASONS,
  MERGE_HOLD_STEP_LABELS,
  MERGE_WAIT,
  MERGE_WITHOUT_REVIEW,
  mergeHoldNote,
  mergeHoldSteps,
  mergeNoteText,
  mergeWaitLabel,
  mergeWaitLead,
  mergeWithoutReviewAction,
  mergeWithoutReviewQuestion,
  missingReviewNote,
  offeredByMergeWait,
  REVIEW_REFUSED,
} from '../src/mergeWait'
import { indonesian as id } from '../src/locales/id'
import { pullRequestAsksPerson, pullRequestRowDetail } from '../src/pullRequests'
import type { MergeHold, MergeWait, TaskPullRequest } from '../src/types'

const worker = { taskId: 'w', title: 'Fix login' }
const checks = [
  { name: 'Tests (3 of 3)', url: 'https://ci/1' },
  { name: 'Lint', url: null },
]
const wait = (part: Partial<MergeWait> = {}): MergeWait => ({
  id: 'm',
  url: 'https://github.com/o/r/pull/7',
  state: 'waiting',
  method: 'squash',
  deleteBranch: true,
  note: { text: MERGE_WAIT.checks },
  ...part,
})

it('names the first failed check and counts the rest', () => {
  expect(mergeNoteText(mergeHoldNote({ reason: 'checks', checks: checks.slice(0, 1) }))).toBe('Tests (3 of 3) failed')
  expect(mergeNoteText(mergeHoldNote({ reason: 'checks', checks }))).toBe('Tests (3 of 3) and 1 more failed')
  expect(mergeNoteText(mergeHoldNote({ reason: 'behind' }))).toBe('It is behind its base branch')
})

it('offers the one step that fits, and none of its own while a thread is at it', () => {
  const steps = (hold: MergeHold) => mergeHoldSteps(hold)
  expect(steps({ reason: 'checks' })).toEqual({ main: 'fix', second: 'rerun' })
  expect(steps({ reason: 'checks', worker })).toEqual({ second: 'open-thread' })
  expect(steps({ reason: 'checks', others: true })).toEqual({ main: 'rerun' })
  expect(steps({ reason: 'no-result' })).toEqual({ main: 'rerun' })
  expect(steps({ reason: 'conflicts' })).toEqual({ main: 'resolve-conflicts' })
  expect(steps({ reason: 'conflicts', others: true })).toEqual({})
  expect(steps({ reason: 'behind' })).toEqual({ main: 'update-branch' })
  expect(steps({ reason: 'draft' })).toEqual({ main: 'mark-ready' })
  expect(steps({ reason: 'account' })).toEqual({ main: 'open-accounts' })
  expect(steps({ reason: 'moved', others: true })).toEqual({ main: 'merge-again' })
})

it('reads on hold, merging and merged in turn, never failed while it waits', () => {
  expect(mergeWaitLabel(wait()).text).toBe('Waiting for checks')
  expect(mergeWaitLabel(wait({ hold: { reason: 'checks' } }))).toEqual({ text: 'On hold', tone: 'warn' })
  expect(mergeWaitLabel(wait({ note: { text: MERGE_WAIT.service } })).text).toBe('Merging')
  expect(mergeWaitLabel(wait({ state: 'merged' }))).toEqual({ text: 'Merged', tone: 'good' })
  // One an earlier version stopped at a failed check.
  expect(mergeWaitLabel(wait({ state: 'failed', note: { text: MERGE_WAIT.failing } })).tone).toBe('bad')
})

it('leaves a page only the steps its held merge does not offer', () => {
  expect(offeredByMergeWait('merge', wait())).toBe(true)
  expect(offeredByMergeWait('fix-checks', wait())).toBe(false)
  expect(offeredByMergeWait('fix-checks', wait({ hold: { reason: 'checks' } }))).toBe(true)
  expect(offeredByMergeWait('review', wait({ hold: { reason: 'checks' } }))).toBe(false)
})

it('asks the person only while nobody works on what holds the merge', () => {
  const pr = (onHold?: TaskPullRequest['onHold']) => ({ number: 7, stage: 'conflicts' as const, onHold })
  expect(pullRequestAsksPerson(pr())).toBe(true)
  expect(pullRequestAsksPerson(pr({ reason: 'conflicts' }))).toBe(true)
  expect(pullRequestAsksPerson(pr({ reason: 'conflicts', worker }))).toBe(false)
  expect(pullRequestAsksPerson({ ...pr({ reason: 'checks' }), stage: 'checks-failing' })).toBe(true)
  expect(pullRequestRowDetail(pr({ reason: 'checks' }), (text) => text)).toBe('#7 · Merge on hold · Checks failed')
})

const missingReview = { from: ['noah'], base: 'main', head: 'abc1234' }

it('names a rule only where the service said there is one, and no longer waits for checks', () => {
  const said = (from: string[], required?: true) => mergeNoteText(missingReviewNote({ from, required }))
  expect(said(['noah'])).toBe('Waiting for a review from noah.')
  expect(said(['noah'], true)).toBe('The branch’s rules require a review. Waiting for noah.')
  expect(said([], true)).toBe('The branch’s rules require a review.')
  const held = wait({ missingReview, note: missingReviewNote(missingReview) })
  expect(mergeWaitLead(held)).toBe('Ramu merges once it is reviewed')
  expect(mergeWaitLabel(held).text).toBe('Waiting for review')
})

it('asks who has not reviewed and where it merges, then sends only the commit that was shown', () => {
  expect(mergeNoteText(mergeWithoutReviewQuestion(missingReview))).toBe(
    'noah hasn’t reviewed this. Merge into main anyway?',
  )
  expect(mergeWithoutReviewAction(missingReview, 'squash', true)).toEqual({
    kind: 'merge',
    method: 'squash',
    deleteBranch: true,
    head: 'abc1234',
    withoutReview: true,
  })
})

it('has every word of it in Indonesian', () => {
  const words = [
    ...Object.values(MERGE_WAIT),
    ...Object.values(REVIEW_REFUSED),
    ...Object.values(MERGE_HOLD_REASONS),
    ...Object.values(MERGE_HOLD_STEP_LABELS),
    'On hold',
    'Waiting for review',
    ...[wait(), wait({ missingReview }), wait({ note: { text: MERGE_WAIT.changes } })].flatMap((held) => [
      mergeWaitLead(held),
      mergeWaitLead({ ...held, by: 'service' }),
      mergeWaitLabel(held).text,
    ]),
    MERGE_WITHOUT_REVIEW,
    ...[[], ['noah'], ['noah', 'ana']].map((from) => mergeWithoutReviewQuestion({ from, base: 'main' }).text),
  ]
  expect(words.filter((word) => !(word in id))).toEqual([])
})
