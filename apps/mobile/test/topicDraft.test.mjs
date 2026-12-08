import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startDraftTopic } from '../src/runtime/topicDraft.ts'

const host = (overrides = {}) => {
  const calls = []
  return {
    calls,
    topics: async () => [{ title: 'New topic' }],
    create: async (title) => {
      calls.push(['create', title])
      return { id: 'topic-1', taskId: 'task-1', title }
    },
    sessions: async (taskId) => {
      calls.push(['sessions', taskId])
      return [
        { id: 'child', parentId: 'main' },
        { id: 'main', parentId: null },
      ]
    },
    submit: async (sessionId, text) => calls.push(['submit', sessionId, text]),
    ...overrides,
  }
}

test('the first message makes the topic, named as New topic names one, and goes to its own chat', async () => {
  const draft = host()
  const result = await startDraftTopic(draft, 'Plan the launch')
  assert.equal(result.sent, true)
  assert.equal(result.topic.id, 'topic-1')
  assert.deepEqual(draft.calls, [
    ['create', 'New topic 2'],
    ['sessions', 'task-1'],
    ['submit', 'main', 'Plan the launch'],
  ])
})

test('a topic made whose message did not go out says so, so the words are kept', async () => {
  const result = await startDraftTopic(host({ sessions: async () => [] }), 'Hello')
  assert.equal(result.sent, false)
  assert.equal(result.topic.id, 'topic-1')
  assert.match(String(result.error), /did not start/)
})

test('a topic that could not be made throws, and nothing is sent', async () => {
  const draft = host({
    create: async () => {
      throw new Error('offline')
    },
  })
  await assert.rejects(startDraftTopic(draft, 'Hello'), /offline/)
  assert.ok(!draft.calls.some(([kind]) => kind === 'submit'))
})
