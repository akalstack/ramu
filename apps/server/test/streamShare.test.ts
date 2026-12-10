import { expect, it } from 'vitest'
import { STREAM_PROMOTE_MS, StreamTurns, streamShare } from '../src/agent/streamShare'

async function* queued(count: number) {
  for (let index = 0; index < count; index++) yield index
}

it('lets the host’s waiting work run while one stream works through a backlog', async () => {
  let clock = 0
  const now = () => clock
  const slice = streamShare('s', { sliceMs: 8, now, turns: new StreamTurns(now) })
  const order: string[] = []
  setImmediate(() => order.push('other thread'))
  for await (const index of queued(20)) {
    const turn = slice.share()
    if (turn) await turn
    order.push(`message ${index}`)
    clock += 1
  }
  // Eight messages fit in the slice; the other thread's work runs before the ninth.
  expect(order.indexOf('other thread')).toBe(8)
  expect(order.filter((entry) => entry.startsWith('message'))).toHaveLength(20)
})

it('takes a queued stream in one go while it stays within its slice', async () => {
  const slice = streamShare('s', { sliceMs: 8, now: () => 0 })
  let other = false
  setImmediate(() => (other = true))
  for await (const _ of queued(100)) expect(slice.share()).toBeUndefined()
  expect(other).toBe(false)
})

/** Three streams past their slice at once: which order their next turns come in. */
async function turnOrder(turns: StreamTurns, streams: { name: string; subAgent?: boolean }[]): Promise<string[]> {
  const order: string[] = []
  let clock = 0
  const now = () => clock
  const slices = streams.map(({ name, subAgent }) => ({
    name,
    slice: streamShare(name, { subAgent, sliceMs: 8, now, turns }),
  }))
  clock = 10
  await Promise.all(slices.map(({ name, slice }) => slice.share()!.then(() => order.push(name))))
  return order
}

it('gives the thread on screen its turn first, then main threads, then sub-agents', async () => {
  const turns = new StreamTurns(() => 0)
  turns.onScreen = (id) => id === 'open'
  const order = await turnOrder(turns, [{ name: 'helper', subAgent: true }, { name: 'main' }, { name: 'open' }])
  expect(order).toEqual(['open', 'main', 'helper'])
})

it('lets a sub-agent kept waiting past the promotion time go first', async () => {
  let clock = 0
  const turns = new StreamTurns(() => clock)
  const order: string[] = []
  // Each stream's own clock is past its slice from the first message.
  let ran = 0
  const running = () => (ran += 10)
  const helper = streamShare('helper', { subAgent: true, sliceMs: 8, now: running, turns })
  const waited = helper.share()!.then(() => order.push('helper'))
  // The helper has waited its promotion time by the time the main thread asks for a turn.
  clock = STREAM_PROMOTE_MS
  const main = streamShare('main', { sliceMs: 8, now: running, turns })
  await Promise.all([waited, main.share()!.then(() => order.push('main'))])
  expect(order).toEqual(['helper', 'main'])
})
