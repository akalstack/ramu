import { expect, it } from 'vitest'
import { isUploading, uploadId, uploadStep, withUploaded } from '../src/outbox'
import { nextToSendAcross } from '../src/outbox'
import type { Attachment } from '../src/types'

const file = (id: string): Attachment => ({ id, name: `${id}.png`, mimeType: 'image/png', size: 1, path: '' })

it('puts a file that arrived in the place of its stand-in, whichever arrives first', () => {
  const files = [file(uploadId('a')), file('there'), file(uploadId('b'))]
  const second = withUploaded(files, uploadId('b'), file('b'))
  expect(second.map((entry) => entry.id)).toEqual(['upload:a', 'there', 'b'])
  expect(withUploaded(second, uploadId('a'), null).map((entry) => entry.id)).toEqual(['there', 'b'])
  expect(second.filter(isUploading)).toHaveLength(1)
})

it('says which file is on its way, of those that had to go', () => {
  const files = [file(uploadId('a')), file(uploadId('b'))]
  expect(uploadStep(files, 3)).toEqual({ at: 2, total: 3 })
  expect(uploadStep([file('there')], 3)).toBeNull()
  expect(uploadStep(undefined, undefined)).toBeNull()
})

it('keeps a message whose files are still going, and all behind it, from going out', () => {
  const waiting = { id: '1', thread: 't', state: 'waiting', attachments: [file(uploadId('a'))] }
  const behind = { id: '2', thread: 't', state: 'waiting', attachments: [] }
  const other = { id: '3', thread: 'u', state: 'waiting', attachments: [] }
  const next = (items: (typeof waiting | typeof behind)[]) => nextToSendAcross(items, (item) => item.thread)?.id
  expect(next([waiting, behind])).toBeUndefined()
  expect(next([waiting, behind, other])).toBe('3')
  expect(next([{ ...waiting, attachments: [file('a')] }, behind])).toBe('1')
})
