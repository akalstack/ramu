import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { screenMenu } = appModule('runtime/screenMenu')

const thread = {
  viewOnly: false,
  project: false,
  header: new Set(['changes']),
  started: true,
  onHost: true,
  mayBrowse: true,
  has: new Set(),
  fork: false,
  ownCheckout: true,
  otherHosts: true,
}
const project = { project: true, header: new Set(['files', 'threads']), ownCheckout: false }
const SCREENS = ['browser', 'computer', 'device', 'aside']
const rows = (facts) =>
  Object.fromEntries(screenMenu({ ...thread, ...facts }).map(({ group, sections }) => [group, sections]))

test('a thread has its daily rows first, then Open in the desktop’s sections, then Continue', () => {
  assert.deepEqual(
    screenMenu(thread).map(({ group }) => group),
    ['here', 'open', 'continue'],
  )
  assert.deepEqual(rows({}), {
    here: [['find', 'files', 'terminal', 'usage', 'tool-calls']],
    open: [['sources'], SCREENS],
    continue: [['continue', 'continue-worktree', 'continue-host']],
  })
  assert.deepEqual(rows({ has: new Set(['routines', 'pulls', 'agents', 'outputs']) }).open, [
    ['pulls', 'outputs', 'agents', 'routines', 'sources'],
    SCREENS,
  ])
})

test('a place with a button in the header is not in the menu, and one without it is', () => {
  assert.deepEqual(rows(project).here, [['find', 'terminal', 'usage', 'tool-calls']])
  assert.deepEqual(rows(project).open, [['changes', 'sources'], SCREENS])
  assert.deepEqual(rows({ ...project, header: new Set(['files']) }).open[0], ['threads', 'changes', 'sources'])
})

test('a fork merges back from Continue, once its agent has begun', () => {
  assert.equal(rows({ fork: true }).continue[0].at(-1), 'merge-back')
  assert.deepEqual(rows({ fork: true, started: false }).continue, [['continue-host']])
})

test('a view-only device is offered only what its host lets it read', () => {
  assert.deepEqual(rows({ viewOnly: true, fork: true, has: new Set(['pulls']) }), {
    here: [['find', 'usage', 'tool-calls']],
    open: [['pulls', 'sources'], ['aside']],
  })
})

test('a thread that has not begun has no empty submenu or section', () => {
  assert.deepEqual(Object.keys(rows({ viewOnly: true, started: false })), ['here'])
  assert.deepEqual(rows({ started: false }).open, [['browser']])
})

test('Browser leaves Open only where the host refuses it to this phone', () => {
  assert.equal(rows({}).open.flat().includes('browser'), true)
  assert.equal(rows(project).open.flat().includes('browser'), true)
  assert.equal(rows({ mayBrowse: false }).open.flat().includes('browser'), false)
  assert.equal(rows({ mayBrowse: false }).open.flat().includes('computer'), true)
  assert.equal((rows({ viewOnly: true }).open ?? []).flat().includes('browser'), false)
})
