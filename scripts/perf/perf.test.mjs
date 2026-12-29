import assert from 'node:assert/strict'
import { growthBetween } from './longSession.mjs'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { evaluateBudgets, formatBudgetLines, selectPerfRunner, startupReading, writesPerHour } from './lib.mjs'

const budgets = JSON.parse(readFileSync(join(import.meta.dirname, 'budgets.json'), 'utf8'))

test('selectPerfRunner uses CI=true by default and respects PERF_RUNNER overrides', () => {
  assert.equal(selectPerfRunner({}), 'local')
  assert.equal(selectPerfRunner({ CI: 'true' }), 'ci')
  assert.equal(selectPerfRunner({ CI: '1' }), 'ci')
  assert.equal(selectPerfRunner({ PERF_RUNNER: 'ci' }), 'ci')
  assert.equal(selectPerfRunner({ CI: 'true', PERF_RUNNER: 'local' }), 'local')
})

test('evaluateBudgets keeps physical-Mac limits for local runs and CI limits for virtualized runners', () => {
  // Attempt 2 readings from GitHub macos-15 run 48801307053.
  const ciMeasured = {
    idleCpuPercent: 4.7,
    rssMbFiveThreads: 1093,
    threadOpenP95Ms: 654.7,
    typingInputToPaintP95Ms: 21.6,
    typingLongTaskMaxMs: 0,
  }
  const onLocal = evaluateBudgets(ciMeasured, budgets, { runner: 'local' })
  assert.equal(onLocal.results.idleCpuPercent.pass, false)
  assert.equal(onLocal.results.threadOpenP95Ms.pass, false)
  assert.equal(onLocal.results.idleCpuPercent.limit, 2)
  assert.equal(onLocal.results.idleCpuPercent.ciLimit, 8)

  const onCi = evaluateBudgets(ciMeasured, budgets, { runner: 'ci' })
  assert.equal(
    Object.values(onCi.results).every((entry) => entry.pass),
    true,
  )

  // Real regressions still fail on CI.
  const regressed = evaluateBudgets({ ...ciMeasured, idleCpuPercent: 15, threadOpenP95Ms: 1200 }, budgets, {
    runner: 'ci',
  })
  assert.equal(regressed.results.idleCpuPercent.pass, false)
  assert.equal(regressed.results.threadOpenP95Ms.pass, false)
})

test('formatBudgetLines prints each reading next to both local and CI limits', () => {
  const { headroom, results } = evaluateBudgets(
    {
      idleCpuPercent: 1.5,
      rssMbFiveThreads: 1000,
      threadOpenP95Ms: 80,
      typingInputToPaintP95Ms: 12,
      typingLongTaskMaxMs: 0,
    },
    budgets,
    { runner: 'local' },
  )
  const lines = formatBudgetLines(results, { runner: 'local', headroom })
  assert.match(lines[0], /runner=local/)
  assert.match(lines[1], /idleCpuPercent: 1\.5 \(local 2, ci 8, max 3\) PASS/)
  assert.match(lines[3], /threadOpenP95Ms: 80 \(local 100, ci 600, max 150\) PASS/)
})

test('startupReading times the page that got ready, from the process starting', () => {
  const events = [
    { name: 'process_name', pid: 2, ts: 0 },
    { name: 'BrowserMain', pid: 1, ts: 1_000 },
    { name: 'ParseHTML', pid: 2, ts: 151_000, dur: 4_000 },
    { name: 'firstContentfulPaint', pid: 2, ts: 161_000 },
    { name: 'v8.evaluateModule', pid: 2, ts: 201_000, dur: 70_000 },
    // Another page's code, and code this page loads once it is ready, are not part of its start.
    { name: 'v8.evaluateModule', pid: 3, ts: 201_000, dur: 90_000 },
    { name: 'ramu:ready', pid: 2, ts: 401_000 },
    { name: 'v8.evaluateModule', pid: 2, ts: 451_000, dur: 50_000 },
  ]
  assert.deepEqual(startupReading(events), { pageMs: 150, firstPaintMs: 160, codeMs: 70, readyMs: 400 })
  assert.equal(startupReading(events.filter((event) => event.name !== 'ramu:ready')), null)
})

test('the long session is judged by its own limits, and a reading that never came fails', () => {
  const kept = {
    longHeapGrowthMb: 4.5,
    longNodes: 10_700,
    longListeners: 10_044,
    longBlockMs: 65,
    longIdleCpuPercent: 1.5,
  }
  const { results } = evaluateBudgets(kept, budgets, { runner: 'local' })
  assert.deepEqual(
    Object.values(results).map((entry) => entry.pass),
    [true, true, true, true, true],
  )
  // What the same session held when every thread ever opened stayed in the window.
  const everything = evaluateBudgets({ ...kept, longListeners: 36_221, longNodes: undefined }, budgets)
  assert.equal(everything.results.longListeners.pass, false)
  assert.equal(everything.results.longNodes.pass, false)
})

test('use that adds up fails, and what only the first rounds opened does not', () => {
  const at = (heapMb, timers) => ({ heapMb, detached: 40, listeners: 900, timers, observers: 30, queries: 80 })
  const level = growthBetween({
    started: at(20, 5),
    rounds1: at(50, 14),
    rounds2: at(60, 20),
    rounds3: at(61, 20),
    rounds4: at(60.5, 20),
  })
  assert.deepEqual(level, { heapMb: 0.5, detached: 0, listeners: 0, kept: 0 })
  const judge = ({ heapMb, detached, listeners, kept }) =>
    Object.values(
      evaluateBudgets(
        { growthHeapMb: heapMb, growthDetached: detached, growthListeners: listeners, growthKept: kept },
        budgets,
        { runner: 'ci' },
      ).results,
    ).map((entry) => entry.pass)
  assert.deepEqual(judge(level), [true, true, true, true])
  const leaking = growthBetween({ rounds1: at(50, 14), rounds2: at(60, 20), rounds3: at(70, 45) })
  assert.deepEqual(judge(leaking), [false, true, true, false])
  assert.equal(growthBetween({ rounds1: at(50, 14) }), null)
})

test('what a process wrote is read as a pace and judged, and a reading that could not be taken fails', () => {
  assert.equal(writesPerHour(10, 10.5, 15), 120)
  assert.equal(writesPerHour(null, 10.5, 15), null)
  const judge = (idle, stream) =>
    Object.values(evaluateBudgets({ idleWritesMbPerHour: idle, streamWritesMbPerHour: stream }, budgets).results).map(
      (entry) => entry.pass,
    )
  assert.deepEqual(judge(20, 450), [true, true])
  assert.deepEqual(judge(3400, 9000), [false, false])
  assert.deepEqual(judge(null, 450), [false, true])
})
