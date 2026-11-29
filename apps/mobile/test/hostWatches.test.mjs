import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hostWatches } from '../src/runtime/hostWatches.ts'

/** A connection that remembers what it is asked for, as a socket does until it closes. */
function connection() {
  const asked = []
  return {
    asked,
    watch: (channels, keys) => {
      const entry = keys?.[channels[0]]?.[0] ?? channels[0]
      asked.push(entry)
      return () => asked.splice(asked.indexOf(entry), 1)
    },
  }
}
const open = (watches, session, watch) => watches.add('a', ['agent:event'], { 'agent:event': [session] }, watch)

test('a thread opened before its host is reached is asked for once the host connects', () => {
  const watches = hostWatches()
  const close = open(watches, 'thread')
  const first = connection()
  watches.connected('a', first.watch)
  assert.deepEqual(first.asked, ['thread'])
  close()
  assert.deepEqual(first.asked, [])
})

test('every new connection is asked again for what is still open, once, and other hosts are left alone', () => {
  const watches = hostWatches()
  const first = connection()
  const second = connection()
  const other = connection()
  open(watches, 'kept', first.watch)
  const close = open(watches, 'closed', first.watch)
  watches.add('b', ['fs:changed'], undefined, other.watch)
  close()
  watches.connected('a', second.watch)
  assert.deepEqual(second.asked, ['kept'])
  // The same connection becoming ready again leaves one request, never none.
  watches.connected('a', second.watch)
  assert.deepEqual(second.asked, ['kept'])
  assert.deepEqual(other.asked, ['fs:changed'])
})

test('a screen closed while its host is away is not asked for when it returns', () => {
  const watches = hostWatches()
  open(watches, 'thread')()
  const first = connection()
  watches.connected('a', first.watch)
  assert.deepEqual(first.asked, [])
})
