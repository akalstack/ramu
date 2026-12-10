import { test } from 'node:test'
import assert from 'node:assert/strict'
import { replyDraftChange, reviewDraftChange } from '../src/runtime/reviewDraftEdits.ts'

const drafts = [{ threadId: 't1', outcome: 'fixed', reply: 'Done in abc', commit: 'abc' }]

test('a reply edit is kept on the host only when it differs from the draft the host holds', () => {
  assert.equal(replyDraftChange(drafts, 't1', { outcome: 'fixed', reply: 'Done in abc' }), null)
  assert.equal(replyDraftChange(drafts, 'missing', { outcome: 'fixed', reply: 'x' }), null)
  assert.deepEqual(replyDraftChange(drafts, 't1', { outcome: 'question', reply: 'Why?' }), {
    kind: 'replies',
    edits: [{ threadId: 't1', outcome: 'question', reply: 'Why?' }],
  })
})

test('a review edit sends its verdict, summary and the comments still in it, without their file positions', () => {
  assert.deepEqual(reviewDraftChange('approve', 'Looks good', [{ id: 'c1', body: 'Nit', path: 'a.ts', line: 3 }]), {
    kind: 'review',
    verdict: 'approve',
    body: 'Looks good',
    comments: [{ id: 'c1', body: 'Nit' }],
  })
})
