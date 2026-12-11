// How Deliver has gone for a repository lately, read from its delivery cards' steps: how long work waits in line and in
// its checks, why work went back to its thread, and which checks take longest.
import { stepDuration } from '@ramu/shared/chat/deliveryTimeline'
import type { FlakyTest } from './flakyTests'
import { PRE_LAND_REVIEW } from '@ramu/shared/landingReview'
import type { DeliveryEntry } from './ship'

/** Why a delivery did not land on its first go, or what held it up. */
export type BounceReason = 'conflict' | 'checks' | 'flaky' | 'ci-outage' | 'review'

export const BOUNCE_LABELS: Record<BounceReason, string> = {
  conflict: 'Conflict with main',
  checks: 'Check failed',
  flaky: 'Flaky test, passed on retry',
  'ci-outage': 'CI outage',
  review: 'Blocked by the review',
}

/** Middle and 90th-percentile durations, in milliseconds, over `count` samples. */
export interface Spread {
  median: number
  p90: number
  count: number
}

export interface DeliveryInsights {
  days: number
  /** Deliveries that started in the window, and how many of them landed. */
  deliveries: number
  landed: number
  /** From joining the line to the lander picking the work up. */
  inLine: Spread | null
  /** From the first check to the landing's outcome. */
  inChecks: Spread | null
  /** Most frequent first. */
  bounces: { reason: BounceReason; count: number }[]
  /** Slowest first, by median. */
  slowestChecks: { command: string; median: number; max: number; runs: number }[]
  flakyTests: (FlakyTest & { repo?: string })[]
}

export const INSIGHT_WINDOWS = [7, 30] as const
export type InsightWindow = (typeof INSIGHT_WINDOWS)[number]
const SLOWEST_SHOWN = 5

/** The value below which `fraction` of the sorted samples fall, by nearest rank. */
function percentile(sorted: readonly number[], fraction: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1))]!
}

export function spread(samples: readonly number[]): Spread | null {
  if (!samples.length) return null
  const sorted = [...samples].sort((a, b) => a - b)
  return { median: percentile(sorted, 0.5), p90: percentile(sorted, 0.9), count: sorted.length }
}

const ENDS = new Set<DeliveryEntry['step']>(['landed', 'returned', 'blocked', 'stopped'])

/**
 * Insights from deliveries, each the entries of one card in order. Only deliveries that started within `days` before
 * `now` count; flaky tests come from the repository's own record and are passed through.
 */
export function deliveryInsights(
  deliveries: readonly (readonly DeliveryEntry[])[],
  options: { now: number; days: number; flakyTests?: DeliveryInsights['flakyTests'] },
): DeliveryInsights {
  const since = options.now - options.days * 86_400_000
  const inLine: number[] = []
  const inChecks: number[] = []
  const bounces = new Map<BounceReason, number>()
  const checks = new Map<string, number[]>()
  let count = 0
  let landed = 0
  const bounce = (reason: BounceReason) => bounces.set(reason, (bounces.get(reason) ?? 0) + 1)
  for (const given of deliveries) {
    const entries = [...given].sort((a, b) => a.at - b.at)
    if (!entries.length || entries[0]!.at < since) continue
    count += 1
    if (entries.some((entry) => entry.step === 'landed')) landed += 1
    let queuedAt: number | null = null
    let checkingAt: number | null = null
    const started = new Map<string, number>()
    let outage = false
    for (const entry of entries) {
      switch (entry.step) {
        case 'queued':
          queuedAt ??= entry.at
          break
        case 'merging':
          if (queuedAt !== null) inLine.push(entry.at - queuedAt)
          queuedAt = null
          if (checkingAt !== null) inChecks.push(entry.at - checkingAt)
          checkingAt = null
          break
        case 'checking':
          checkingAt ??= entry.at
          if (entry.command) started.set(entry.command, entry.at)
          break
        case 'ci':
          checkingAt ??= entry.at
          started.set('CI', entry.at)
          if (entry.outage && !outage) {
            outage = true
            bounce('ci-outage')
          }
          break
        case 'check': {
          const key = entry.command && started.has(entry.command) ? entry.command : started.has('CI') ? 'CI' : null
          const from = key ? started.get(key) : undefined
          if (from !== undefined && entry.ok) {
            const label = entry.command || 'CI'
            checks.set(label, [...(checks.get(label) ?? []), entry.at - from])
          }
          if (key) started.delete(key)
          if (entry.ok && entry.flaky) bounce('flaky')
          break
        }
        case 'main-ci':
          if ((entry.state === 'outage' || entry.state === 'stalled') && !outage) {
            outage = true
            bounce('ci-outage')
          }
          break
        case 'returned':
          bounce(entry.reason === 'conflict' ? 'conflict' : entry.command === PRE_LAND_REVIEW ? 'review' : 'checks')
          break
      }
      if (ENDS.has(entry.step)) {
        if (checkingAt !== null) inChecks.push(entry.at - checkingAt)
        checkingAt = null
        queuedAt = null
      }
    }
  }
  return {
    days: options.days,
    deliveries: count,
    landed,
    inLine: spread(inLine),
    inChecks: spread(inChecks),
    bounces: [...bounces.entries()]
      .map(([reason, times]) => ({ reason, count: times }))
      .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
    slowestChecks: [...checks.entries()]
      .map(([command, runs]) => {
        const sorted = [...runs].sort((a, b) => a - b)
        return { command, median: percentile(sorted, 0.5), max: sorted.at(-1)!, runs: sorted.length }
      })
      .sort((a, b) => b.median - a.median)
      .slice(0, SLOWEST_SHOWN),
    flakyTests: (options.flakyTests ?? []).filter((test) => test.lastSeen >= since),
  }
}

type Translate = (key: string, values?: Record<string, string | number>) => string

/** The headline numbers as label and value, the same on every device. */
export function insightRows(insights: DeliveryInsights, t: Translate): [string, string][] {
  const spreadText = (value: Spread | null) =>
    value ? t('{0} median · {1} p90', { 0: stepDuration(value.median), 1: stepDuration(value.p90) }) : t('No data yet')
  return [
    [t('Delivered'), t('{0} of {1} landed', { 0: insights.landed, 1: insights.deliveries })],
    [t('Time in line'), spreadText(insights.inLine)],
    [t('Time in checks'), spreadText(insights.inChecks)],
  ]
}

/** A slow check's timing, as its row says it. */
export const checkTiming = (check: DeliveryInsights['slowestChecks'][number], t: Translate) =>
  t('{0} median · {1} max', { 0: stepDuration(check.median), 1: stepDuration(check.max) })
