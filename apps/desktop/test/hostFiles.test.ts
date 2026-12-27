import { randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { folderFileUrl, MEDIA_CHUNK_BYTES } from '@ramu/shared/mediaFile'
import { mediaResponse } from '@ramu/client-runtime/hostFiles'
import { saveParts } from '../src/main/attachmentActions'
import { parseFolderFileUrl, parseMediaUrl } from '../src/main/hostFiles'

let dir: string
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'ramu-host-files-'))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** A host's `attachments.chunk` over `file`, counting what was asked and how many parts were on their way at once. */
function host(file: Buffer) {
  const seen = { asked: [] as number[], waiting: 0, most: 0 }
  const read = async (offset: number) => {
    seen.asked.push(offset)
    seen.most = Math.max(seen.most, ++seen.waiting)
    await new Promise((resolve) => setTimeout(resolve, 1))
    seen.waiting--
    return { data: file.subarray(offset, offset + MEDIA_CHUNK_BYTES).toString('base64'), size: file.length }
  }
  return { read, seen }
}
const file = randomBytes(MEDIA_CHUNK_BYTES * 9 + 123)
const body = async (response: Response) => Buffer.from(await response.arrayBuffer())

it('saves a file whole from its parts, a few at a time', async () => {
  const { read, seen } = host(file)
  await saveParts(read, join(dir, 'clip.mp4'))
  expect(readFileSync(join(dir, 'clip.mp4')).equals(file)).toBe(true)
  expect(seen.asked).toHaveLength(10)
  expect(seen.most).toBeLessThanOrEqual(4)
  await saveParts(host(Buffer.alloc(0)).read, join(dir, 'empty'))
  expect(readFileSync(join(dir, 'empty'))).toHaveLength(0)
})

it('leaves the earlier file when the host stops answering or the file changes underneath', async () => {
  const target = join(dir, 'clip.mp4')
  writeFileSync(target, 'earlier')
  const { read } = host(file)
  const cut = async (offset: number) => {
    if (offset > MEDIA_CHUNK_BYTES * 3) throw new Error('Connection lost')
    return read(offset)
  }
  await expect(saveParts(cut, target)).rejects.toThrow('Connection lost')
  const grew = async (offset: number) => ({ ...(await read(offset)), size: file.length + offset })
  await expect(saveParts(grew, target)).rejects.toThrow('changed while')
  expect(readFileSync(target, 'utf8')).toBe('earlier')
  expect(existsSync(target)).toBe(true)
})

it('answers a player with exactly the range it seeks to', async () => {
  const { read } = host(file)
  const whole = await mediaResponse(null, 'video/mp4', read)
  expect([whole.status, whole.headers.get('content-length')]).toEqual([200, String(file.length)])
  expect((await body(whole)).equals(file)).toBe(true)
  const middle = MEDIA_CHUNK_BYTES * 2 + 7
  for (const [range, start, end] of [
    [`bytes=${middle}-`, middle, file.length],
    [`bytes=${middle}-${middle + MEDIA_CHUNK_BYTES + 5}`, middle, middle + MEDIA_CHUNK_BYTES + 6],
    ['bytes=0-0', 0, 1],
    ['bytes=-100', file.length - 100, file.length],
    [`bytes=5-${file.length * 2}`, 5, file.length],
  ] as const) {
    const part = await mediaResponse(range, 'video/mp4', read)
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe(`bytes ${start}-${end - 1}/${file.length}`)
    expect((await body(part)).equals(file.subarray(start, end))).toBe(true)
  }
  expect((await mediaResponse(`bytes=${file.length}-`, 'video/mp4', read)).status).toBe(416)
})

it('stops reading when the player goes elsewhere', async () => {
  const { read, seen } = host(randomBytes(MEDIA_CHUNK_BYTES * 40))
  const reader = (await mediaResponse('bytes=0-', 'video/mp4', read)).body!.getReader()
  await reader.read()
  await reader.cancel()
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(seen.asked.length).toBeLessThan(10)
})

it('plays only audio and video, by an address it made', () => {
  const id = '3f0b2a52-0b5e-4b0e-9d5c-1a2b3c4d5e6f'
  expect(parseMediaUrl(`ramu-media://attachment/ab12/${id}?type=video%2Fmp4`)).toEqual({
    hostId: 'ab12',
    id,
    mimeType: 'video/mp4',
  })
  for (const bad of [
    `ramu-media://attachment/ab12/${id}?type=text%2Fhtml`,
    `ramu-media://attachment/ab12/${id}`,
    `ramu-media://attachment/ab12/${id}/more?type=video%2Fmp4`,
    `https://attachment/ab12/${id}?type=video%2Fmp4`,
    'nonsense',
  ])
    expect(parseMediaUrl(bad)).toBeNull()
})

it('names a file of a folder by its host, thread, folder and path, and plays only audio and video', () => {
  const file = { hostId: 'local', taskId: 't1', repoId: 'r1', path: 'my clips/été & co?#1.mp4' }
  expect(parseFolderFileUrl(folderFileUrl(file, 3))).toEqual({ ...file, mimeType: 'video/mp4' })
  // The same file after a change is another address, so the player reads it again.
  expect(folderFileUrl(file, 3)).not.toBe(folderFileUrl(file, 4))
  for (const path of ['page.html', 'script.js', 'picture.svg', 'notes'])
    expect(parseFolderFileUrl(folderFileUrl({ ...file, path }, 0))).toBeNull()
  expect(parseFolderFileUrl('ramu-media://attachment/ab12/x?type=video%2Fmp4')).toBeNull()
  expect(parseMediaUrl(folderFileUrl(file, 0))).toBeNull()
})

it('seeks to the end of a file of several gigabytes without reading what comes before', async () => {
  const size = 3 * 1024 ** 3
  const asked: number[] = []
  const read = async (offset: number) => {
    asked.push(offset)
    const length = Math.min(MEDIA_CHUNK_BYTES, size - offset)
    return { data: Buffer.alloc(length, 7).toString('base64'), size, modifiedAt: 1 }
  }
  const response = await mediaResponse(`bytes=${size - 10}-`, 'video/mp4', read)
  expect(response.headers.get('content-range')).toBe(`bytes ${size - 10}-${size - 1}/${size}`)
  expect(await body(response)).toHaveLength(10)
  expect(asked).toEqual([size - 10])
})
