import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { startChat } = appModule('runtime/startChat')
const { choiceSettings, draftChoice } = appModule('runtime/modelPick')

const model = { provider: 'codex', model: 'gpt', effort: 'high', settings: { access: 'ask' } }

const fakeStore = (calls, fail) => {
  const record =
    (name, result) =>
    async (...args) => {
      calls.push([name, ...args])
      if (fail === name) throw new Error(`${name} failed`)
      return result
    }
  const store = {
    invoke: (host, method, ...args) => record(method, { taskId: 'task' })(host, ...args),
    refresh: record('refresh'),
    resolveChat: (host, taskId) => `${host}:${taskId}`,
    setModel: record('setModel'),
    send: record('send'),
  }
  return () => store
}

test('the chat is made and then gets its first message, on the model picked', async () => {
  const calls = []
  const id = await startChat(fakeStore(calls), 'a', { text: 'Hello', attachments: ['file'], context: [], model })
  assert.equal(id, 'a:task')
  assert.deepEqual(calls, [
    ['chats.start', 'a'],
    ['refresh', 'a', true],
    ['setModel', 'a:task', 'codex', 'gpt', 'high', { access: 'ask' }],
    ['send', 'a:task', 'Hello', 'send', ['file'], [], model],
  ])
})

test('the repositories and folders picked are set before the first message', async () => {
  const calls = []
  const works = [{ kind: 'folder', path: '/notes' }]
  await startChat(fakeStore(calls), 'a', { text: 'Hello', works, model })
  assert.deepEqual(
    calls.map(([name]) => name),
    ['chats.start', 'chats.setContext', 'refresh', 'setModel', 'send'],
  )
  assert.deepEqual(calls[1], ['chats.setContext', 'a', 'task', works])
})

test('a chat whose first message could not be taken is deleted again, so no empty chat stays', async () => {
  const calls = []
  await assert.rejects(startChat(fakeStore(calls, 'send'), 'a', { text: 'Hello', model }), /send failed/)
  assert.deepEqual(
    calls.filter(([name]) => name === 'tasks.delete'),
    [['tasks.delete', 'a', 'task', false]],
  )
})

test('a chat that could not be made leaves nothing to delete', async () => {
  const calls = []
  await assert.rejects(startChat(fakeStore(calls, 'chats.start'), 'a', { text: 'Hello', model }), /chats.start failed/)
  assert.deepEqual(calls, [['chats.start', 'a']])
})

test('picking another provider drops the login and speed of the old one', () => {
  const settings = {
    provider: 'claude-code',
    model: 'opus',
    effort: null,
    access: 'full',
    autoFallback: true,
    serviceTier: 'fast',
    accountId: 'work',
  }
  assert.equal(draftChoice(settings).settings.accountId, 'work')
  const next = choiceSettings(settings, { provider: 'codex', model: 'gpt', effort: '' })
  assert.equal(next.accountId, undefined)
  assert.equal(next.serviceTier, 'standard')
  assert.equal(next.effort, null)
})
