import { test } from 'node:test'
import assert from 'node:assert/strict'
import { projectMessage, threadMessage } from '@ramu/shared/ramuMentions'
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

test('@ in Ramu’s chat lists every paired host’s running threads and projects by the ids the host knows', () => {
  const { threads, projects: listed } = ramuMentionTargets(computers, projects, [
    chat('mac', 'chat', { kind: 'ramu-chat' }),
    chat('mac', 'Fix CI', { lastActiveAt: 2 }),
    chat('mac', 'Draft', { pending: true }),
    chat('mac', 'Done', { status: 'ready-for-review' }),
    chat('vps', 'Deploy', { projectId: 'vps:p2', lastActiveAt: 1, status: 'needs-input' }),
    chat('old', 'Gone'),
  ])
  assert.deepEqual(threads, [
    { host: 'mac', hostName: 'MacBook', taskId: 'Fix CI', title: 'Fix CI', projectName: 'web', online: true },
    { host: 'vps', hostName: 'Server', taskId: 'Deploy', title: 'Deploy', projectName: 'api', online: false },
  ])
  assert.deepEqual(listed, [
    { host: 'vps', hostName: 'Server', projectId: 'p2', name: 'api', online: false },
    { host: 'mac', hostName: 'MacBook', projectId: 'p1', name: 'web', online: true },
  ])
})

test('a message naming a picked project or thread is routed with the mention taken out', () => {
  const { threads, projects: listed } = ramuMentionTargets(computers, projects, [chat('mac', 'Fix CI')])
  assert.deepEqual(projectMessage('@"web" add a dark mode toggle', listed), {
    project: listed[1],
    text: 'add a dark mode toggle',
  })
  assert.deepEqual(threadMessage('also run the linter @"Fix CI"', threads), {
    thread: threads[0],
    text: 'also run the linter',
  })
  assert.equal(threadMessage('@"Fix CI" ', threads), null)
})

test('Start in a project opens the project list as a typed @ would, keeping what was typed', async () => {
  const { startProjectMention } = await import('@ramu/shared/ramuMentions')
  assert.deepEqual({ ...startProjectMention('') }, { text: '@', caret: 1 })
  assert.deepEqual({ ...startProjectMention('   ') }, { text: '@', caret: 1 })
  assert.deepEqual({ ...startProjectMention('fix the login page') }, { text: '@ fix the login page', caret: 1 })
  // A box that already starts with a mention is left alone, with the caret after its @.
  assert.deepEqual({ ...startProjectMention('@"web" fix it') }, { text: '@"web" fix it', caret: 1 })
})
