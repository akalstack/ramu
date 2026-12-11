// How many agents and heavy commands a host takes right now on Automatic. It starts from what the host's size allows
// (a slot per 4 GB, no more than its cores), lowers that ceiling once its work was measured to need more, and backs off
// only on real signs of strain. Pure, so the service only feeds it readings and tests need no host.

const GB = 1024 ** 3
const MB = 1024 ** 2

/** The fewest agents Automatic allows: a person with two threads waiting must never see neither start. */
export const LIMIT_FLOOR = 2
/** The most agents Automatic allows, whatever the host has free. */
export const LIMIT_TOP = 12

/** What one agent, one heavy command and one booted test device hold at their peak, in bytes. */
export interface RoomPeaks {
  agentBytes: number
  heavyBytes: number
  deviceBytes: number
}

/**
 * What each is assumed to hold before this host has measured its own: an agent with its tool servers about a gigabyte,
 * a build or test suite two, a simulator three. Only for planning and the panel: the limits never start lower because
 * of them, only because of a measurement (`trustedPeak`).
 */
export const DEFAULT_PEAKS: RoomPeaks = { agentBytes: GB, heavyBytes: 2 * GB, deviceBytes: 3 * GB }

/** A measured peak and how many times it was measured. */
export interface PeakStat {
  bytes: number
  samples: number
}

/** A measurement counts once it was seen this often; before that the default stands unless the measurement is larger. */
export const PEAK_TRUSTED_SAMPLES = 3
const PEAK_FLOOR = 64 * MB
const PEAK_TOP = 16 * GB

/**
 * The peak after one more measurement: a larger one replaces it at once, a smaller one pulls it down by a tenth of the
 * difference, so one quiet run does not make the host forget what the project's test suite takes.
 */
export function learnPeak(stat: PeakStat | undefined, observedBytes: number): PeakStat {
  const observed = Math.min(PEAK_TOP, Math.max(0, observedBytes))
  if (!stat) return { bytes: Math.round(observed), samples: 1 }
  const bytes = observed >= stat.bytes ? observed : stat.bytes - (stat.bytes - observed) * 0.1
  return { bytes: Math.round(bytes), samples: stat.samples + 1 }
}

/** What to plan for: the measurement once trusted, otherwise the larger of it and the default. */
export function expectedPeak(stat: PeakStat | undefined, fallbackBytes: number): number {
  if (!stat) return fallbackBytes
  const bytes = stat.samples >= PEAK_TRUSTED_SAMPLES ? stat.bytes : Math.max(stat.bytes, fallbackBytes)
  return Math.max(PEAK_FLOOR, bytes)
}

/** The largest of these peaks measured often enough to trust, or null while none is. */
export function trustedPeak(stats: readonly (PeakStat | undefined)[]): number | null {
  const known = stats.filter((stat): stat is PeakStat => !!stat && stat.samples >= PEAK_TRUSTED_SAMPLES)
  return known.length ? Math.max(PEAK_FLOOR, ...known.map((stat) => stat.bytes)) : null
}

/** The largest expected peak among these measurements, or the default when none of them was measured. */
export function largestPeak(stats: readonly (PeakStat | undefined)[], fallbackBytes: number): number {
  const known = stats.filter((stat): stat is PeakStat => !!stat)
  if (!known.length) return fallbackBytes
  return Math.max(...known.map((stat) => expectedPeak(stat, fallbackBytes)))
}

/**
 * What a heavy command is filed under when its peak is learned: the program and its first word that is not a flag
 * (`pnpm test`, `gradle assembleDebug`, `xcodebuild`), so a suite is remembered whatever arguments it was run with.
 */
export function commandClass(command: string): string {
  const words = command
    .trim()
    .split(/\s+/)
    .filter((word) => !/^[A-Z_][A-Z0-9_]*=/.test(word))
  const program = (words[0] ?? '').split('/').at(-1) ?? ''
  const verb = words.slice(1).find((word) => !word.startsWith('-'))
  return [program, verb].filter(Boolean).join(' ').slice(0, 80)
}

/** Memory kept free for the person's own apps and the system: an eighth of the host, at least 1 GB and at most 4 GB. */
export const reserveBytes = (totalBytes: number) => Math.min(4 * GB, Math.max(GB, totalBytes / 8))

/** Why the limit stands where it does, for the panel. */
export type LimitReason =
  'memory' | 'cores' | 'processor' | 'swap' | 'responsiveness' | 'battery' | 'thermal' | 'chosen' | 'top'

/** How the host is holding up, read every few seconds. */
export interface LimitSignals {
  /** The host says its memory is under pressure: macOS's warn or critical level, elsewhere low memory twice running. */
  memory: boolean
  /** How fast the host wrote memory out to swap over the last minute, in bytes per second. */
  swapBytesPerSecond: number
  /** The processor stayed saturated. */
  cpu: boolean
  /** The service's longest pause over the last minute, in milliseconds. */
  pauseMs: number
}

/** Swapping out faster than this means work is being pushed out of memory to make room. */
export const SWAP_STRAIN_BYTES_PER_SECOND = 8 * MB
/** A pause of the service this long means every window and phone of the host waited. */
export const PAUSE_STRAIN_MS = 1000

/**
 * Which sign of strain the host shows, the costliest first, or null while it is calm. A busy processor counts for heavy
 * commands only: the agent limit moves on memory, swap and the service's own pauses (`agentStrain`), since agents mostly
 * wait on their model and busy processors are already held by the heavy line and the pauser.
 */
export function strain(
  signals: LimitSignals,
): Exclude<LimitReason, 'cores' | 'chosen' | 'top' | 'battery' | 'thermal'> | null {
  if (signals.memory) return 'memory'
  if (signals.swapBytesPerSecond > SWAP_STRAIN_BYTES_PER_SECOND) return 'swap'
  if (signals.pauseMs >= PAUSE_STRAIN_MS) return 'responsiveness'
  if (signals.cpu) return 'processor'
  return null
}

/** The strain that moves the agent limit: memory pressure, swapping or the service pausing. */
export function agentStrain(signals: LimitSignals): ReturnType<typeof strain> {
  return strain({ ...signals, cpu: false })
}

/** Where the limit was moved to, when, and the strain that last cut it. */
export interface LimitState {
  limit: number
  /** When it was last cut or raised. */
  changedAt: number
  /** Set from a cut until the limit has climbed back to the ceiling. */
  why: ReturnType<typeof strain>
}

/** After a cut the limit holds this long before the next one, so one bad reading is not counted twice. */
export const CUT_HOLD_MS = 60_000
/** The limit rises by one after the host stayed calm this long. */
export const RAISE_AFTER_MS = 60_000

/**
 * The limit after one reading, additive increase and multiplicative decrease: strain halves it when memory is the
 * trouble and takes a quarter off when the processor or the service is, never below the floor; a calm minute gives one
 * slot back, up to `ceiling`. A ceiling that dropped below the limit takes effect at once.
 */
export function nextLimit(state: LimitState, signals: LimitSignals, ceiling: number, now: number): LimitState {
  const top = Math.max(LIMIT_FLOOR, ceiling)
  const limit = Math.min(state.limit, top)
  const why = agentStrain(signals)
  if (why) {
    if (now - state.changedAt < CUT_HOLD_MS && state.why) return { ...state, limit }
    const factor = why === 'memory' || why === 'swap' ? 0.5 : 0.75
    return { limit: Math.max(LIMIT_FLOOR, Math.floor(limit * factor)), changedAt: now, why }
  }
  if (limit >= top) return { limit: top, changedAt: state.changedAt, why: null }
  if (now - state.changedAt < RAISE_AFTER_MS) return { ...state, limit }
  const raised = limit + 1
  return { limit: raised, changedAt: now, why: raised >= top ? null : state.why }
}

/** What the limit is worked out from. */
export interface RoomReading {
  totalBytes: number
  cores: number
  /** What one agent of the projects at work was measured to hold, once trusted; null until then. */
  measuredAgentBytes: number | null
}

/** What the host's size allows before anything was measured: a slot per 4 GB, no more than its cores. */
export function staticLimit(totalBytes: number, cores: number): { limit: number; reason: LimitReason } {
  const byMemory = Math.floor(totalBytes / (4 * GB))
  const limit = Math.max(LIMIT_FLOOR, Math.min(LIMIT_TOP, byMemory, cores))
  return { limit, reason: byMemory <= limit ? 'memory' : cores <= limit ? 'cores' : 'top' }
}

/**
 * The most agents the host takes before strain is counted, with what holds it there: the static estimate, lowered once
 * agents here were measured to hold more than fits the host beside its reserve. A measurement never raises it, and
 * memory that is merely in use (caches, other apps, compressed pages) never lowers it: only pressure does, in
 * `nextLimit`.
 */
export function limitCeiling(reading: RoomReading): { limit: number; reason: LimitReason } {
  const base = staticLimit(reading.totalBytes, reading.cores)
  if (reading.measuredAgentBytes === null) return base
  const measured = Math.floor((reading.totalBytes - reserveBytes(reading.totalBytes)) / reading.measuredAgentBytes)
  return measured < base.limit ? { limit: Math.max(LIMIT_FLOOR, measured), reason: 'memory' } : base
}

/** The limit in force and why. */
export interface RoomLimit {
  limit: number
  reason: LimitReason
}

/**
 * The agent limit in force: the automatic one, under the person's own limit when they chose one. Their limit is a hard
 * ceiling, never raised, and the automatic one still lowers it while the host is short of memory or strained.
 */
export function roomLimit(reading: RoomReading, state: LimitState, chosen?: number | null): RoomLimit {
  const ceiling = limitCeiling(reading)
  const automatic: RoomLimit =
    state.limit < ceiling.limit && state.why
      ? { limit: Math.max(LIMIT_FLOOR, state.limit), reason: state.why }
      : ceiling
  if (chosen != null && chosen <= automatic.limit) return { limit: chosen, reason: 'chosen' }
  return automatic
}

/**
 * How many heavy commands run at once: a quarter of the cores, fewer once this host's builds and tests were measured to
 * need more memory than fits beside its reserve, one while the host is strained (a busy processor counts here), and
 * never above the person's own limit. At least one always runs.
 */
export function heavyLimit(
  reading: { totalBytes: number; cores: number; measuredHeavyBytes: number | null },
  strained: ReturnType<typeof strain>,
  chosen?: number | null,
): RoomLimit {
  const byCores = Math.max(1, Math.floor(reading.cores / 4))
  const byMemory =
    reading.measuredHeavyBytes === null
      ? Infinity
      : Math.floor((reading.totalBytes - reserveBytes(reading.totalBytes)) / reading.measuredHeavyBytes)
  let automatic: RoomLimit =
    byMemory < byCores ? { limit: Math.max(1, byMemory), reason: 'memory' } : { limit: byCores, reason: 'cores' }
  if (strained && automatic.limit > 1) automatic = { limit: 1, reason: strained }
  if (chosen != null && chosen <= automatic.limit) return { limit: chosen, reason: 'chosen' }
  return automatic
}

/** macOS's `kern.memorystatus_vm_pressure_level`: 1 normal, 2 warn, 4 critical; null for anything else. */
export function memoryPressureLevel(text: string): 'normal' | 'warn' | 'critical' | null {
  const level = Number(text.trim())
  return level === 1 ? 'normal' : level === 2 ? 'warn' : level === 4 ? 'critical' : null
}

/** Copy keys naming what holds the automatic limit where it is, shared by desktop and phone. */
export const LIMIT_REASONS: Record<LimitReason, string> = {
  memory: 'memory',
  cores: 'cores',
  processor: 'processor busy',
  swap: 'swapping',
  responsiveness: 'host slow to answer',
  battery: 'on battery',
  thermal: 'running hot',
  chosen: 'your limit',
  top: 'most Ramu runs',
}

/** Whether the host runs on its battery, and how far it slowed its processor to keep cool (100 is not at all). */
export interface HostPower {
  battery: boolean
  /** The processor's speed limit in percent; absent where the platform does not say. */
  speedLimit?: number
}

/** `pmset -g batt` and `pmset -g therm` on macOS; null when neither says anything this reads. */
export function parsePmset(batt: string, therm: string): HostPower | null {
  const source = /drawing from '([^']+)'/.exec(batt)?.[1]
  const limit = /CPU_Speed_Limit\s*=\s*(\d+)/.exec(therm)?.[1]
  if (!source && !limit) return null
  return { battery: source === 'Battery Power', ...(limit ? { speedLimit: Number(limit) } : {}) }
}

/** A processor slowed below this share of its speed to keep cool counts as throttled. */
export const THROTTLED_BELOW = 80
/** On battery, at most this many agents run at once, and one heavy command. */
export const BATTERY_AGENTS = 2

/**
 * The limits a host's power allows: on battery two agents and one heavy command, so the work does not drain it in an
 * hour; a throttled processor takes half the agents (down to the floor) and one heavy command, since it is already
 * doing less than its cores suggest. Null while neither holds.
 */
export function powerCap(power: HostPower | null, agents: number): (RoomLimit & { heavy: number }) | null {
  if (!power) return null
  if (power.battery) return { limit: Math.min(agents, BATTERY_AGENTS), reason: 'battery', heavy: 1 }
  if (power.speedLimit !== undefined && power.speedLimit < THROTTLED_BELOW)
    return { limit: Math.max(LIMIT_FLOOR, Math.min(agents, Math.floor(agents / 2))), reason: 'thermal', heavy: 1 }
  return null
}
