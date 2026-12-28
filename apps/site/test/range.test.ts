import assert from 'node:assert/strict'
import { test } from 'node:test'
import { partOf } from '../worker/range.ts'

const film = () =>
  new Response('0123456789', { headers: { 'Content-Type': 'video/mp4', 'Content-Length': '10', ETag: '"one"' } })
const ask = async (range: string | null, ifRange: string | null = null) => {
  const answer = await partOf(film(), range, ifRange)
  return [answer.status, answer.headers.get('Content-Range'), await answer.text()]
}

test('a part of the film is sent as that part', async () => {
  assert.deepEqual(await ask('bytes=0-1'), [206, 'bytes 0-1/10', '01'])
  assert.deepEqual(await ask('bytes=7-'), [206, 'bytes 7-9/10', '789'])
  assert.deepEqual(await ask('bytes=-3'), [206, 'bytes 7-9/10', '789'])
  assert.deepEqual(await ask('bytes=8-99'), [206, 'bytes 8-9/10', '89'])
  const part = await partOf(film(), 'bytes=0-1', '"one"')
  assert.equal(part.status, 206)
  assert.equal(part.headers.get('Content-Length'), '2')
  assert.equal(part.headers.get('Content-Type'), 'video/mp4')
})

test('the whole film is sent when no part is asked for, or a part of an older one', async () => {
  for (const [range, ifRange] of [[null], ['bytes=-'], ['bytes=0-1,4-5'], ['bytes=0-1', '"older"']] as const)
    assert.deepEqual(await ask(range, ifRange ?? null), [200, null, '0123456789'])
  assert.equal((await partOf(film(), null, null)).headers.get('Accept-Ranges'), 'bytes')
})

test('a part past the end is refused, and anything but the film itself is passed on', async () => {
  assert.deepEqual(await ask('bytes=10-'), [416, 'bytes */10', ''])
  const missing = new Response('Not found', { status: 404 })
  assert.equal(await partOf(missing, 'bytes=0-1', null), missing)
})
