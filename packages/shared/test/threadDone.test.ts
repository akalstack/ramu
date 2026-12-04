import { expect, it } from 'vitest'
import { combinedImpact, doneStopsWork, markDoneArgs } from '../src/chat/threadDone'

const idle = { commands: 0, helpers: 0, computer: false, browserTabs: 0, servers: 0, turn: false }

it('asks before a working turn stops, and names the stop only when the turn works', () => {
  expect(doneStopsWork(idle)).toBe(false)
  expect(doneStopsWork({ ...idle, turn: true })).toBe(true)
  expect(doneStopsWork(combinedImpact([idle, { ...idle, turn: true }]))).toBe(true)
  expect(markDoneArgs('task', idle)).toEqual(['task', true, false])
  expect(markDoneArgs('task', { ...idle, turn: true })).toEqual(['task', true, true])
})
