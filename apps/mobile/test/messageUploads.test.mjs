import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Ramu's modules import their siblings without an extension, as the app's bundler resolves them; Node needs `.ts`.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('.') && !/\.\w+$/.test(specifier) && !context.parentURL?.includes('/node_modules/')
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})
const { attachmentsOf, attachmentPreview } = await import('../src/runtime/attachmentPreviews.ts')
const {
  arrivedAs,
  arrivedIds,
  bringFile,
  forgetUploads,
  isWanted,
  restoreUploads,
  standIn,
  uploadSources,
  uploadsLeft,
  withArrival,
} = await import('../src/runtime/messageUploads.ts')
const {
  beginUpload,
  endUpload,
  failArriving,
  isDropped,
  pendingUpload,
  setArrivingFiles,
  settleArriving,
  takeArriving,
} = await import('../src/runtime/pendingUploads.ts')

const file = (name) => ({ uri: `file:///${name}`, name, size: 3 })
const arrived = (id) => ({ id, name: `${id}.png`, mimeType: 'image/png', size: 3, path: '/x' })
const never = () => new Promise(() => {})
const message = (stands, more = {}) => ({
  id: 'm',
  chatId: 'c',
  computerId: 'h',
  kind: 'message',
  text: 'look',
  mode: 'steer',
  createdAt: 1,
  state: 'waiting',
  attachments: stands.map((entry) => entry.id),
  files: stands,
  sources: uploadSources(stands.map((entry) => entry.id)),
  uploads: stands.length,
  ...more,
})

test('a sent message takes the files on their way, and the draft is free for the next upload', async () => {
  const [a, b] = [file('a.png'), file('b.png')]
  const batch = beginUpload('box')
  setArrivingFiles('box', batch, () => [a, b])
  const taken = takeArriving('box')
  assert.deepEqual(
    taken.map((entry) => entry.file),
    [a, b],
  )
  const next = beginUpload('box')
  assert.ok(next)
  // The first batch ending leaves the new one alone.
  endUpload('box', batch)
  assert.equal(pendingUpload('box').busy, true)
  assert.equal(settleArriving(a, arrived('A')), true)
  assert.equal(settleArriving(a, arrived('A')), false)
  assert.equal(failArriving(b, new Error('too large')), true)
  assert.equal((await taken[0].underway).id, 'A')
  await assert.rejects(taken[1].underway, /too large/)
  endUpload('box', next)
})

test('files arriving out of order keep their place, and none is left once all are there', () => {
  const [a, b] = [standIn(file('a.png'), never()), standIn(file('b.png'), never())]
  const outbox = [message([a, b])]
  const half = withArrival(outbox, 'm', b.id, arrived('B'))
  assert.deepEqual(half[0].attachments, [a.id, 'B'])
  assert.deepEqual(uploadsLeft(half[0]), [a.id])
  assert.deepEqual(Object.keys(half[0].sources), [a.id])
  const whole = withArrival(half, 'm', a.id, arrived('A'))
  assert.deepEqual(whole[0].attachments, ['A', 'B'])
  assert.equal(whole[0].sources, undefined)
  assert.equal(whole[0].mode, 'steer')
})

test('a message can go on without the files that did not arrive', () => {
  const a = standIn(file('a.png'), never())
  const [item] = withArrival([message([a])], 'm', a.id, null)
  assert.deepEqual(item.attachments, [])
  assert.equal(item.files, undefined)
})

test('a failed upload is made again from this phone, once each try', async () => {
  const stand = standIn(file('a.png'), Promise.reject(new Error('Connection lost')))
  const item = message([stand])
  let uploads = 0
  const upload = async (picked) => {
    uploads++
    assert.equal(picked.uri, 'file:///a.png')
    return arrived('A')
  }
  await assert.rejects(bringFile(item, stand.id, upload), /Connection lost/)
  assert.equal(uploads, 0)
  assert.equal((await bringFile(item, stand.id, upload)).id, 'A')
  assert.equal((await bringFile(item, stand.id, upload)).id, 'A')
  assert.equal(uploads, 1)
  assert.equal(arrivedAs(stand.id).id, 'A')
})

test('after a restart the upload starts over from what the message kept', async () => {
  const item = message([], {
    attachments: ['upload:old'],
    sources: { 'upload:old': { uri: 'file:///old.png', name: 'old.png', size: 3 } },
  })
  restoreUploads([item])
  assert.equal(attachmentPreview('upload:old'), 'file:///old.png')
  assert.equal((await bringFile(item, 'upload:old', async () => arrived('O'))).id, 'O')
  await assert.rejects(bringFile({}, 'upload:gone', never), /no longer on this phone/)
})

test('cancelling a message stops the uploads that have not begun', () => {
  const picked = file('c.png')
  const stand = standIn(picked, never())
  assert.equal(attachmentsOf([stand.id])[0].name, 'c.png')
  assert.equal(isWanted(stand.id), true)
  forgetUploads([stand.id])
  assert.equal(isWanted(stand.id), false)
  assert.equal(isDropped(picked), true)
})

test('what goes straight to the host waits for every file first', async () => {
  let done
  const stand = standIn(file('d.png'), new Promise((resolve) => (done = resolve)))
  const ids = arrivedIds(['there', stand.id])
  done(arrived('D'))
  assert.deepEqual(await ids, ['there', 'D'])
})
