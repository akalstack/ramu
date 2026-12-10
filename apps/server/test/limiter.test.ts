import { expect, it } from 'vitest'
import { limiter } from '../src/eachLimited'

it('runs at most the limit at once, hands each freed place to the next in line, and passes results and failures on', async () => {
  const read = limiter(2)
  let running = 0
  let most = 0
  const gates: (() => void)[] = []
  const job = (value: number) =>
    read(async () => {
      running++
      most = Math.max(most, running)
      await new Promise<void>((resolve) => gates.push(resolve))
      running--
      if (value < 0) throw new Error('failed')
      return value
    })
  const results = [job(1), job(-1), job(3), job(4)]
  const settled = Promise.allSettled(results)
  while (gates.length || running) {
    await new Promise((resolve) => setImmediate(resolve))
    gates.shift()?.()
  }
  const outcome = await settled
  expect(most).toBe(2)
  expect(outcome.map((entry) => (entry.status === 'fulfilled' ? entry.value : 'failed'))).toEqual([1, 'failed', 3, 4])
  // A newcomer after everything settled starts at once.
  const late = read(async () => 'late')
  expect(await late).toBe('late')
})
