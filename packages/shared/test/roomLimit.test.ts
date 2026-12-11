import { describe, expect, it } from 'vitest'
import {
  CUT_HOLD_MS,
  DEFAULT_PEAKS,
  RAISE_AFTER_MS,
  commandClass,
  expectedPeak,
  heavyLimit,
  largestPeak,
  learnPeak,
  limitCeiling,
  memorySlots,
  parsePmset,
  powerCap,
  nextLimit,
  reserveBytes,
  roomLimit,
  strain,
  type LimitSignals,
  type RoomReading,
} from '../src/roomLimit'

const GB = 1024 ** 3
const calm: LimitSignals = { memory: false, swapBytesPerSecond: 0, cpu: false, pauseMs: 0 }
const reading = (over: Partial<RoomReading> = {}): RoomReading => ({
  totalBytes: 16 * GB,
  availableBytes: 8 * GB,
  cores: 10,
  agents: 0,
  growingBytes: 0,
  peaks: DEFAULT_PEAKS,
  ...over,
})

describe('learned peaks', () => {
  it('takes a larger measurement at once and forgets slowly', () => {
    const first = learnPeak(undefined, GB)
    expect(first).toEqual({ bytes: GB, samples: 1 })
    expect(learnPeak(first, 3 * GB).bytes).toBe(3 * GB)
    expect(learnPeak({ bytes: 2 * GB, samples: 5 }, GB).bytes).toBe(Math.round(1.9 * GB))
  })

  it('plans with the default until a measurement was seen three times, unless it is larger', () => {
    expect(expectedPeak(undefined, GB)).toBe(GB)
    expect(expectedPeak({ bytes: 0.3 * GB, samples: 2 }, GB)).toBe(GB)
    expect(expectedPeak({ bytes: 3 * GB, samples: 1 }, GB)).toBe(3 * GB)
    expect(expectedPeak({ bytes: 0.3 * GB, samples: 3 }, GB)).toBe(0.3 * GB)
  })

  it('plans for the largest of several projects', () => {
    expect(largestPeak([], GB)).toBe(GB)
    expect(largestPeak([{ bytes: 0.5 * GB, samples: 4 }, undefined, { bytes: 2 * GB, samples: 4 }], GB)).toBe(2 * GB)
  })

  it('files a command under its program and first word', () => {
    expect(commandClass('pnpm test --filter web')).toBe('pnpm test')
    expect(commandClass('CI=1 /usr/bin/xcodebuild build -scheme App')).toBe('xcodebuild build')
    expect(commandClass('  gradle  ')).toBe('gradle')
  })
})

describe('memory slots', () => {
  it('keeps an eighth of the host free, between 1 and 4 GB', () => {
    expect(reserveBytes(4 * GB)).toBe(GB)
    expect(reserveBytes(16 * GB)).toBe(2 * GB)
    expect(reserveBytes(128 * GB)).toBe(4 * GB)
  })

  it('counts the agents at work plus each peak that fits in what is spare', () => {
    expect(memorySlots(reading())).toBe(6)
    expect(memorySlots(reading({ agents: 3, availableBytes: 4.5 * GB }))).toBe(5)
    // What agents that just started will still grow by is not spare.
    expect(memorySlots(reading({ agents: 3, availableBytes: 4.5 * GB, growingBytes: 2 * GB }))).toBe(3)
    expect(memorySlots(reading({ availableBytes: GB }))).toBe(0)
  })

  it('fits more agents once they were measured to be small', () => {
    expect(memorySlots(reading({ peaks: { ...DEFAULT_PEAKS, agentBytes: 0.5 * GB } }))).toBe(12)
  })

  it('falls back to one for every 4 GB when memory cannot be read', () => {
    expect(memorySlots(reading({ availableBytes: null }))).toBe(4)
  })

  it('names what holds the ceiling', () => {
    expect(limitCeiling(reading())).toEqual({ limit: 6, reason: 'memory' })
    expect(limitCeiling(reading({ cores: 4 }))).toEqual({ limit: 4, reason: 'cores' })
    expect(limitCeiling(reading({ totalBytes: 128 * GB, availableBytes: 100 * GB, cores: 32 }))).toEqual({
      limit: 12,
      reason: 'top',
    })
    expect(limitCeiling(reading({ availableBytes: GB }))).toEqual({ limit: 2, reason: 'memory' })
  })
})

describe('strain', () => {
  it('names the costliest sign first', () => {
    expect(strain(calm)).toBeNull()
    expect(strain({ ...calm, cpu: true })).toBe('processor')
    expect(strain({ ...calm, cpu: true, pauseMs: 1500 })).toBe('responsiveness')
    expect(strain({ ...calm, pauseMs: 1500, swapBytesPerSecond: 20 * 1024 ** 2 })).toBe('swap')
    expect(strain({ ...calm, memory: true, swapBytesPerSecond: 20 * 1024 ** 2 })).toBe('memory')
  })
})

describe('the limit over time', () => {
  it('halves on memory strain, takes a quarter off for the processor, and never drops under two', () => {
    const start = { limit: 8, changedAt: 0, why: null }
    expect(nextLimit(start, { ...calm, memory: true }, 8, 1000)).toEqual({ limit: 4, changedAt: 1000, why: 'memory' })
    expect(nextLimit(start, { ...calm, cpu: true }, 8, 1000)).toEqual({ limit: 6, changedAt: 1000, why: 'processor' })
    expect(nextLimit({ limit: 2, changedAt: 0, why: null }, { ...calm, memory: true }, 8, 1000).limit).toBe(2)
  })

  it('does not cut twice within a minute', () => {
    const cut = nextLimit({ limit: 8, changedAt: 0, why: null }, { ...calm, memory: true }, 8, 1000)
    expect(nextLimit(cut, { ...calm, memory: true }, 8, 1000 + CUT_HOLD_MS - 1)).toEqual(cut)
    expect(nextLimit(cut, { ...calm, memory: true }, 8, 1000 + CUT_HOLD_MS).limit).toBe(2)
  })

  it('gives one slot back for each calm minute, up to the ceiling', () => {
    let state = { limit: 4, changedAt: 0, why: 'memory' as const }
    expect(nextLimit(state, calm, 6, RAISE_AFTER_MS - 1)).toEqual(state)
    state = nextLimit(state, calm, 6, RAISE_AFTER_MS) as typeof state
    expect(state).toEqual({ limit: 5, changedAt: RAISE_AFTER_MS, why: 'memory' })
    state = nextLimit(state, calm, 6, 2 * RAISE_AFTER_MS) as typeof state
    expect(state).toEqual({ limit: 6, changedAt: 2 * RAISE_AFTER_MS, why: null })
    expect(nextLimit(state, calm, 6, 9 * RAISE_AFTER_MS).limit).toBe(6)
  })

  it('follows a ceiling that dropped at once', () => {
    expect(nextLimit({ limit: 8, changedAt: 0, why: null }, calm, 3, 10).limit).toBe(3)
  })
})

describe('the limit in force', () => {
  it('is the ceiling while calm and the cut limit, with its reason, after strain', () => {
    expect(roomLimit(reading(), { limit: 6, changedAt: 0, why: null })).toEqual({ limit: 6, reason: 'memory' })
    expect(roomLimit(reading(), { limit: 3, changedAt: 0, why: 'processor' })).toEqual({
      limit: 3,
      reason: 'processor',
    })
  })

  it("never goes above the person's own limit, and still goes below it", () => {
    expect(roomLimit(reading(), { limit: 6, changedAt: 0, why: null }, 4)).toEqual({ limit: 4, reason: 'chosen' })
    expect(roomLimit(reading(), { limit: 6, changedAt: 0, why: null }, 10)).toEqual({ limit: 6, reason: 'memory' })
    expect(roomLimit(reading(), { limit: 3, changedAt: 0, why: 'swap' }, 5)).toEqual({ limit: 3, reason: 'swap' })
  })
})

describe('heavy commands', () => {
  const host = { totalBytes: 16 * GB, availableBytes: 8 * GB, cores: 10, peaks: DEFAULT_PEAKS, running: 0 }

  it('runs a quarter of the cores while memory allows', () => {
    expect(heavyLimit(host, null)).toEqual({ limit: 2, reason: 'cores' })
    expect(heavyLimit({ ...host, cores: 32, totalBytes: 64 * GB, availableBytes: 40 * GB }, null).limit).toBe(8)
  })

  it('runs fewer when their measured peak does not fit, and always one', () => {
    expect(heavyLimit({ ...host, availableBytes: 4.5 * GB }, null)).toEqual({ limit: 1, reason: 'memory' })
    expect(heavyLimit({ ...host, availableBytes: GB }, null)).toEqual({ limit: 1, reason: 'memory' })
    // One already running took its memory, so it still counts.
    expect(heavyLimit({ ...host, availableBytes: 4.5 * GB, running: 1 }, null)).toEqual({ limit: 2, reason: 'cores' })
  })

  it('runs one at a time while the host is strained', () => {
    expect(heavyLimit(host, 'processor')).toEqual({ limit: 1, reason: 'processor' })
  })

  it("keeps to the person's own limit", () => {
    expect(heavyLimit(host, null, 1)).toEqual({ limit: 1, reason: 'chosen' })
    expect(heavyLimit(host, null, 6)).toEqual({ limit: 2, reason: 'cores' })
  })
})

describe('power', () => {
  it('reads the power source and the speed limit from pmset', () => {
    expect(parsePmset("Now drawing from 'AC Power'", 'Note: No thermal warning level has been recorded')).toEqual({
      battery: false,
    })
    expect(
      parsePmset(
        "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t80%; discharging",
        'CPU_Scheduler_Limit \t= 100\nCPU_Available_CPUs \t= 8\nCPU_Speed_Limit \t= 60',
      ),
    ).toEqual({ battery: true, speedLimit: 60 })
    expect(parsePmset('', '')).toBeNull()
  })

  it('runs two agents and one heavy command on battery, half when throttled, and nothing less otherwise', () => {
    expect(powerCap({ battery: true }, 8)).toEqual({ limit: 2, reason: 'battery', heavy: 1 })
    expect(powerCap({ battery: false, speedLimit: 50 }, 8)).toEqual({ limit: 4, reason: 'thermal', heavy: 1 })
    expect(powerCap({ battery: false, speedLimit: 50 }, 3)).toEqual({ limit: 2, reason: 'thermal', heavy: 1 })
    expect(powerCap({ battery: false, speedLimit: 100 }, 8)).toBeNull()
    expect(powerCap(null, 8)).toBeNull()
  })
})
