import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { screenMenu } = appModule('runtime/screenMenu')

const thread = {
  viewOnly: false,
  project: false,
  filesButton: false,
  threadsButton: false,
  started: true,
  onHost: true,
  fork: false,
  ownCheckout: true,
  otherHosts: true,
}
const rows = (facts) =>
  Object.fromEntries(screenMenu({ ...thread, ...facts }).map(({ group, actions }) => [group, [...actions]]))

test('a thread has its daily rows first, then Continue and the agent’s tools', () => {
  assert.deepEqual(
    screenMenu(thread).map(({ group }) => group),
    ['here', 'continue', 'tools'],
  )
  assert.deepEqual(rows({}), {
    here: ['find', 'files', 'terminal', 'usage', 'tool-calls'],
    continue: ['continue', 'continue-worktree', 'continue-host'],
    tools: ['browser', 'computer', 'device', 'mcp', 'aside'],
  })
})

test('a project repeats neither the folder button nor the Threads button of its header', () => {
  const project = { project: true, filesButton: true, ownCheckout: false }
  assert.deepEqual(rows({ ...project, threadsButton: true }).here, ['find', 'terminal', 'usage', 'tool-calls'])
  assert.deepEqual(rows(project).here, ['find', 'threads', 'terminal', 'usage', 'tool-calls'])
})

test('a fork merges back from Continue, once its agent has begun', () => {
  assert.equal(rows({ fork: true }).continue.at(-1), 'merge-back')
  assert.deepEqual(rows({ fork: true, started: false }).continue, ['continue-host'])
})

test('a view-only device is offered only what its host lets it read', () => {
  assert.deepEqual(rows({ viewOnly: true, fork: true }), {
    here: ['find', 'usage', 'tool-calls'],
    tools: ['mcp', 'aside'],
  })
})

test('a thread that has not begun has no empty submenu', () => {
  const groups = screenMenu({ ...thread, viewOnly: true, started: false })
  assert.deepEqual(
    groups.map(({ group }) => group),
    ['here'],
  )
})
