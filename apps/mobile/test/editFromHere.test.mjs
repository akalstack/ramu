import { test } from 'node:test'
import assert from 'node:assert/strict'
import { editFromHere } from '../src/runtime/editFromHere.ts'

const preview = {
  token: 'undo-1',
  files: [
    { fileId: 'a', path: 'a.ts', status: 'ready' },
    { fileId: 'b', path: 'b.ts', status: 'changed-since' },
  ],
}
const run = async (answer, { writable = true, previewMs = 0, failPreview = false } = {}) => {
  const calls = []
  let offered
  const invoke = async (method, ...args) => {
    calls.push([method, ...args])
    if (method !== 'reviews.chatUndoPreview') return
    await new Promise((resolve) => setTimeout(resolve, previewMs))
    if (failPreview) throw new Error('No review')
    return preview
  }
  const result = await editFromHere({
    invoke,
    sessionId: 's',
    seq: 7,
    confirm: async (revertable) => {
      offered = revertable
      return answer
    },
    stillWritable: () => writable,
    rewind: async (work) => void (await work()),
  })
  return { result, calls: calls.map((call) => call[0]), offered, all: calls }
}

test('Changing a message offers to revert only the files that can be put back', async () => {
  assert.equal((await run(null)).offered, 1)
})

test('cancelling leaves the thread and files as they are', async () => {
  const { result, calls } = await run(null)
  assert.equal(result, 'cancelled')
  assert.deepEqual(calls, ['reviews.chatUndoPreview'])
})

test('Changing a message rewinds the thread to before the message, keeping files', async () => {
  const { result, all } = await run('keep')
  assert.equal(result, 'rewound')
  assert.deepEqual(all.at(-1), ['agent.rewind', 's', 7])
  assert.ok(!all.some((call) => call[0] === 'reviews.chatUndoApply'))
})

test('reverting puts back the ready files first, then rewinds', async () => {
  const { result, all } = await run('revert')
  assert.equal(result, 'rewound')
  assert.deepEqual(all.slice(1), [
    ['reviews.chatUndoApply', 'undo-1', ['a']],
    ['agent.rewind', 's', 7],
  ])
})

test('a device that became view-only while asked changes nothing', async () => {
  const { result, calls } = await run('revert', { writable: false })
  assert.equal(result, 'cancelled')
  assert.deepEqual(calls, ['reviews.chatUndoPreview'])
})

test('a host slow to say what can be undone does not hold the question', async () => {
  const from = performance.now()
  let asked
  await editFromHere({
    invoke: () => new Promise(() => {}),
    sessionId: 's',
    seq: 7,
    confirm: async (revertable) => {
      asked = { revertable, after: performance.now() - from }
      return null
    },
    stillWritable: () => true,
    rewind: async () => {},
  })
  assert.equal(asked.revertable, null)
  assert.ok(asked.after < 400, `asked after ${asked.after.toFixed(0)} ms`)
})

test('undoing files chosen before the host listed them waits for the list, then rewinds', async () => {
  const { offered, all } = await run('revert', { previewMs: 300 })
  assert.equal(offered, null)
  assert.deepEqual(all.slice(1), [
    ['reviews.chatUndoApply', 'undo-1', ['a']],
    ['agent.rewind', 's', 7],
  ])
})

test('files that could not be listed leave the thread as it is when the person asked to undo them', async () => {
  await assert.rejects(run('revert', { previewMs: 300, failPreview: true }), /No review/)
})
