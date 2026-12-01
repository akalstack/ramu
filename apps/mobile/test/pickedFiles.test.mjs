import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attachmentFailures, isPicture, photoLibraryOptions, pickedMedia } from '../src/runtime/pickedFiles.ts'

test('the photo library takes several, in order, up to the room the message has left', () => {
  const options = photoLibraryOptions(7)
  assert.equal(options.allowsMultipleSelection, true)
  assert.equal(options.orderedSelection, true)
  assert.equal(options.selectionLimit, 7)
  assert.deepEqual(options.mediaTypes, ['images', 'videos'])
})

test('every photo and video chosen is kept in order, and unnamed ones get names of their own', () => {
  const files = pickedMedia(
    [
      { uri: 'a', fileName: 'IMG_1.HEIC', fileSize: 10 },
      { uri: 'b', fileName: null },
      { uri: 'c', type: 'image' },
      { uri: 'd', type: 'video' },
    ],
    100,
  )
  assert.deepEqual(
    files.map((file) => [file.uri, file.name]),
    [
      ['a', 'IMG_1.HEIC'],
      ['b', 'photo-101.jpg'],
      ['c', 'photo-102.jpg'],
      ['d', 'video-103.mov'],
    ],
  )
  assert.equal(files[0].size, 10)
})

test('files that fail are named only when several were chosen', () => {
  assert.equal(attachmentFailures([{ name: 'a.jpg', message: 'Too big' }], 1), 'Too big')
  assert.equal(
    attachmentFailures([{ name: 'a.jpg', message: 'Too big' }, { message: 'Offline' }], 3),
    'a.jpg: Too big\nOffline',
  )
})

test('a picked picture shows as itself while it uploads, any other file by its name', () => {
  const picture = (name) => isPicture({ uri: `file:///${name}`, name })
  assert.deepEqual(['a.JPG', 'b.heic', 'c.png'].map(picture), [true, true, true])
  assert.deepEqual(['clip.mov', 'notes.pdf', 'png'].map(picture), [false, false, false])
})
