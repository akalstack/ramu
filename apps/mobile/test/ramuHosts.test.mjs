import { test } from 'node:test'
import assert from 'node:assert/strict'
import { homeRoute, ramuChatHost, ramuChatRoute, ramuHostView, ramuHosts } from '../src/runtime/ramuHosts.ts'

const host = (id, status = 'online') => ({ id, name: id.toUpperCase(), status })
const hosts = (computers, { selected = 'a', needs = {} } = {}) =>
  ramuHosts({ computers, selected, needs: (id) => needs[id] ?? 0 })

test('the selected host leads, then the online hosts, then the rest, each with what waits there', () => {
  const list = hosts([host('c', 'offline'), host('b'), host('a'), host('d')], { selected: 'b', needs: { d: 2 } })
  assert.deepEqual(
    list.map((entry) => [entry.id, entry.online, entry.needs]),
    [
      ['b', true, 0],
      ['a', true, 0],
      ['d', true, 2],
      ['c', false, 0],
    ],
  )
})

test('revoked hosts are left out, so a revoked selection hands the lead to the next host', () => {
  assert.deepEqual(
    hosts([host('a', 'revoked'), host('b'), host('c')]).map((entry) => entry.id),
    ['b', 'c'],
  )
  assert.deepEqual(hosts([host('a', 'revoked')]), [])
})

test('the picked host is shown alone; every host otherwise', () => {
  const two = hosts([host('a'), host('b')])
  assert.equal(ramuHostView('b', two), 'b')
  assert.equal(ramuHostView('all', two), null)
  assert.equal(ramuHostView(undefined, two), null)
  // A host unpaired since it was picked shows every host rather than an empty list.
  assert.equal(ramuHostView('gone', two), null)
  // A single host needs no choosing, whatever was picked before.
  assert.equal(ramuHostView('a', hosts([host('a')])), null)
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
