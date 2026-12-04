import { expect, it } from 'vitest'
import { ownerIsLive } from '../src/runtimeOwner'

const bootedAtMs = 1_000_000

it('keeps the lock of a service that is running', () => {
  expect(ownerIsLive(634, bootedAtMs + 5000, { alive: () => true, bootedAtMs })).toBe(true)
})

it('clears the lock of a service that exited', () => {
  expect(ownerIsLive(634, bootedAtMs + 5000, { alive: () => false, bootedAtMs })).toBe(false)
})

it('clears a lock from before a restart even when another process now has its ID', () => {
  expect(ownerIsLive(634, bootedAtMs - 5000, { alive: () => true, bootedAtMs })).toBe(false)
})
