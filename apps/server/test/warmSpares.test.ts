import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SPARE_IDLE_MS, SPARE_MEMORY_FLOOR, WarmSpares } from '../src/agent/warmSpares'

const spare = (name: string, closed: string[]) => ({ name, close: () => void closed.push(name) })

let closed: string[]
let enabled: boolean
let available: number
let pool: WarmSpares<ReturnType<typeof spare>>
beforeEach(() => {
  vi.useFakeTimers()
  closed = []
  enabled = true
  available = SPARE_MEMORY_FLOOR * 4
  pool = new WarmSpares({ enabled: () => enabled, availableMemory: async () => available })
})
afterEach(() => {
  pool.close()
  vi.useRealTimers()
})

describe('warm helper spares', () => {
  it('hands a spare to one matching helper only, and keeps one per provider', async () => {
    await pool.fill('claude-code', 'a', async () => spare('first', closed))
    // A start for the same launch while one is parked starts nothing more.
    const start = vi.fn(async () => spare('again', closed))
    await pool.fill('claude-code', 'a', start)
    expect(start).not.toHaveBeenCalled()
    // A newer launch replaces the parked one; another provider keeps its own.
    await pool.fill('claude-code', 'b', async () => spare('second', closed))
    await pool.fill('codex', 'a', async () => spare('codex', closed))
    expect(closed).toEqual(['first'])
    expect(pool.take('claude-code', 'a')).toBeNull()
    expect(pool.take('claude-code', 'b')?.name).toBe('second')
    // Taken means gone: a second helper never shares it.
    expect(pool.take('claude-code', 'b')).toBeNull()
    expect(pool.has('codex')).toBe(true)
  })

  it('lets an unused spare go after the idle time', async () => {
    await pool.fill('claude-code', 'a', async () => spare('idle', closed))
    vi.advanceTimersByTime(SPARE_IDLE_MS - 1)
    expect(pool.has('claude-code')).toBe(true)
    vi.advanceTimersByTime(1)
    expect(pool.has('claude-code')).toBe(false)
    expect(closed).toEqual(['idle'])
  })

  it('parks nothing while memory is short, and lets a parked spare go when it runs short', async () => {
    available = SPARE_MEMORY_FLOOR - 1
    const start = vi.fn(async () => spare('never', closed))
    await pool.fill('claude-code', 'a', start)
    expect(start).not.toHaveBeenCalled()
    available = SPARE_MEMORY_FLOOR * 4
    await pool.fill('claude-code', 'a', async () => spare('parked', closed))
    available = SPARE_MEMORY_FLOOR - 1
    await pool.check()
    expect(pool.has('claude-code')).toBe(false)
    expect(closed).toEqual(['parked'])
  })

  it('with the setting off, parks nothing, hands nothing out and lets a parked spare go', async () => {
    await pool.fill('claude-code', 'a', async () => spare('parked', closed))
    enabled = false
    expect(pool.take('claude-code', 'a')).toBeNull()
    const start = vi.fn(async () => spare('never', closed))
    await pool.fill('codex', 'a', start)
    expect(start).not.toHaveBeenCalled()
    await pool.check()
    expect(closed).toEqual(['parked'])
  })

  it('closes a spare that finished starting after the service began to stop, and parks none after', async () => {
    let finish: ((value: ReturnType<typeof spare>) => void) | undefined
    const filling = pool.fill('claude-code', 'a', () => new Promise((resolve) => (finish = resolve)))
    await vi.waitFor(() => expect(finish).toBeDefined())
    pool.close()
    finish!(spare('late', closed))
    await filling
    expect(closed).toEqual(['late'])
    const start = vi.fn(async () => spare('never', closed))
    await pool.fill('claude-code', 'a', start)
    expect(start).not.toHaveBeenCalled()
  })
})
