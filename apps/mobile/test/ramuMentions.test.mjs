import { test } from 'node:test'
import assert from 'node:assert/strict'
import { threadMessage } from '@ramu/shared/ramuMentions'
import { ramuMentionTargets } from '../src/runtime/ramuMentions.ts'

const computers = [
  { id: 'mac', name: 'MacBook', status: 'online' },
  { id: 'vps', name: 'Server', status: 'offline' },
  { id: 'old', name: 'Old Mac', status: 'revoked' },
]
const projects = [
  { id: 'mac:p1', name: 'web', computerId: 'mac' },
  { id: 'vps:p2', name: 'api', computerId: 'vps' },
  { id: 'old:p3', name: 'legacy', computerId: 'old' },
]
const chat = (computerId, taskId, extra = {}) => ({
  id: `${computerId}:${taskId}`,
  taskId,
  computerId,
  projectId: `${computerId}:p1`,
  title: taskId,
  status: 'running',
  lastActiveAt: 0,
  ...extra,
})

test('@ in Ramu’s chat lists every paired host’s running threads, never projects', () => {
  const targets = ramuMentionTargets(computers, projects, [
    chat('mac', 'chat', { kind: 'ramu-chat' }),
    chat('mac', 'Fix CI', { lastActiveAt: 2 }),
    chat('mac', 'Draft', { pending: true }),
    chat('mac', 'Done', { status: 'ready-for-review' }),
    chat('vps', 'Deploy', { projectId: 'vps:p2', lastActiveAt: 1, status: 'needs-input' }),
    chat('old', 'Gone'),
  ])
  assert.deepEqual(targets.threads, [
    { host: 'mac', hostName: 'MacBook', taskId: 'Fix CI', title: 'Fix CI', projectName: 'web', online: true },
    { host: 'vps', hostName: 'Server', taskId: 'Deploy', title: 'Deploy', projectName: 'api', online: false },
  ])
  assert.deepEqual(Object.keys(targets), ['threads'])
})

test('a message naming a picked thread is routed with the mention taken out', () => {
  const { threads } = ramuMentionTargets(computers, projects, [chat('mac', 'Fix CI')])
  assert.deepEqual(threadMessage('also run the linter @"Fix CI"', threads), {
    thread: threads[0],
    text: 'also run the linter',
  })
  assert.equal(threadMessage('@"Fix CI" ', threads), null)
})
