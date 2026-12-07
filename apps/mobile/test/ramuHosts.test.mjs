import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  homeRoute,
  ramuChatHost,
  ramuChatRoute,
  ramuHostGroups,
  savedHostsOpen,
  withHostOpen,
} from '../src/runtime/ramuHosts.ts'

const host = (id, status = 'online') => ({ id, name: id.toUpperCase(), status })
const groups = (computers, { selected = 'a', needs = {}, saved = {} } = {}) =>
  ramuHostGroups({ computers, selected, needs: (id) => needs[id] ?? 0, saved })

test('one host is always open, as the list was before hosts were grouped', () => {
  assert.deepEqual(groups([host('a')]), [{ id: 'a', name: 'A', online: true, needs: 0, open: true }])
  assert.equal(groups([host('a', 'offline')], { saved: { a: false } })[0].open, true)
})

test('the selected host leads and is open; another opens only when something there needs the person', () => {
  const list = groups([host('c', 'offline'), host('b'), host('a'), host('d')], { selected: 'b', needs: { d: 2 } })
  assert.deepEqual(
    list.map((group) => [group.id, group.open, group.needs]),
    [
      ['b', true, 0],
      ['a', false, 0],
      ['d', true, 2],
      ['c', false, 0],
    ],
  )
})

test('the person’s choice wins, but a host that cannot be read stays closed', () => {
  const list = groups([host('a'), host('b'), host('c', 'offline')], {
    needs: { b: 1 },
    saved: { a: false, b: false, c: true },
  })
  assert.deepEqual(
    list.map((group) => [group.id, group.open]),
    [
      ['a', false],
      ['b', false],
      ['c', false],
    ],
  )
  assert.equal(list[1].needs, 1, 'a closed group still says what waits there')
})

test('revoked hosts are left out, and the first remaining host leads in place of a revoked selection', () => {
  const list = groups([host('a', 'revoked'), host('b'), host('c')])
  assert.deepEqual(
    list.map((group) => [group.id, group.open]),
    [
      ['b', true],
      ['c', false],
    ],
  )
  assert.deepEqual(groups([host('a', 'revoked')]), [])
  assert.equal(groups([host('a', 'revoked'), host('b')])[0].open, true)
})

test('open choices round-trip through drafts and survive a damaged value', () => {
  assert.deepEqual(savedHostsOpen(undefined), {})
  assert.deepEqual(savedHostsOpen('not json'), {})
  assert.deepEqual(savedHostsOpen('[true]'), {})
  assert.deepEqual(savedHostsOpen('{"a":true,"b":"yes"}'), { a: true })
  const saved = withHostOpen(withHostOpen(undefined, 'a', false), 'b', true)
  assert.deepEqual(savedHostsOpen(saved), { a: false, b: true })
  assert.deepEqual(savedHostsOpen(withHostOpen(saved, 'a', true)), { a: true, b: true })
})

test('another host’s chat opens on that host, not the selected one', () => {
  const computers = [host('a'), host('b')]
  const route = ramuChatRoute('topic-1', 'b')
  assert.deepEqual(route, { pathname: '/topic/[key]', params: { key: 'topic-1', host: 'b' } })
  assert.equal(ramuChatHost(route.params.host, computers, 'a'), 'b')
  // An older link without a host still opens on the selected one.
  assert.equal(ramuChatHost(undefined, computers, 'a'), 'a')
  assert.equal(ramuChatHost('', computers, 'a'), 'a')
  // A host that was unpaired meanwhile never falls back to another host's chat.
  assert.equal(ramuChatHost('gone', computers, 'a'), null)
  assert.equal(ramuChatHost(undefined, [], 'a'), null)
})

test('a thread from a notification or search opens as a thread, and a Ramu conversation as its chat', () => {
  const thread = { id: 'h:t1', kind: 'thread', computerId: 'h' }
  assert.deepEqual(homeRoute(thread, 'everything'), { pathname: '/chat/[id]', params: { id: 'h:t1' } })
  assert.deepEqual(homeRoute({ ...thread, kind: 'ramu-chat', topic: { id: 'topic' } }, 'everything'), {
    pathname: '/topic/[key]',
    params: { key: 'topic', host: 'h' },
  })
  assert.deepEqual(homeRoute({ ...thread, kind: 'ramu-chat' }, 'everything'), {
    pathname: '/topic/[key]',
    params: { key: 'everything', host: 'h' },
  })
})
