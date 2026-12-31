import assert from 'node:assert/strict'
import test from 'node:test'
import { appModule } from './tsModule.mjs'

const { listsWithReads, readRows } = appModule('runtime/readRows')
const pr = { url: 'https://bitbucket.org/ws/api/pull-requests/9', group: 'mine', requestedReviewers: [] }
const lists = [{ repoId: 'api', viewer: 'me', pullRequests: [pr] }]

test('a list read before a pull request’s own screen says what that screen read', () => {
  readRows.add({ host: 'mac', pr: { ...pr, requestedReviewers: ['noah'] }, viewer: 'me', at: 20 })
  const asked = (host, listedAt) =>
    listsWithReads(lists, readRows.all(), host, listedAt)[0].pullRequests[0].requestedReviewers
  assert.deepEqual(asked('mac', 10), ['noah'])
  // A list read later knows better, and another host's list is its own.
  assert.deepEqual(asked('mac', 30), [])
  assert.deepEqual(asked('studio', 10), [])
})
