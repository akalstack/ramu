import { expect, it } from 'vitest'
import { streamShare } from '../src/agent/streamShare'

async function* queued(count: number) {
  for (let index = 0; index < count; index++) yield index
}

it('lets the host’s waiting work run while one stream works through a backlog', async () => {
  let clock = 0
  const slice = streamShare(8, () => clock)
  const order: string[] = []
  setImmediate(() => order.push('other thread'))
  for await (const index of queued(20)) {
    await slice.share()
    order.push(`message ${index}`)
    clock += 1
  }
  // Eight messages fit in the slice; the other thread's work runs before the ninth.
  expect(order.indexOf('other thread')).toBe(8)
  expect(order.filter((entry) => entry.startsWith('message'))).toHaveLength(20)
})

it('takes a queued stream in one go while it stays within its slice', async () => {
  const slice = streamShare(8, () => 0)
  let other = false
  setImmediate(() => (other = true))
  for await (const _ of queued(100)) expect(slice.share()).toBeUndefined()
  expect(other).toBe(false)
})
