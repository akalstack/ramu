import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nameToSave, suggestName } from '../src/runtime/renameDraft.ts'

test('Save stores the trimmed field, and nothing while it is empty, unchanged or too long', () => {
  assert.equal(nameToSave('  New name ', 'Old'), 'New name')
  assert.equal(nameToSave('   ', 'Old'), null)
  assert.equal(nameToSave('Old ', 'Old'), null)
  assert.equal(nameToSave('x'.repeat(201), 'Old'), null)
  assert.equal(nameToSave('x'.repeat(60), 'Old', 60), 'x'.repeat(60))
})

function host(answer) {
  const calls = []
  const call =
    (method) =>
    async (...args) => (calls.push([method, ...args]), answer(method))
  return {
    calls,
    api: { suggest: call('suggest'), generate: call('generate'), rename: call('rename') },
  }
}

test('an empty name can be saved where it restores a default', () => {
  assert.equal(nameToSave('  ', 'Work', 80, true), '')
  assert.equal(nameToSave('', '', 80, true), null)
})

test('a suggestion from a current host stores nothing and leaves nothing to undo', async () => {
  const { calls, api } = host(() => ({ title: 'Fix retries' }))
  assert.deepEqual(await suggestName(api, 'Old'), { title: 'Fix retries' })
  assert.deepEqual(calls, [['suggest']])
})

test('an older host stores its suggestion, so Cancel puts the earlier title back', async () => {
  const { calls, api } = host((method) => {
    if (method === 'suggest') throw new Error('Unknown method tasks.suggestTitle')
    return { title: 'Fix retries' }
  })
  const got = await suggestName(api, 'Old')
  assert.equal(got.title, 'Fix retries')
  await got.undo()
  assert.deepEqual(calls, [['suggest'], ['generate'], ['rename', 'Old']])
})

test('a failed suggestion is an error, not a silent fallback that stores a name', async () => {
  const { calls, api } = host(() => {
    throw new Error('Could not generate a useful title. Try again.')
  })
  await assert.rejects(suggestName(api, 'Old'), /useful title/)
  assert.deepEqual(calls, [['suggest']])
})
