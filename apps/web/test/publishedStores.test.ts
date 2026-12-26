import { expect, it, vi } from 'vitest'
import { createPublishedStores } from '../src/workspace/publishedStores'

it('gives a row that kept the module from before a hot reload the store published after it', () => {
  const before = createPublishedStores<string>('test-rows', true)
  const drawn = vi.fn()
  before.subscribe(drawn)
  before.publish('own', 'store')
  // The reload runs the module again: the old provider withdraws its store and the new one publishes its own.
  const after = createPublishedStores<string>('test-rows', true)
  before.publish('own', null)
  after.publish('own', 'store again')
  expect(before.get('own')).toBe('store again')
  expect(drawn).toHaveBeenCalledTimes(3)
})

it('keeps the stores and the shells apart, and starts empty each time in a build', () => {
  createPublishedStores<string>('test-a', true).publish('own', 'a')
  expect(createPublishedStores<string>('test-b', true).has('own')).toBe(false)
  createPublishedStores<string>('test-c', false).publish('own', 'c')
  expect(createPublishedStores<string>('test-c', false).has('own')).toBe(false)
})

it('tells its followers only about a change', () => {
  const stores = createPublishedStores<string>('test-changes', false)
  const drawn = vi.fn()
  const stop = stores.subscribe(drawn)
  stores.publish('own', 'a')
  stores.publish('own', 'a')
  stores.publish('gone', null)
  expect([drawn.mock.calls.length, stores.version()]).toEqual([1, 1])
  stop()
  stores.publish('own', null)
  expect(drawn).toHaveBeenCalledTimes(1)
  expect(stores.entries()).toEqual([])
})
