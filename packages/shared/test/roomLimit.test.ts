import { describe, expect, it } from 'vitest'
import {
  CUT_HOLD_MS,
  GROW_AFTER_MS,
  GROW_HOLD_AFTER_CUT_MS,
  LIMIT_TOP,
  RAISE_AFTER_MS,
  START_NOW_WINDOW_MS,
  commandClass,
  expectedPeak,
  growCalm,
  growCeiling,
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
  suggestAutomatic,
  trustedPeak,
  type LimitGrowth,
  type LimitSignals,
  type LimitState,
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
    expect(nextLimit(start, { ...calm, memory: true }, 8, 1000)).toEqual({
      limit: 4,
      changedAt: 1000,
      why: 'memory',
      cutAt: 1000,
    })
    expect(nextLimit(start, { ...calm, pauseMs: 1500 }, 8, 1000)).toEqual({
      limit: 6,
      changedAt: 1000,
      why: 'responsiveness',
      cutAt: 1000,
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
    expect(roomLimit(reading(), { limit: 2, changedAt: 0, why: 'swap' })).toEqual({
      limit: 2,
      reason: 'swap',
      moved: 'lowered',
    })
  })

  it("never goes above the person's own limit, and still goes below it", () => {
    expect(roomLimit(reading(), { limit: 4, changedAt: 0, why: null }, 3)).toEqual({ limit: 3, reason: 'chosen' })
    expect(roomLimit(reading(), { limit: 4, changedAt: 0, why: null }, 10)).toEqual({ limit: 4, reason: 'memory' })
    expect(roomLimit(reading(), { limit: 2, changedAt: 0, why: 'swap' }, 3)).toEqual({
      limit: 2,
      reason: 'swap',
      moved: 'lowered',
    })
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

const MB = 1024 ** 2
const TICK = 10_000
/** A macOS host reading calm: pressure normal, swap measured and still. */
const mac: LimitSignals = { ...calm, level: 'normal', swapMeasured: true }

/**
 * Runs `ms` of readings every ten seconds from `state`, as the limit keeper does, with the host's ceiling and the most
 * the measured agents allow, reading `signals` (or what it gives at that moment) and full whenever `full` says so.
 */
function run(
  state: LimitState,
  ms: number,
  host: { ceiling: number; stretch: number },
  signals: LimitSignals | ((at: number) => LimitSignals) = mac,
  full: (state: LimitState) => boolean = () => true,
  from = state.changedAt,
): LimitState {
  let at = from
  for (let end = from + ms; at < end;) {
    at += TICK
    const growth: LimitGrowth = { stretch: host.stretch, full: full(state) }
    state = nextLimit(state, typeof signals === 'function' ? signals(at) : signals, host.ceiling, at, growth)
  }
  return state
}

describe('rising above the ceiling', () => {
  // The host this was seen on: 16 GB and 10 cores, nine agents of about 600 MB at normal pressure.
  const observed = reading({ measuredAgentBytes: 600 * MB })

  it('needs a trusted measurement: with none the limit stays at what the host size allows', () => {
    expect(growCeiling(reading())).toBeNull()
    expect(run({ limit: 4, changedAt: 0, why: null }, 4 * 3600_000, { ceiling: 4, stretch: 4 }).limit).toBe(4)
    expect(roomLimit(reading(), { limit: 9, changedAt: 0, why: null })).toEqual({ limit: 4, reason: 'memory' })
  })

  it('is bounded by measured agents beside the reserve, the cores and the top, on 8, 16 and 64 GB hosts', () => {
    // 16 GB: 14 GB beside the reserve holds 23 agents of 600 MB, so the 10 cores bound it.
    expect(growCeiling(observed)).toBe(10)
    // 8 GB: 7 GB holds 11, so its 8 cores bound it; agents of 3 GB fit only two, its static limit.
    expect(growCeiling(reading({ totalBytes: 8 * GB, cores: 8, measuredAgentBytes: 600 * MB }))).toBe(8)
    expect(growCeiling(reading({ totalBytes: 8 * GB, cores: 8, measuredAgentBytes: 3 * GB }))).toBe(2)
    // 64 GB with 16 cores already starts at the top, and measuring never takes it past it.
    expect(staticLimit(64 * GB, 16).limit).toBe(LIMIT_TOP)
    expect(growCeiling(reading({ totalBytes: 64 * GB, cores: 16, measuredAgentBytes: 300 * MB }))).toBe(LIMIT_TOP)
    expect(
      run({ limit: 12, changedAt: 0, why: null }, 3600_000, { ceiling: 12, stretch: growCeiling(observed)! + 12 })
        .limit,
    ).toBe(LIMIT_TOP)
  })

  it('rises one slot per five calm, full minutes up to the bound, and says what raised it', () => {
    const host = { ceiling: 4, stretch: growCeiling(observed)! }
    const start: LimitState = { limit: 4, changedAt: 0, why: null }
    expect(run(start, GROW_AFTER_MS, host).limit).toBe(4)
    expect(run(start, GROW_AFTER_MS + TICK, host).limit).toBe(5)
    expect(run(start, 3 * GROW_AFTER_MS + 3 * TICK, host).limit).toBe(7)
    const top = run(start, 4 * 3600_000, host)
    expect(top.limit).toBe(10)
    expect(roomLimit(observed, top)).toEqual({ limit: 10, reason: 'measured', moved: 'raised', agentBytes: 600 * MB })
    // The person's own limit still caps it.
    expect(roomLimit(observed, top, 6)).toEqual({ limit: 6, reason: 'chosen' })
  })

  it('only counts calm while the slots are in use', () => {
    const host = { ceiling: 4, stretch: 10 }
    expect(run({ limit: 4, changedAt: 0, why: null }, 3600_000, host, mac, () => false).limit).toBe(4)
    // Running one short of the limit now and then does not lose the calm already counted.
    let reads = 0
    const mostly = () => ++reads % 6 !== 0
    expect(run({ limit: 4, changedAt: 0, why: null }, GROW_AFTER_MS + 2 * TICK, host, mac, mostly).limit).toBe(5)
  })

  it('holds between calm and strain, and starts counting again once calm', () => {
    const host = { ceiling: 4, stretch: 10 }
    const warm = { ...mac, swapBytesPerSecond: 4 * MB }
    expect(growCalm(warm)).toBe(false)
    expect(strain(warm)).toBeNull()
    expect(run({ limit: 6, changedAt: 0, why: null }, 3600_000, host, warm)).toMatchObject({ limit: 6, why: null })
    // Four calm minutes, one warm reading, four calm minutes: never five in a row, so it does not rise.
    const blip = (at: number) => (at === 4 * 60_000 ? warm : mac)
    expect(run({ limit: 6, changedAt: 0, why: null }, 8 * 60_000, host, blip).limit).toBe(6)
    for (const held of [
      { ...mac, pauseMs: 600 },
      { ...mac, cpu: true },
      { ...mac, level: 'warn' as const, memory: false },
    ])
      expect(run({ limit: 6, changedAt: 0, why: null }, 3600_000, host, held).limit).toBe(6)
  })

  it('backs off at once on strain and waits a quarter hour before rising again', () => {
    const host = { ceiling: 4, stretch: 10 }
    const high: LimitState = { limit: 8, changedAt: 0, why: null }
    const swapping = { ...mac, swapBytesPerSecond: 20 * MB }
    const cut = nextLimit(high, swapping, 4, TICK, { stretch: 10, full: true })
    // The raised slots go first, then the usual half of the ceiling.
    expect(cut).toMatchObject({ limit: 2, why: 'swap', cutAt: TICK })
    expect(roomLimit(observed, { limit: 2, changedAt: TICK, why: 'swap' })).toMatchObject({ moved: 'lowered' })
    // Calm again right away: the limit is at its ceiling, but rises above it only after the hold.
    const held = run(cut, GROW_HOLD_AFTER_CUT_MS - TICK, host, mac, () => true, TICK)
    // The usual calm minutes give the ceiling back.
    expect(held.limit).toBe(4)
    const after = run(held, GROW_AFTER_MS, host, mac, () => true, GROW_HOLD_AFTER_CUT_MS)
    expect(after.limit).toBe(5)
    // A pause of the service takes a quarter off the ceiling too.
    const paused = nextLimit(high, { ...mac, pauseMs: 1500 }, 4, TICK, { stretch: 10, full: true })
    expect(paused.limit).toBe(3)
  })

  it('drops at once to a bound that shrank, such as when a heavier project starts working', () => {
    const raised: LimitState = { limit: 9, changedAt: 0, why: null }
    expect(nextLimit(raised, mac, 4, TICK, { stretch: 5, full: true }).limit).toBe(5)
    expect(nextLimit(raised, mac, 4, TICK).limit).toBe(4)
  })

  it('never rises where the platform gives no pressure level or no swap rate (Linux, Windows)', () => {
    const host = { ceiling: 4, stretch: 10 }
    const linux: LimitSignals = { ...calm, level: null, swapMeasured: true }
    const windows: LimitSignals = { ...calm, level: null, swapMeasured: false }
    const noSwap: LimitSignals = { ...mac, swapMeasured: false }
    for (const signals of [linux, windows, noSwap, calm])
      expect(run({ limit: 4, changedAt: 0, why: null }, 3600_000, host, signals).limit).toBe(4)
    // Strain still cuts there, as before.
    expect(nextLimit({ limit: 4, changedAt: 0, why: null }, { ...linux, memory: true }, 4, TICK).limit).toBe(2)
  })

  it('leaves heavy commands where they were', () => {
    const big = { totalBytes: 16 * GB, cores: 10, measuredHeavyBytes: null }
    expect(heavyLimit(big, null)).toEqual({ limit: 2, reason: 'cores' })
  })
})

describe('suggesting Automatic', () => {
  const base = { chosen: 3, automatic: 4, startNowAt: [1, 2, 3], strained: false, dismissed: false, now: 10 }

  it('suggests it after three Start now presses within half an hour on a calm host', () => {
    expect(suggestAutomatic(base)).toBe(true)
    expect(suggestAutomatic({ ...base, startNowAt: [1, 2] })).toBe(false)
    expect(suggestAutomatic({ ...base, now: 2 + START_NOW_WINDOW_MS })).toBe(false)
  })

  it('does not suggest it on Automatic, once dismissed, under strain, or when Automatic would run fewer', () => {
    expect(suggestAutomatic({ ...base, chosen: null })).toBe(false)
    expect(suggestAutomatic({ ...base, dismissed: true })).toBe(false)
    expect(suggestAutomatic({ ...base, strained: true })).toBe(false)
    expect(suggestAutomatic({ ...base, chosen: 8 })).toBe(false)
  })
})
