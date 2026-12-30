import assert from 'node:assert/strict'
import test from 'node:test'
import { hostOf, phoneStore, transcriptOf, until, wait } from './storeHarness.mjs'

const lists = (id) => [{ provider: 'claude-code', models: [{ provider: 'claude-code', id, name: id, efforts: [] }] }]

/** A phone whose host answers `agent.catalog` with what `models` gives. */
async function phoneWith(t, models) {
  const answer = hostOf([{ id: 't0', events: transcriptOf(60) }])
  const phone = await phoneStore(t, {
    answer: (method, args) => (method === 'agent.catalog' ? models() : answer(method, args)),
  })
  await until(() => phone.store.threadReads.h === 'read', 'the list')
  return phone
}
const asked = (phone) => phone.asked()['agent.catalog']?.times ?? 0
const ids = (phone) => (phone.store.catalogs.h ?? []).flatMap(({ models }) => models.map(({ id }) => id))
async function reconnect(phone) {
  const before = asked(phone)
  phone.app('background')
  await wait(5)
  phone.app('active')
  await until(() => asked(phone) > before && !phone.store.modelLists.h.reading, 'the models to be read again')
}

test('a host whose models cannot be read still shows its threads, and has its models once asked again', async (t) => {
  let works = false
  const phone = await phoneWith(t, () => {
    if (!works) throw new Error('The provider did not answer')
    return lists('opus')
  })
  assert.deepEqual(
    phone.store.chats.map((chat) => chat.taskId),
    ['t0'],
  )
  await until(() => phone.store.modelLists.h?.state === 'failed', 'the failed read')
  works = true
  phone.store.readModelList('h')
  await until(() => phone.store.modelLists.h.state === 'ready', 'the models')
  assert.deepEqual(ids(phone), ['opus'])
})

test('models that never arrive hold nothing else back', async (t) => {
  const phone = await phoneWith(t, () => new Promise(() => {}))
  assert.equal(phone.store.chats.length, 1)
  assert.equal(phone.store.modelLists.h.state, 'loading')
  phone.store.readModelList('h')
  await wait(5)
  assert.equal(asked(phone), 1, 'one read at a time')
})

test('a failed or empty read keeps the models the phone has, and reconnecting reads them again', async (t) => {
  let answer = () => lists('opus')
  const phone = await phoneWith(t, () => answer())
  await until(() => ids(phone).length, 'the models')
  answer = () => {
    throw new Error('Connection lost')
  }
  await reconnect(phone)
  assert.deepEqual(ids(phone), ['opus'])
  answer = () => [{ provider: 'claude-code', models: [] }]
  await reconnect(phone)
  assert.deepEqual(ids(phone), ['opus'])
  answer = () => lists('sonnet')
  await reconnect(phone)
  await until(() => ids(phone)[0] === 'sonnet', 'the new models')
})
