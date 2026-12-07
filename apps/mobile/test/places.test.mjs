import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WORK_TAB_LABELS, WORK_TABS, workHref, workTabOf, workTabsShown } from '../src/runtime/places.ts'
import { pushHref, pushTarget } from '../src/runtime/pushTarget.ts'

test('Work has the desktop’s tabs in its order: Threads, Routines, Issues, Pull requests and Artifacts', () => {
  assert.deepEqual([...WORK_TABS], ['work', 'routines', 'issues', 'pulls', 'artifacts'])
  assert.deepEqual(
    WORK_TABS.map((tab) => WORK_TAB_LABELS[tab]),
    ['Threads', 'Routines', 'Issues', 'Pull requests', 'Artifacts'],
  )
})

test('the Issues segment is there only once a tracker is connected', () => {
  assert.deepEqual(workTabsShown(false, 'work'), ['work', 'routines', 'pulls', 'artifacts'])
  assert.deepEqual(workTabsShown(true, 'routines'), ['work', 'routines', 'issues', 'pulls', 'artifacts'])
  // A link that opened Issues keeps its segment while it is on screen.
  assert.ok(workTabsShown(false, 'issues').includes('issues'))
})

test('a link names a Work tab, and anything else opens Threads', () => {
  assert.equal(workTabOf('routines'), 'routines')
  assert.equal(workTabOf('pulls'), 'pulls')
  assert.equal(workTabOf('issues'), 'issues')
  for (const other of [undefined, '', 'settings', 42, ['pulls']]) assert.equal(workTabOf(other), 'work')
})

test('Threads is Work’s own page, and the other tabs carry their name and any narrowing', () => {
  assert.deepEqual(workHref('work'), { pathname: '/work', params: {} })
  assert.deepEqual(workHref('routines'), { pathname: '/work', params: { tab: 'routines' } })
  assert.deepEqual(workHref('pulls', { computer: 'a', repo: 'r' }), {
    pathname: '/work',
    params: { computer: 'a', repo: 'r', tab: 'pulls' },
  })
})

test('a notification opens the new place for what it is about', () => {
  const hosts = ['a']
  const open = (data) => pushHref(pushTarget(data, hosts))
  // A routine's run that could not start opens Work → Routines.
  assert.deepEqual(open({ computerId: 'a', kind: 'scheduled', target: 'routines' }), {
    pathname: '/work',
    params: { tab: 'routines' },
  })
  // Merged notices and pull request alerts open Needs you.
  assert.deepEqual(open({ computerId: 'a', kind: 'check', target: 'needs-you' }), {
    pathname: '/needs-you',
    params: { tab: 'brief' },
  })
  assert.deepEqual(open({ computerId: 'a', kind: 'artifacts', target: 'artifact', artifactId: 'page-1' }), {
    pathname: '/artifact/[computer]/[id]',
    params: { computer: 'a', id: 'page-1' },
  })
  // A push about one thread still opens that thread.
  assert.deepEqual(pushTarget({ computerId: 'a', taskId: 't1' }, hosts), {
    kind: 'thread',
    computerId: 'a',
    taskId: 't1',
  })
})
