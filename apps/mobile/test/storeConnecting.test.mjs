import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hostOf, phoneStore, until, wait } from './storeHarness.mjs'

/** The store with one saved host, and every status it went through; `reach.able` is whether the host answers. */
async function opened(t, reach, options = {}) {
  const seen = []
  const host = hostOf([])
  const app = await phoneStore(t, {
    answer: (method, args) => {
      if (!reach.able) throw new Error('Host unreachable')
      return host(method, args)
    },
    within: (load, React) => {
      const Watch = () => {
        const { status, error } = load('runtime/store').useStore().computers[0]
        if (seen.at(-1) !== status) seen.push(status)
        if (status === 'connecting') assert.equal(error, undefined, 'a host still connecting shows no failure')
        return null
      }
      return React.createElement(Watch)
    },
    ...options,
  })
  return { app, seen, status: () => app.store.computers[0].status }
}

test('a host that does not answer at first is Connecting until it does, and never Offline', async (t) => {
  const reach = { able: false }
  const { app, seen, status } = await opened(t, reach)
  await until(() => app.calls.length > 0, 'the first try')
  await wait(50)
  assert.equal(status(), 'connecting')
  reach.able = true
  await until(() => status() === 'online', 'the host', 10_000)
  assert.deepEqual(seen, ['connecting', 'online'])
})

test('a phone without a network says Offline at once, and connects again as soon as it has one', async (t) => {
  const reach = { able: false }
  const { app, seen, status } = await opened(t, reach, { network: false })
  await until(() => status() === 'offline', 'the host to read Offline', 1000)
  app.network(true)
  await until(() => status() === 'connecting', 'a new try', 1000)
  app.network(false)
  await until(() => status() === 'offline', 'the host to read Offline again', 1000)
  reach.able = true
  app.network(true)
  await until(() => status() === 'online', 'the host', 10_000)
  assert.equal(seen[0], 'connecting')
})

test('a phone opened again gives its hosts their time to answer', async (t) => {
  const reach = { able: true }
  const { app, seen, status } = await opened(t, reach)
  await until(() => status() === 'online', 'the host')
  app.app('background')
  reach.able = false
  app.app('active')
  await wait(100)
  assert.notEqual(status(), 'offline')
  assert.ok(!seen.includes('offline'))
})
