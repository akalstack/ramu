import { describe, expect, it } from 'vitest'
import {
  CUT_HOLD_MS,
  RAISE_AFTER_MS,
  commandClass,
  expectedPeak,
  heavyLimit,
  largestPeak,
  learnPeak,
  limitCeiling,
  memoryPressureLevel,
  parsePmset,
  powerCap,
  nextLimit,
  reserveBytes,
  roomLimit,
  staticLimit,
  strain,
  trustedPeak,
  type LimitSignals,
  type RoomReading,
} from '../src/roomLimit'

const GB = 1024 ** 3
const calm: LimitSignals = { memory: false, swapBytesPerSecond: 0, cpu: false, pauseMs: 0 }
const reading = (over: Partial<RoomReading> = {}): RoomReading => ({
  totalBytes: 16 * GB,
  cores: 10,
  measuredAgentBytes: null,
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

describe('the ceiling', () => {
  it('keeps an eighth of the host free, between 1 and 4 GB', () => {
    expect(reserveBytes(4 * GB)).toBe(GB)
    expect(reserveBytes(16 * GB)).toBe(2 * GB)
    expect(reserveBytes(128 * GB)).toBe(4 * GB)
  })

  it('starts from a slot per 4 GB, no more than the cores, whatever memory is in use', () => {
    expect(staticLimit(16 * GB, 10)).toEqual({ limit: 4, reason: 'memory' })
    expect(staticLimit(64 * GB, 8)).toEqual({ limit: 8, reason: 'cores' })
    expect(staticLimit(256 * GB, 64)).toEqual({ limit: 12, reason: 'top' })
    expect(staticLimit(4 * GB, 4)).toEqual({ limit: 2, reason: 'memory' })
    // The 16 GB Mac of the stress runs: four, as the fixed limit was, though little memory read as available.
    expect(limitCeiling(reading())).toEqual({ limit: 4, reason: 'memory' })
  })

  it('is lowered by a trusted measurement that does not fit, and never raised by one', () => {
    expect(limitCeiling(reading({ measuredAgentBytes: 3.5 * GB }))).toEqual({ limit: 4, reason: 'memory' })
    expect(limitCeiling(reading({ measuredAgentBytes: 5 * GB }))).toEqual({ limit: 2, reason: 'memory' })
    expect(limitCeiling(reading({ measuredAgentBytes: 0.3 * GB }))).toEqual({ limit: 4, reason: 'memory' })
    expect(limitCeiling(reading({ totalBytes: 64 * GB, cores: 8, measuredAgentBytes: 10 * GB }))).toEqual({
      limit: 6,
      reason: 'memory',
    })
  })

  it('trusts a measurement only once it was seen three times', () => {
    expect(trustedPeak([])).toBeNull()
    expect(trustedPeak([{ bytes: 5 * GB, samples: 2 }, undefined])).toBeNull()
    expect(
      trustedPeak([
        { bytes: GB, samples: 3 },
        { bytes: 2 * GB, samples: 5 },
      ]),
    ).toBe(2 * GB)
  })
})

describe('memory pressure level', () => {
  it("reads macOS's level", () => {
    expect(memoryPressureLevel('1\n')).toBe('normal')
    expect(memoryPressureLevel('2')).toBe('warn')
    expect(memoryPressureLevel('4')).toBe('critical')
    expect(memoryPressureLevel('')).toBeNull()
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
  it('halves on memory strain, takes a quarter off for service pauses, and never drops under two', () => {
    const start = { limit: 8, changedAt: 0, why: null }
    expect(nextLimit(start, { ...calm, memory: true }, 8, 1000)).toEqual({ limit: 4, changedAt: 1000, why: 'memory' })
    expect(nextLimit(start, { ...calm, pauseMs: 1500 }, 8, 1000)).toEqual({
      limit: 6,
      changedAt: 1000,
      why: 'responsiveness',
    })
    // A busy processor alone does not cut agents: the heavy line and the pauser hold what keeps it busy.
    expect(nextLimit(start, { ...calm, cpu: true }, 8, 1000)).toEqual(start)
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
    expect(roomLimit(reading(), { limit: 4, changedAt: 0, why: null })).toEqual({ limit: 4, reason: 'memory' })
    expect(roomLimit(reading(), { limit: 2, changedAt: 0, why: 'swap' })).toEqual({ limit: 2, reason: 'swap' })
  })

  it("never goes above the person's own limit, and still goes below it", () => {
    expect(roomLimit(reading(), { limit: 4, changedAt: 0, why: null }, 3)).toEqual({ limit: 3, reason: 'chosen' })
    expect(roomLimit(reading(), { limit: 4, changedAt: 0, why: null }, 10)).toEqual({ limit: 4, reason: 'memory' })
    expect(roomLimit(reading(), { limit: 2, changedAt: 0, why: 'swap' }, 3)).toEqual({ limit: 2, reason: 'swap' })
  })
})

describe('heavy commands', () => {
  const host = { totalBytes: 16 * GB, cores: 10, measuredHeavyBytes: null }

  it('runs a quarter of the cores until they were measured, whatever memory is in use', () => {
    expect(heavyLimit(host, null)).toEqual({ limit: 2, reason: 'cores' })
    expect(heavyLimit({ ...host, cores: 32, totalBytes: 64 * GB }, null).limit).toBe(8)
  })

  it('runs fewer once their measured peak does not fit beside the reserve, and always one', () => {
    expect(heavyLimit({ ...host, measuredHeavyBytes: 10 * GB }, null)).toEqual({ limit: 1, reason: 'memory' })
    expect(heavyLimit({ ...host, measuredHeavyBytes: 2 * GB }, null)).toEqual({ limit: 2, reason: 'cores' })
  })

  it('runs one at a time while the host is strained, a busy processor included', () => {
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
