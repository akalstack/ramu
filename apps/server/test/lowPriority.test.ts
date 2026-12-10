import { getPriority } from 'node:os'
import { once } from 'node:events'
import { expect, it } from 'vitest'
import { spawnProvider } from '../src/agent/spawnWorker'
import { AGENT_NICE } from '../src/agent/lowPriority'

it.skipIf(process.platform === 'win32')('starts an agent’s process below the person’s own apps', async () => {
  const child = spawnProvider('sleep', ['2'], { stderr: false })
  await once(child, 'spawn')
  // The priority is set as the spawn event is handled; the next turn of the loop sees it.
  await new Promise((done) => setImmediate(done))
  expect(getPriority(child.pid)).toBe(AGENT_NICE)
  child.kill('SIGKILL')
  await once(child, 'close')
})
