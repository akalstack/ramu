import { expect, it, vi } from 'vitest'
import {
  attachmentImage,
  forgetAttachmentImage,
  keepAttachmentImage,
  loadAttachmentImage,
} from '../src/composer/attachmentImages'

it('shows a picture the message box kept without asking the host', async () => {
  keepAttachmentImage('host', 'pasted', 'data:image/png;base64,AAAA')
  const preview = vi.fn(async () => 'data:image/png;base64,BBBB')
  await expect(loadAttachmentImage('host', 'pasted', preview)).resolves.toBe('data:image/png;base64,AAAA')
  expect(preview).not.toHaveBeenCalled()
  // The same id on another host is another file.
  expect(attachmentImage('other', 'pasted')).toBeUndefined()
})

it('asks the host once for a picture several places show, and keeps what it sends', async () => {
  let resolve!: (source: string) => void
  const preview = vi.fn(() => new Promise<string | null>((done) => (resolve = done)))
  const thumbnail = loadAttachmentImage('host', 'sent', preview)
  const viewer = loadAttachmentImage('host', 'sent', preview)
  resolve('data:image/png;base64,CCCC')
  await expect(Promise.all([thumbnail, viewer])).resolves.toEqual([
    'data:image/png;base64,CCCC',
    'data:image/png;base64,CCCC',
  ])
  expect(preview).toHaveBeenCalledOnce()
  expect(attachmentImage('host', 'sent')).toBe('data:image/png;base64,CCCC')
})

it('fetches again a picture that would not draw, and keeps nothing for a failed request', async () => {
  keepAttachmentImage('host', 'broken', 'data:image/png;base64,DDDD')
  forgetAttachmentImage('host', 'broken')
  expect(attachmentImage('host', 'broken')).toBeUndefined()
  await expect(loadAttachmentImage('host', 'broken', () => Promise.reject(new Error('offline')))).rejects.toThrow()
  const preview = vi.fn(async () => 'data:image/png;base64,EEEE')
  await expect(loadAttachmentImage('host', 'broken', preview)).resolves.toBe('data:image/png;base64,EEEE')
  expect(preview).toHaveBeenCalledOnce()
})

it('lets the oldest pictures go past its size limit', () => {
  const big = `data:image/png;base64,${'A'.repeat(40 * 1024 * 1024)}`
  keepAttachmentImage('host', 'one', big)
  keepAttachmentImage('host', 'two', big)
  attachmentImage('host', 'one')
  keepAttachmentImage('host', 'three', big)
  expect(attachmentImage('host', 'two')).toBeUndefined()
  expect(attachmentImage('host', 'one')).toBe(big)
  expect(attachmentImage('host', 'three')).toBe(big)
})
