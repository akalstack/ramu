import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attachmentTile, attachmentsOf, keepAttachment } from '../src/runtime/attachmentPreviews.ts'

test('a file uploaded from this phone is known by its id, so a message on its way can show it', () => {
  const photo = { id: 'a1', name: 'photo.jpg', mimeType: 'image/jpeg', size: 10 }
  keepAttachment(photo)
  // Only files uploaded here are known; an unknown id is left out rather than drawn as a blank tile.
  assert.deepEqual(attachmentsOf(['a1', 'gone']), [photo])
  assert.deepEqual(attachmentsOf(undefined), [])
})

test('a picture holds its square while its thumbnail is on the way, and is a file chip only when there is none', () => {
  assert.equal(attachmentTile(true, null, false), 'loading')
  assert.equal(attachmentTile(true, 'data:image/png;base64,AA', false), 'picture')
  assert.equal(attachmentTile(true, null, true), 'file')
  assert.equal(attachmentTile(false, null, false), 'file')
})
