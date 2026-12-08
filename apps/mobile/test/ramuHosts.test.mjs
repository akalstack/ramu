import { test } from 'node:test'
import assert from 'node:assert/strict'
import { homeRoute, ramuChatHost, ramuChatRoute, ramuHosts, ramuListSections } from '../src/runtime/ramuHosts.ts'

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

test('every host’s chats sit in one list: the lead’s main chat, topics and New topic, then each other host’s', () => {
  const topic = (id, extra = {}) => ({ id, folderId: null, channels: [], ...extra })
  const list = ramuListSections(
    [
      {
        host: 'a',
        topics: [topic('a1'), topic('a2', { folderId: 'f' }), topic('a3', { channels: ['slack'] })],
        folders: [
          { id: 'f', title: 'Work' },
          { id: 'empty', title: 'Empty' },
        ],
      },
      { host: 'b', topics: [topic('b1'), topic('b2', { channels: ['telegram'] })], folders: [] },
    ],
    true,
  )
  const key = (row) => (row.kind === 'topic' ? `${row.host}:${row.id}` : `${row.host}:${row.kind}`)
  assert.deepEqual(list.top.map(key), ['a:main', 'a:a1', 'a:new', 'b:main', 'b:b1'])
  assert.deepEqual(
    list.folders.map((folder) => [folder.host, folder.title, folder.rows.map(key)]),
    [['a', 'Work', ['a:a2']]],
  )
  assert.deepEqual(list.channels.map(key), ['a:a3', 'b:b2'])
})

test('a host where topics cannot be made lists no New topic', () => {
  const list = ramuListSections([{ host: 'a', topics: [], folders: [] }], false)
  assert.deepEqual(list.top, [{ kind: 'main', host: 'a' }])
})
