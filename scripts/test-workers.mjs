// How many test files run at once on this host. Several threads test on one machine, often beside an
// app build, so a run takes only the cores the host has idle now, at most half of them, and at least one.
// `RAMU_TEST_WORKERS` sets the number outright.
import { availableParallelism, loadavg } from 'node:os'
import { join } from 'node:path'

/** @param {{ cores?: number, load?: number, override?: string }} [host] */
export function testWorkers(host = {}) {
  const override = Number(host.override ?? process.env.RAMU_TEST_WORKERS)
  if (Number.isInteger(override) && override >= 1) return override
  const cores = host.cores ?? availableParallelism()
  const load = host.load ?? loadavg()[0] ?? 0
  const half = Math.max(1, Math.floor(cores / 2))
  return Math.max(1, Math.min(half, Math.floor(cores - load)))
}

/** What notes the files each test reads while `pnpm test` keeps results (scripts/checks/test-cache.mjs). */
export const recordSetup = () =>
  process.env.RAMU_TEST_RECORD ? [join(import.meta.dirname, 'checks/record-reads.mjs')] : []
