import { test } from 'node:test'
import assert from 'node:assert/strict'
import { profileSaveDelay, savedOutbox, savedParts, rowsToSave } from '../src/runtime/profileSave.ts'
import { outboxReport, restoreOutbox } from '../src/runtime/sendJournal.ts'
import { shareHostRows, shareRows } from '../src/runtime/shareRows.ts'

const profile = { computers: [], projects: [], selected: null, language: 'en', outbox: [] }
const saved = savedParts(profile)
const waiting = (id, kind = 'message', state = 'waiting') => ({ id, kind, state, computerId: 'a' })

test('sending a message never saves the whole profile, and a new thread is saved promptly', () => {
  const sending = savedParts({ ...profile, outbox: [waiting('m')] })
  assert.equal(profileSaveDelay(saved, sending, true), 10_000)
  const starting = savedParts({ ...profile, outbox: [waiting('m'), waiting('t', 'chat')] })
  assert.equal(profileSaveDelay(sending, starting, true), 250)
  // Each step of starting it is kept, as what the host made of it is known only here.
  const accepted = savedParts({ ...profile, outbox: [waiting('t', 'chat', 'accepted')] })
  assert.equal(profileSaveDelay(starting, accepted, true), 250)
})

test('a working thread waits for a longer pause, and a settled one is saved soon', () => {
  assert.equal(profileSaveDelay(saved, { ...saved }, true), 10_000)
  assert.equal(profileSaveDelay(saved, { ...saved }, false), 1500)
})

test('anything else that changed is saved soon while a thread works', () => {
  for (const change of [{ computers: [] }, { projects: [] }, { selected: 'a' }, { language: 'id' }])
    assert.equal(profileSaveDelay(saved, { ...saved, ...change }, true), 1500)
})

test('the refresh a host asks for after each send does not save the threads sooner while one works', () => {
  const projects = [
    { id: 'a:1', computerId: 'a', repos: ['app'] },
    { id: 'b:1', computerId: 'b', repos: [] },
  ]
  const before = savedParts({ ...profile, projects })
  const refreshed = shareHostRows(projects, 'a', [{ id: 'a:1', computerId: 'a', repos: ['app'] }])
  assert.equal(profileSaveDelay(before, savedParts({ ...profile, projects: refreshed }), true), 10_000)
  const renamed = shareHostRows(projects, 'a', [{ id: 'a:1', computerId: 'a', repos: ['app', 'site'] }])
  assert.equal(profileSaveDelay(before, savedParts({ ...profile, projects: renamed }), true), 1500)
})

test('what the last save is remembered by leaves the transcripts out', () => {
  assert.deepEqual(savedParts({ ...profile, chats: [{ items: ['long'] }] }), saved)
})

test('threads are saved without the pictures tools returned, and nothing else is left out', () => {
  const data = { uri: 'data:image/png;base64,AAAA' }
  const file = { uri: '/shots/one.png' }
  const untouched = { id: 'b', items: [{ kind: 'tool', id: '2', images: [file] }] }
  const chats = [
    {
      id: 'a',
      items: [
        { kind: 'tool', id: '1', images: [data, file], detail: 'kept' },
        { kind: 'text', id: 't' },
      ],
    },
    untouched,
    { id: 'c' },
  ]
  const kept = chats.map((chat) => rowsToSave(chat))
  assert.deepEqual(kept[0][0], { kind: 'tool', id: '1', images: [file], detail: 'kept' })
  assert.equal(kept[0][1], chats[0].items[1])
  assert.equal(kept[1][0], untouched.items[0])
  assert.deepEqual(kept[2], [])
  // The thread on screen keeps its pictures.
  assert.equal(chats[0].items[0].images.length, 2)
})

test('waiting messages come back from their own file, and a lost file never sends one twice', () => {
  const paired = [{ id: 'a' }]
  const own = [waiting('new'), { ...waiting('gone'), computerId: 'forgotten' }]
  assert.deepEqual(
    savedOutbox(own, [waiting('old')], paired).map((item) => item.id),
    ['new'],
  )
  assert.deepEqual(savedOutbox([], [waiting('delivered')], paired), [])
  // Without the file, the older profile still shows a message as waiting that had gone out: the journal marks it.
  const [restored] = restoreOutbox(savedOutbox(null, [waiting('sent')], paired), ['sent'])
  assert.equal(restored.state, 'uncertain')
})

test('a rebuilt thread compares its pictures without reading them', () => {
  const picture = { uri: 'data:image/png;base64,AAAA' }
  const row = () => ({ id: '1', kind: 'tool', images: [picture] })
  const before = [row()]
  assert.equal(shareRows(before, [row()]), before)
})

test('after a restart a message sent under its own request id goes again instead of waiting for the person', () => {
  const sent = { ...waiting('sent', 'message', 'sending'), once: true }
  const doubted = { ...waiting('doubt', 'message', 'uncertain'), once: true, failedAt: 5, error: 'late' }
  const [first, second] = restoreOutbox([sent, doubted], ['sent'], 100)
  assert.equal(first.state, 'waiting')
  assert.equal(first.failedAt, 100)
  assert.equal(second.state, 'waiting')
  assert.equal(second.error, undefined)
  // Sent the older way, it still needs checking.
  assert.equal(restoreOutbox([waiting('old', 'message', 'sending')], [])[0].state, 'uncertain')
})

test('a problem report carries the outbox of its host without any message words', () => {
  const item = {
    ...waiting('m'),
    chatId: 'a:t',
    text: 'secret plan',
    mode: 'queue',
    createdAt: 1,
    deliveryBaseline: { userCount: 0, queueIds: [] },
  }
  const other = { ...item, id: 'n', computerId: 'b' }
  const report = outboxReport([item, other], () => false, 'a', 50)
  assert.equal(report.length, 1)
  assert.equal(report[0].state, 'waiting')
  assert.equal(report[0].visible, false)
  assert.equal(JSON.stringify(report).includes('secret'), false)
})
