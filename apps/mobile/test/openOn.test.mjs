import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isStartPath, openOnOf, placeToOpen } from '../src/runtime/openOn.ts'

test('the app opens on the threads unless the person chose where they left off', () => {
  assert.equal(openOnOf(undefined), 'threads')
  assert.equal(openOnOf(''), 'threads')
  assert.equal(openOnOf('ramu'), 'threads')
  assert.equal(openOnOf('last'), 'last')
  assert.ok(isStartPath('/') && isStartPath('/work'))
  assert.ok(!isStartPath('/needs-you'))
})

test('a saved place from when the app opened on Ramu’s chat stays on the threads', () => {
  const open = (saved, path = '/') => placeToOpen({ openOn: 'last', saved, path, hosts: 1 })
  assert.equal(open('/'), null)
  assert.equal(open('/work'), null)
  assert.equal(open('/topic/abc'), null)
  assert.equal(open('/needs-you', '/work'), '/needs-you')
  assert.equal(open('/chat/h:t1'), '/chat/h:t1')
  assert.equal(open('/chat/h:t1', '/pair'), null, 'a link that opened another screen wins')
  assert.equal(placeToOpen({ openOn: 'threads', saved: '/needs-you', path: '/', hosts: 1 }), null)
})

test('each tab and Settings come back, and a place saved under More’s older routes still does', () => {
  const open = (saved) => placeToOpen({ openOn: 'last', saved, path: '/', hosts: 1 })
  for (const place of ['/pulls', '/issues', '/settings', '/more', '/more/routines', '/more/pulls', '/more/settings'])
    assert.equal(open(place), place)
  assert.equal(open('/settings/appearance'), null)
})
