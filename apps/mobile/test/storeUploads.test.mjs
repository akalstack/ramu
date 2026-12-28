import assert from 'node:assert/strict'
import test from 'node:test'
import { hostOf, phoneStore, transcriptOf, until, wait } from './storeHarness.mjs'

// The store looks again at a delivered message a minute later; that must not keep this file's process open.
const later = globalThis.setTimeout
globalThis.setTimeout = (work, ms, ...args) => {
  const timer = later(work, ms, ...args)
  return ms >= 60_000 ? timer.unref() : timer
}

const arrived = (id) => ({ id, name: `${id}.png`, mimeType: 'image/png', size: 3, path: '/x' })
const file = (name) => ({ uri: `file:///${name}`, name, size: 3 })
const deferred = () => {
  let done, fail
  const promise = new Promise((resolve, reject) => ((done = resolve), (fail = reject)))
  return { promise, done, fail }
}

/** A running thread on a host that keeps what it is sent, and gives uploads the answer in `upload`. */
async function running(t, upload = async () => arrived('again')) {
  const thread = { id: 't0', state: 'running', events: transcriptOf(41) }
  const host = hostOf([thread])
  const phone = await phoneStore(t, {
    answer: (method, args) => {
      if (method === 'attachments.add') return upload(...args)
      if (method === 'agent.submit') {
        // Its history shows the message, so the phone lets the next one go.
        const [, text, , , , messageId] = args
        thread.events.push({ seq: thread.events.length + 1, event: { kind: 'user', text, at: Date.now(), messageId } })
        return null
      }
      return host(method, args)
    },
  })
  await until(() => phone.store.threadReads.h === 'read', 'the list')
  const uploads = phone.load('runtime/messageUploads')
  return {
    phone,
    id: phone.store.chats[0].id,
    stand: (name, underway) => uploads.standIn(file(name), underway).id,
    sent: () => phone.calls.filter((call) => call.method === 'agent.submit').map((call) => call.args),
    outbox: () => phone.store.outbox,
  }
}

test('a message goes once, whole, after its files, and the next one waits behind it', async (t) => {
  const { phone, id, stand, sent, outbox } = await running(t)
  const [a, b] = [deferred(), deferred()]
  await phone.store.send(id, 'Look at these', 'steer', [stand('a.png', a.promise), stand('b.png', b.promise)], [])
  await phone.store.send(id, 'And then this', 'queue', [], [])
  b.done(arrived('B'))
  await wait(20)
  assert.deepEqual(sent(), [])
  assert.deepEqual(
    outbox().map((item) => item.state),
    ['waiting', 'waiting'],
  )
  a.done(arrived('A'))
  await until(() => sent().length === 2 && !outbox().length, 'both messages')
  assert.deepEqual(
    sent().map(([, text, mode, files]) => [text, mode, files]),
    [
      ['Look at these', 'steer', ['A', 'B']],
      ['And then this', 'queue', []],
    ],
  )
})

test('a file the host refuses keeps the message, which can go without it', async (t) => {
  const { phone, id, stand, sent, outbox } = await running(t)
  await phone.store.send(
    id,
    'Look',
    'send',
    [stand('a.png', Promise.resolve(arrived('A'))), stand('big.png', Promise.reject(new Error('It is too large.')))],
    [],
  )
  await until(() => outbox()[0]?.state === 'refused', 'the reason')
  assert.equal(outbox()[0].error, 'It is too large.')
  assert.deepEqual(sent(), [])
  phone.store.sendWithoutFiles(outbox()[0].id)
  await until(() => sent().length === 1, 'the message')
  assert.deepEqual(sent()[0][3], ['A'])
  await until(() => !outbox().length, 'its delivery')
})

test('Send again uploads the file once more from the phone', async (t) => {
  let uploads = 0
  const { phone, id, stand, sent, outbox } = await running(t, async () => (uploads++, arrived('again')))
  await phone.store.send(id, 'Look', 'send', [stand('a.png', Promise.reject(new Error('Nope')))], [])
  await until(() => outbox()[0]?.state === 'refused', 'the reason')
  phone.store.resendOutbox(outbox()[0].id)
  await until(() => sent().length === 1, 'the message')
  assert.deepEqual(sent()[0][3], ['again'])
  assert.equal(uploads, 1)
  await until(() => !outbox().length, 'its delivery')
})

test('a message cancelled while its files upload never reaches the host, and frees the one behind it', async (t) => {
  const { phone, id, stand, sent, outbox } = await running(t)
  const a = deferred()
  await phone.store.send(id, 'Never mind', 'send', [stand('a.png', a.promise)], [])
  await phone.store.send(id, 'This instead', 'send', [], [])
  await until(() => outbox().length === 2, 'both waiting')
  phone.store.cancelOutbox(outbox()[0].id)
  a.done(arrived('A'))
  await until(() => sent().length === 1 && !outbox().length, 'the message behind it')
  assert.deepEqual(
    sent().map(([, text]) => text),
    ['This instead'],
  )
})
