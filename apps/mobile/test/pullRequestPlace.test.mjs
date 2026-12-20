import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pullRequestPlace } from '../src/runtime/pullRequestPlace.ts'

test('a pull request link opens where the host lists it', () => {
  const repositories = [
    { projectId: 'p1', repoId: 'r1', pullRequests: [{ url: 'https://github.com/a/b/pull/7' }] },
    { projectId: 'p2', repoId: 'r2', pullRequests: [{ url: 'https://github.com/a/c/pull/7' }] },
  ]
  assert.deepEqual(pullRequestPlace(repositories, 'a', 'https://github.com/a/c/pull/7/files'), {
    computer: 'a',
    project: 'p2',
    repoId: 'r2',
    url: 'https://github.com/a/c/pull/7',
  })
  assert.equal(pullRequestPlace(repositories, 'a', 'https://github.com/a/d/pull/1'), null)
  assert.equal(pullRequestPlace(null, 'a', 'https://github.com/a/b/pull/7'), null)
  assert.equal(pullRequestPlace(repositories, 'a', 'https://example.com/'), null)
})
