import assert from 'node:assert/strict'
import test from 'node:test'
import { hostOf, phoneStore, transcriptOf, until, wait } from './storeHarness.mjs'

const ended = (at = Date.now()) => ({
  id: 'routine-run:r1:ended',
  taskId: 't0',
  title: 'Nightly',
  body: 'Finished',
  kind: 'finished',
  routineRun: 'r1',
  at,
})

async function phoneWith(t, notifications) {
  const host = hostOf([{ id: 't0', state: 'running', events: transcriptOf(5) }])
  const phone = await phoneStore(t, {
    answer: (method, args) =>
      method === 'settings.app.get' ? { notifications } : method === 'settings.models.get' ? null : host(method, args),
  })
  await until(() => phone.store.threadReads.h === 'read', 'the list')
  await until(() => phone.store.appPreferences.h, 'the choices')
  phone.push('notices:changed', [])
  await until(() => phone.store.notices.h, 'the notices')
  const idle = (extra) =>
    phone.push('agent:event', {
      sessionId: 's-t0',
      seq: 6,
      revision: 6,
      event: { kind: 'state', state: 'idle' },
      ...extra,
    })
  return { phone, idle, shown: () => phone.store.notifications.map((entry) => entry.title) }
}

test('a routine’s run is told of once, when all of it ended, with Finished work off', async (t) => {
  const { phone, idle, shown } = await phoneWith(t, { notifyFinished: false })
  idle({ routineRun: true })
  await wait(20)
  assert.deepEqual(shown(), [])
  const notice = ended()
  phone.push('notices:changed', [notice])
  await until(() => shown().length === 1, 'the run’s end')
  phone.store.dismissNotification(0)
  phone.push('notices:changed', [{ ...notice }])
  await wait(20)
  assert.deepEqual(shown(), [])
})

test('a routine’s run stays quiet with Routines off, and an ordinary thread with Finished work off', async (t) => {
  const { phone, idle, shown } = await phoneWith(t, { notifyFinished: false, notifyRoutines: false })
  phone.push('notices:changed', [ended()])
  idle()
  await wait(30)
  assert.deepEqual(shown(), [])
})
