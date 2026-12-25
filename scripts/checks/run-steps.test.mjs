import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { runSteps, shortOutput, slots } from './run-steps.mjs'

const node = (code) => ['node', '-e', code]
const quiet = { log() {}, total: 2 }

test('slots follow the cores and the free memory, and there is always one', () => {
  const GIB = 1024 ** 3
  assert.equal(slots({ cores: 10, memory: 32 * GIB, ci: false, override: '' }), 5)
  assert.equal(slots({ cores: 10, memory: 4 * GIB, ci: false, override: '' }), 2)
  assert.equal(slots({ cores: 10, memory: 0.2 * GIB, ci: false, override: '' }), 1)
  assert.equal(slots({ cores: 4, memory: 16 * GIB, ci: true, override: '' }), 4)
  assert.equal(slots({ cores: 4, memory: GIB, ci: false, override: '7' }), 7)
})

test('every step runs, a failure is named, and what waits for a failed step is skipped', async () => {
  const results = await runSteps(
    [
      { name: 'bad', commands: [node('console.log("why"); process.exit(3)'), node('console.log("still ran")')] },
      { name: 'after bad', after: ['bad'], commands: [node('')] },
      { name: 'after skipped', after: ['after bad'], commands: [node('')] },
      { name: 'good', commands: [node('')] },
      { name: 'heavy', weight: 9, commands: [node('')] },
    ],
    quiet,
  )
  assert.deepEqual(
    results.map(({ outcome }) => outcome),
    ['FAIL', 'skipped', 'skipped', 'pass', 'pass'],
  )
  assert.match(results[0].output, /why\nstill ran/)
})

test('steps run side by side, within the slots', async () => {
  const step = (name) => ({
    name,
    commands: [node('console.log(Date.now()); setTimeout(() => console.log(Date.now()), 300)')],
  })
  const spans = async (total) =>
    (await runSteps([step('a'), step('b'), step('c')], { log() {}, total })).map(({ output }) =>
      output.trim().split('\n').map(Number),
    )
  const most = (all) => Math.max(...all.map(([at]) => all.filter(([from, to]) => from <= at && at <= to).length))
  assert.equal(most(await spans(1)), 1)
  assert.ok(most(await spans(2)) <= 2)
})

test('a step past its time is stopped with what it started, and says so', async () => {
  const [result] = await runSteps(
    [
      {
        name: 'stuck',
        commands: [
          node(
            'const c = require("node:child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]); console.log(c.pid); setInterval(() => {}, 1000)',
          ),
        ],
      },
    ],
    { ...quiet, timeoutMs: 700 },
  )
  assert.equal(result.outcome, 'TIMEOUT')
  // A stopped process is listed until the system collects it, which on Linux can be a moment after the step ended.
  const gone = () => {
    try {
      process.kill(Number(result.output), 0)
      return false
    } catch {
      return true
    }
  }
  for (const end = Date.now() + 5_000; !gone() && Date.now() < end;) await sleep(20)
  assert.ok(gone())
})

test('a command that cannot start fails its step', async () => {
  const [result] = await runSteps([{ name: 'none', commands: [['/no/such/program']] }], quiet)
  assert.equal(result.outcome, 'FAIL')
})

test('a long output is cut to its first failure and its end', () => {
  const lines = Array.from({ length: 500 }, (_, n) => (n === 200 ? 'src/a.ts(1,1): error TS2322: no' : `line ${n}`))
  const text = shortOutput(lines.join('\n'), 20)
  assert.match(text, /error TS2322/)
  assert.match(text, /line 499$/)
  assert.ok(text.split('\n').length <= 21)
})
