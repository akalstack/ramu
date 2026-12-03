import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hostSyncing, syncingHosts } from '../src/workspace/hostSync'

describe('host syncing label', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('clears when the read ends', async () => {
    let finish = () => {}
    hostSyncing('a', new Promise<void>((resolve) => (finish = resolve)), 1000)
    expect(syncingHosts().has('a')).toBe(true)
    finish()
    await vi.advanceTimersByTimeAsync(0)
    expect(syncingHosts().has('a')).toBe(false)
  })

  it('clears after the limit when a read never ends', async () => {
    hostSyncing('b', new Promise(() => {}), 1000)
    await vi.advanceTimersByTimeAsync(999)
    expect(syncingHosts().has('b')).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(syncingHosts().has('b')).toBe(false)
  })

  it('stays while an overlapping read is still going, and counts a read that ends after its limit once', async () => {
    let finish = () => {}
    hostSyncing('c', new Promise<void>((resolve) => (finish = resolve)), 1000)
    hostSyncing('c', new Promise(() => {}), 5000)
    await vi.advanceTimersByTimeAsync(1000)
    expect(syncingHosts().has('c')).toBe(true)
    finish()
    await vi.advanceTimersByTimeAsync(0)
    expect(syncingHosts().has('c')).toBe(true)
    await vi.advanceTimersByTimeAsync(4000)
    expect(syncingHosts().has('c')).toBe(false)
  })
})
