import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule as load } from './tsModule.mjs'

const { copyInParts } = load('runtime/mediaCopy.ts')
const { openMedia } = load('runtime/mediaSource.ts')
const { clock, seekTarget } = load('runtime/mediaScrub.ts')

const b64 = (text) => Buffer.from(text).toString('base64')
/** A host holding `text`, answering in parts of `part` bytes. */
const host =
  (text, part = 4) =>
  async (offset) => ({
    data: b64(text.slice(offset, offset + part)),
    size: text.length,
  })

test('a file arrives part by part, each written before the next is asked for, with progress', async () => {
  const written = []
  const progress = []
  const asked = []
  const read = host('0123456789', 4)
  const total = await copyInParts({
    read: (offset) => (asked.push(offset), read(offset)),
    append: (bytes) => void written.push(Buffer.from(bytes).toString()),
    onProgress: (copied, size) => progress.push([copied, size]),
  })
  assert.equal(total, 10)
  assert.deepEqual(written, ['0123', '4567', '89'])
  assert.deepEqual(asked, [0, 4, 8])
  assert.deepEqual(progress.at(-1), [10, 10])
})

test('a copy stops when asked to, and a file that changed underneath is not passed off as a copy', async () => {
  const controller = new AbortController()
  await assert.rejects(
    copyInParts({
      read: host('0123456789', 2),
      append: () => controller.abort(),
      signal: controller.signal,
    }),
    { name: 'AbortError' },
  )
  // The host's file shrank after the first part: the parts end before the size it first reported.
  let first = true
  await assert.rejects(
    copyInParts({
      read: async () => (first ? ((first = false), { data: b64('abcd'), size: 10 }) : { data: '', size: 4 }),
      append() {},
    }),
    /changed while it was being copied/,
  )
})

function deps(overrides = {}) {
  const calls = []
  return {
    calls,
    deps: {
      computerId: 'mac',
      address: 'https://host.example/',
      sealed: false,
      invoke: async (method, ...args) => {
        calls.push([method, ...args])
        if (method === 'attachments.stream') return { path: '/attachments/stream/token' }
        if (method === 'attachments.download') return { path: '/attachments/stream/save' }
        if (method === 'files.stream') return { path: '/files/stream/token' }
        if (method === 'files.media') return { url: 'data:video/mp4;base64,AAAA' }
        return { data: '', size: 0 }
      },
      keep: async (read, copyOf) => {
        await read(0)
        return `file:///kept/${JSON.parse(copyOf.id).at(-1)}${copyOf.fixed ? '' : '?changes'}`
      },
      keepDataUrl: async () => 'file:///kept/data',
      keepDownload: async (url) => `file:///kept/download?${url}`,
      ...overrides,
    },
  }
}
const video = { from: 'attachment', id: 'att', name: 'clip.mp4', mimeType: 'video/mp4' }

test('a video sent in a thread streams from the host while the connection is not sealed', async () => {
  const { deps: d, calls } = deps()
  assert.deepEqual(await openMedia(d, video), { uri: 'https://host.example/attachments/stream/token', streamed: true })
  assert.deepEqual(
    calls.map(([method]) => method),
    ['attachments.stream'],
  )
})

test('on a sealed connection nothing goes by address: the file is copied through the connection itself', async () => {
  const { deps: d, calls } = deps({ sealed: true })
  assert.deepEqual(await openMedia(d, video), { uri: 'file:///kept/att', streamed: false })
  assert.ok(!calls.some(([method]) => method === 'attachments.stream' || method === 'attachments.download'))
  assert.deepEqual(calls.at(-1), ['attachments.chunk', 'att', 0])
  // A share of a streamed file also makes a copy, whatever the connection.
  const open = deps()
  assert.equal((await openMedia(open.deps, video, { copy: true })).streamed, false)
  assert.ok(!open.calls.some(([method]) => method === 'attachments.stream'))
})

test('a PDF or other attachment is always copied; files in folders use the file call', async () => {
  const { deps: d, calls } = deps()
  await openMedia(d, { from: 'attachment', id: 'att', name: 'a.pdf', mimeType: 'application/pdf' })
  assert.equal(calls[0][0], 'attachments.chunk')
  const files = deps()
  const result = await openMedia(files.deps, { from: 'file', taskId: 't', repoId: 'r', path: 'a/b.pdf', name: 'b.pdf' })
  assert.equal(result.uri, 'file:///kept/a/b.pdf?changes')
  assert.deepEqual(files.calls, [['files.chunk', 't', 'r', 'a/b.pdf', 0]])
})

test('a video in a folder streams too, and is copied to share it or on a sealed connection', async () => {
  const file = { from: 'file', taskId: 't', repoId: 'r', path: 'a/b.mp4', name: 'b.mp4' }
  const open = deps()
  assert.deepEqual(await openMedia(open.deps, file), {
    uri: 'https://host.example/files/stream/token',
    streamed: true,
  })
  assert.deepEqual(open.calls, [['files.stream', 't', 'r', 'a/b.mp4']])
  for (const [overrides, options] of [
    [{ sealed: true }, {}],
    [{}, { copy: true }],
  ]) {
    const copied = deps(overrides)
    assert.equal((await openMedia(copied.deps, file, options)).streamed, false)
    assert.deepEqual(copied.calls, [['files.chunk', 't', 'r', 'a/b.mp4', 0]])
  }
})

test('a host that has not been updated still opens what it could: files as data, attachments by address', async () => {
  const old = async (method) => {
    if (['attachments.chunk', 'files.chunk', 'files.stream'].includes(method))
      throw new Error('Unknown method ' + method)
    return method === 'files.media'
      ? { url: 'data:video/mp4;base64,AAAA' }
      : method === 'attachments.download'
        ? { path: '/attachments/stream/save' }
        : { path: '/s' }
  }
  const reading = (invoke, sealed) =>
    deps({
      invoke,
      sealed,
      keep: async (read) => (await read(0), 'unreachable'),
    }).deps
  assert.equal(
    (await openMedia(reading(old, false), { from: 'file', taskId: 't', repoId: 'r', path: 'a.mp4', name: 'a.mp4' }))
      .uri,
    'file:///kept/data',
  )
  const pdf = { from: 'attachment', id: 'att', name: 'a.pdf', mimeType: 'application/pdf' }
  assert.equal(
    (await openMedia(reading(old, false), pdf)).uri,
    'file:///kept/download?https://host.example/attachments/stream/save',
  )
  // Sealed, an old host is never sent for by address: the person is told to update it.
  await assert.rejects(openMedia(reading(old, true), pdf), /Update Ramu on the host/)
})

test('a failure that is not "no such call" is shown, not hidden behind a second try', async () => {
  const broken = deps({
    keep: async () => {
      throw new Error('The file is gone.')
    },
  }).deps
  await assert.rejects(
    openMedia(broken, { from: 'file', taskId: 't', repoId: 'r', path: 'a.pdf', name: 'a.pdf' }),
    /gone/,
  )
})

test('the scrub bar maps a touch to a time inside the media, and times read as a player shows them', () => {
  assert.equal(seekTarget(50, 200, 120), 30)
  assert.equal(seekTarget(-20, 200, 120), 0)
  assert.equal(seekTarget(999, 200, 120), 120)
  assert.equal(seekTarget(10, 200, 0), 0)
  assert.equal(clock(65), '1:05')
  assert.equal(clock(3723), '1:02:03')
  assert.equal(clock(NaN), '0:00')
})
