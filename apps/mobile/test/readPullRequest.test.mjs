import assert from 'node:assert/strict'
import test from 'node:test'
import { pullRequestOpening } from '@ramu/shared/pullRequestOpening'
import { readPullRequest, UNREAD } from '../src/runtime/readPullRequest.ts'

const url = 'https://github.com/o/r/pull/7'
const pr = (state = 'open', at = url) => ({ url: at, number: 7, title: 'Change', state })
const list = (...pullRequests) => ({ availability: 'ready', viewer: 'me', pullRequests })
const later = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => ([resolve, reject] = [yes, no]))
  return { promise, resolve, reject }
}
/** The screen's own state, as answers arrive. */
const screen = (known) => {
  const state = { pr: known, one: UNREAD, list: null }
  return {
    state,
    kind: () => pullRequestOpening(state.pr, state.one).kind,
    answer: (next) => {
      if (next.pr) state.pr = next.pr
      if (next.list) state.list = next.list
      if (pullRequestOpening(undefined, next.one).kind === 'missing') state.pr = undefined
      state.one = next.one
    },
  }
}
const settle = () => new Promise(setImmediate)

test('a pull request no list has is read by its link, and shows before a slow list', async () => {
  const at = screen()
  const slow = later()
  const alone = later()
  const done = readPullRequest(
    url,
    false,
    () => slow.promise,
    () => alone.promise,
    at.answer,
  )
  await settle()
  assert.equal(at.kind(), 'loading')
  alone.resolve(list(pr('merged')))
  await settle()
  assert.equal(at.kind(), 'shown')
  slow.resolve(list(pr('open', 'https://github.com/o/r/pull/8')))
  assert.equal((await done).state, 'merged')
  assert.equal(at.kind(), 'shown')
})

test('one merged between two reads stays shown until its own answer has it', async () => {
  const at = screen(pr())
  const alone = later()
  const done = readPullRequest(
    url,
    true,
    async () => list(),
    () => alone.promise,
    at.answer,
  )
  await settle()
  assert.equal(at.kind(), 'shown')
  alone.resolve(list(pr('merged')))
  await done
  assert.equal(at.state.pr.state, 'merged')
})

test('a link that does not exist is only not found once the service said so', async () => {
  const at = screen()
  const alone = later()
  const done = readPullRequest(
    url,
    false,
    async () => list(),
    () => alone.promise,
    at.answer,
  )
  await settle()
  assert.equal(at.kind(), 'loading')
  alone.resolve(list())
  assert.equal(await done, undefined)
  assert.equal(at.kind(), 'missing')
})

test('a failed read says why, and waits for the list that may still have it', async () => {
  const at = screen()
  const slow = later()
  const failing = async () => {
    throw new Error('HTTP 404')
  }
  const done = readPullRequest(url, false, () => slow.promise, failing, at.answer)
  await settle()
  assert.equal(at.kind(), 'loading')
  slow.resolve(list(pr()))
  await done
  assert.equal(at.kind(), 'shown')

  const refused = screen()
  assert.equal(await readPullRequest(url, false, async () => list(), failing, refused.answer), null)
  assert.equal(refused.kind(), 'failed')
})

test('a refresh that fails keeps what is shown', async () => {
  const at = screen(pr())
  let asked = 0
  const failing = async () => {
    asked++
    throw new Error('HTTP 502')
  }
  assert.equal(await readPullRequest(url, true, failing, failing, at.answer), null)
  assert.equal(at.kind(), 'shown')
  assert.equal(at.state.one.error.message, 'HTTP 502')
  assert.equal(asked, 1)
})
