import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { startChat } = appModule('runtime/startChat')

test('a project from an issue takes its title, sends its text to the agent and is linked to it', async () => {
  const calls = []
  const store = {
    invoke: async (host, method, ...args) => {
      calls.push([method, ...args])
      return { taskId: 'task' }
    },
    refresh: async () => {},
    resolveChat: (host, taskId) => `${host}:${taskId}`,
    setModel: async () => {},
    send: async (...args) => calls.push(['send', ...args.slice(0, 2)]),
  }
  const issue = { id: 'i4', tracker: 'github', key: 'a/b#4', url: 'https://x.test/4', title: 'Pump leaks' }
  await startChat(() => store, 'mac', {
    text: 'Fix the pump',
    model: { provider: 'codex' },
    issue: { row: { host: 'mac', projectId: null, issue }, typed: '', hidden: 'It drips.' },
  })
  assert.deepEqual(
    calls.map(([method]) => method),
    ['chats.start', 'tasks.rename', 'send', 'issues.attach'],
  )
  assert.deepEqual(calls[1], ['tasks.rename', 'task', 'Pump leaks'])
  assert.match(calls[2][2], /^Fix the pump\n\n<ramu-context>\nIt drips\./)
  assert.deepEqual(calls[3], [
    'issues.attach',
    'task',
    'i4',
    { url: 'https://x.test/4', key: 'a/b#4', tracker: 'github' },
  ])
})
