import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MORE_PAGES, workHref, workSegmentOf, workSegmentsShown, workTabOf } from '../src/runtime/places.ts'
import { pushHref, pushTarget } from '../src/runtime/pushTarget.ts'

test('Work keeps Threads and Hosts, and Issues once a tracker is connected; the rest is under More', () => {
  assert.deepEqual(workSegmentsShown(false, 'work'), ['work', 'hosts'])
  assert.deepEqual(workSegmentsShown(true, 'hosts'), ['work', 'hosts', 'issues'])
  // A link that opened Issues keeps its segment while it is on screen.
  assert.deepEqual(workSegmentsShown(false, 'issues'), ['work', 'hosts', 'issues'])
  assert.deepEqual(['hosts', 'issues', 'pulls', undefined].map(workSegmentOf), ['hosts', 'issues', 'work', 'work'])
  assert.deepEqual(
    MORE_PAGES.map((page) => [page.label, page.pathname]),
    [
      ['Settings', '/more/settings'],
      ['Pull requests', '/more/pulls'],
      ['Routines', '/more/routines'],
      ['Artifacts', '/more/docs'],
    ],
  )
})

test('a link names a Work tab, and anything else opens Threads', () => {
  assert.equal(workTabOf('routines'), 'routines')
  assert.equal(workTabOf('pulls'), 'pulls')
  assert.equal(workTabOf('issues'), 'issues')
  for (const other of [undefined, '', 'settings', 42, ['pulls']]) assert.equal(workTabOf(other), 'work')
})

test('Threads is Work’s own page, and a link to a page that moved under More lands there with its narrowing', () => {
  assert.deepEqual(workHref('work'), { pathname: '/work', params: {} })
  assert.deepEqual(workHref('issues'), { pathname: '/work', params: { tab: 'issues' } })
  assert.deepEqual(workHref('routines'), { pathname: '/more/routines', params: {} })
  assert.deepEqual(workHref('artifacts'), { pathname: '/more/docs', params: {} })
  assert.deepEqual(workHref('pulls', { computer: 'a', repo: 'r' }), {
    pathname: '/more/pulls',
    params: { computer: 'a', repo: 'r' },
  })
})

test('a notification opens the new place for what it is about', () => {
  const hosts = ['a']
  const open = (data) => pushHref(pushTarget(data, hosts))
  // A routine's run that could not start opens More → Routines.
  assert.deepEqual(open({ computerId: 'a', kind: 'scheduled', target: 'routines' }), {
    pathname: '/more/routines',
    params: {},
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
