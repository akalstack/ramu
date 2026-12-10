import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { AttachmentStore, attachmentLimit } from '../src/attachments'

const store = () => new AttachmentStore(mkdtempSync(join(tmpdir(), 'ramu-uploads-')))

it('takes a phone video in parts, in order, and keeps it as a video once every byte has arrived', async () => {
  const files = store()
  const bytes = Buffer.from('a video recorded on a phone')
  const token = await files.beginUpload('IMG_0001.MOV', bytes.length)
  await files.appendUpload(token, 0, bytes.subarray(0, 10))
  // Parts out of order, or past the size begun with, are refused.
  await expect(files.appendUpload(token, 2, bytes.subarray(10))).rejects.toThrow('in order')
  await expect(files.appendUpload(token, 1, Buffer.alloc(bytes.length))).rejects.toThrow('does not fit')
  await expect(files.finishUpload(token)).rejects.toThrow('missing parts')
  await files.appendUpload(token, 1, bytes.subarray(10))
  const video = await files.finishUpload(token)
  expect(video).toMatchObject({ name: 'IMG_0001.MOV', mimeType: 'video/quicktime', size: bytes.length })
  expect(files.get(video.id).size).toBe(bytes.length)
  // A finished upload is gone; its token no longer takes parts.
  await expect(files.appendUpload(token, 2, bytes)).rejects.toThrow('no longer waiting')
})

it('takes parts sent together one after another, so a repeated part is refused and the bytes stay in order', async () => {
  const files = store()
  const bytes = Buffer.from('0123456789abcdefghij')
  const token = await files.beginUpload('clip.mp4', bytes.length)
  const sent = await Promise.allSettled([
    files.appendUpload(token, 0, bytes.subarray(0, 10)),
    files.appendUpload(token, 0, bytes.subarray(0, 10)),
    files.appendUpload(token, 1, bytes.subarray(10)),
    files.finishUpload(token),
  ])
  expect(sent.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled'])
  const video = sent[3]!.status === 'fulfilled' ? sent[3]!.value : null
  expect(readFileSync(files.get(video!.id).path, 'utf8')).toBe(bytes.toString())
})

it('counts uploads begun together against the limit', async () => {
  const files = store()
  const begun = await Promise.allSettled(Array.from({ length: 9 }, () => files.beginUpload('clip.mp4', 10)))
  expect(begun.filter((result) => result.status === 'fulfilled')).toHaveLength(8)
  expect(begun.find((result) => result.status === 'rejected')).toMatchObject({
    reason: expect.objectContaining({ message: expect.stringContaining('Too many uploads') }),
  })
})

it('allows a video or 3D model up to 100 MB and any other file up to 10 MB', async () => {
  expect(attachmentLimit('clip.mp4')).toBe(100 * 1024 * 1024)
  expect(attachmentLimit('clip.m4v')).toBe(100 * 1024 * 1024)
  expect(attachmentLimit('notes.txt')).toBe(10 * 1024 * 1024)
  const files = store()
  await expect(files.beginUpload('notes.txt', 11 * 1024 * 1024)).rejects.toThrow('10 MB')
  await expect(files.beginUpload('clip.mov', 101 * 1024 * 1024)).rejects.toThrow('100 MB')
})
