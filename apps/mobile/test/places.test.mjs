import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MORE_PAGES, WORK_SEGMENTS, workHref, workSegmentOf, workTabOf } from '../src/runtime/places.ts'
import { pushHref, pushTarget } from '../src/runtime/pushTarget.ts'

test('Threads keeps its threads and the hosts; More keeps Routines and Artifacts', () => {
  assert.deepEqual(
    WORK_SEGMENTS.map((segment) => segment.label),
    ['Threads', 'Hosts'],
  )
  // Issues and Pull requests have their own tabs, so a segment naming them reads as the threads.
  assert.deepEqual(['hosts', 'issues', 'pulls', undefined].map(workSegmentOf), ['hosts', 'work', 'work', 'work'])
  assert.deepEqual(
    MORE_PAGES.map((page) => [page.label, page.pathname]),
    [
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

test('a link to one of the desktop’s Work pages lands on its tab, or under More, with its narrowing', () => {
  assert.deepEqual(workHref('work'), { pathname: '/work', params: {} })
  assert.deepEqual(workHref('issues'), { pathname: '/issues', params: {} })
  assert.deepEqual(workHref('routines'), { pathname: '/more/routines', params: {} })
  assert.deepEqual(workHref('artifacts'), { pathname: '/more/docs', params: {} })
  assert.deepEqual(workHref('pulls', { computer: 'a', repo: 'r' }), {
    pathname: '/pulls',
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
