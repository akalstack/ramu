// Runs a list of checks side by side within what this computer has free, prints each one's output when it ends and
// a short summary at the end. Used by check.mjs, check-changed.mjs, check-all.mjs and test.mjs.
import { execFileSync, spawn } from 'node:child_process'
import { availableParallelism, freemem, totalmem } from 'node:os'

const GIB = 1024 ** 3

/** Memory a new process can take. macOS counts its file cache as used, so its own free level is read instead. */
export function availableMemory() {
  if (process.platform === 'darwin')
    try {
      const level = execFileSync('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_level'], { encoding: 'utf8' })
      if (Number(level) > 0) return (totalmem() * Number(level)) / 100
    } catch {
      // Not readable here: the plain number is lower, so fewer steps run together.
    }
  return process.availableMemory?.() ?? freemem()
}

/**
 * How many slots the steps share: one per two cores (all of them in CI, where nothing else runs) and per 1.5 GB of free
 * memory, about what the largest single step takes.
 */
export function slots({
  cores = availableParallelism(),
  memory = availableMemory(),
  ci = !!process.env.CI,
  override = process.env.RAMU_CHECK_SLOTS,
} = {}) {
  if (Number.isInteger(Number(override)) && Number(override) >= 1) return Number(override)
  return Math.max(1, Math.min(ci ? cores : Math.floor(cores / 2), Math.floor(memory / (1.5 * GIB))))
}

/** The end of a long output and its first failure, which is what a person or an agent acts on. */
export function shortOutput(output, max = 60) {
  const lines = output.trim().split('\n')
  if (lines.length <= max) return lines.join('\n')
  // eslint-disable-next-line no-control-regex -- colours sit between the words looked for
  const plain = lines.map((line) => line.replace(/\x1b\[[0-9;]*m/g, ''))
  const first = plain.findIndex((line) =>
    /(^|\s)(FAIL|not ok|✖|×|error TS\d+)(\s|:)|\b(Assertion)?Error:|\serror\s/.test(line),
  )
  const tail = lines.length - Math.floor(max / 2)
  const from = first < 0 || first >= tail ? 0 : Math.max(0, first - 2)
  const head = lines.slice(from, from + Math.ceil(max / 2))
  return [...head, `… ${tail - from - head.length} lines left out …`, ...lines.slice(tail)].join('\n')
}

const running = new Set()
const stop = (child, signal) => {
  try {
    // Each command leads its own process group, so what it started ends with it.
    if (process.platform === 'win32') child.kill(signal)
    else process.kill(-child.pid, signal)
  } catch {
    // Already gone.
  }
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.once(signal, () => {
    for (const child of running) stop(child, 'SIGTERM')
    process.exit(1)
  })

/** Runs one command, `[program, ...args]`; `live` passes its output straight through. */
export function runCommand(command, { cwd, env, live = false, timeoutMs = 0 } = {}) {
  return new Promise((done) => {
    const [program, ...args] = command
    const child = spawn(program === 'node' ? process.execPath : program, args, {
      cwd,
      env: { ...process.env, ...(process.stdout.isTTY && !live ? { FORCE_COLOR: '1' } : {}), ...env },
      stdio: ['ignore', live ? 'inherit' : 'pipe', live ? 'inherit' : 'pipe'],
      detached: process.platform !== 'win32',
      shell: process.platform === 'win32' && program !== 'node',
    })
    running.add(child)
    const output = []
    child.stdout?.on('data', (chunk) => output.push(chunk))
    child.stderr?.on('data', (chunk) => output.push(chunk))
    let timedOut = false
    const timer = timeoutMs
      ? setTimeout(() => {
          timedOut = true
          stop(child, 'SIGTERM')
          setTimeout(() => stop(child, 'SIGKILL'), 5_000).unref()
        }, timeoutMs)
      : undefined
    const end = (ok, extra = '') => {
      clearTimeout(timer)
      running.delete(child)
      done({ ok: ok && !timedOut, timedOut, output: Buffer.concat(output).toString() + extra })
    }
    child.on('error', (error) => end(false, String(error)))
    child.on('close', (code) => end(code === 0))
  })
}

/**
 * Runs `steps` and answers with how each ended. A step is `{ name, commands, weight, after, cwd, env }`: its commands run
 * one after another and all of them run, `weight` is how many slots it holds, and `after` names steps that must pass
 * first (it is skipped when one did not).
 */
export async function runSteps(
  steps,
  { total = slots(), compact = false, timeoutMs = 20 * 60_000, log = console.log } = {},
) {
  const results = new Map()
  const ends = new Map(steps.map((step) => [step.name, Promise.withResolvers()]))
  let free = total
  const line = []
  const next = () => {
    // In order, so a light step never keeps a heavy one waiting.
    while (line.length && line[0].slots <= free) {
      const { slots: taken, start } = line.shift()
      free -= taken
      start()
    }
  }
  const one = async (step) => {
    const before = await Promise.all((step.after ?? []).map((name) => ends.get(name)?.promise))
    const taken = Math.min(step.weight ?? 1, total)
    let result
    if (before.some((ended) => ended && ended.outcome !== 'pass'))
      result = { outcome: 'skipped', seconds: 0, output: '' }
    else {
      await new Promise((start) => {
        line.push({ slots: taken, start })
        next()
      })
      const began = performance.now()
      const parts = []
      for (const command of step.commands)
        parts.push(
          await runCommand(command, {
            cwd: step.cwd,
            env: { RAMU_CHECK_WORKERS: String(taken), ...step.env },
            timeoutMs,
          }),
        )
      result = {
        outcome: parts.some((part) => part.timedOut) ? 'TIMEOUT' : parts.every((part) => part.ok) ? 'pass' : 'FAIL',
        seconds: (performance.now() - began) / 1000,
        output: parts.map((part) => part.output).join(''),
      }
      free += taken
      next()
    }
    results.set(step.name, result)
    if (!compact || result.outcome === 'FAIL' || result.outcome === 'TIMEOUT') {
      log(`\n> ${step.name}: ${result.outcome} ${result.seconds.toFixed(1)}s`)
      const output = compact ? shortOutput(result.output) : result.output.trim()
      if (output && (!compact || result.outcome !== 'pass')) log(output)
    }
    ends.get(step.name).resolve(result)
  }
  await Promise.all(steps.map(one))
  return steps.map((step) => ({ name: step.name, ...results.get(step.name) }))
}

/** One line per step, for the end of a run. */
export const summaryLines = (results) =>
  results.map(
    ({ name, outcome, seconds }) => `  ${outcome.padEnd(7)} ${name}${seconds ? `  ${seconds.toFixed(1)}s` : ''}`,
  )

/** Prints the summary and answers whether everything passed. */
export function report(title, results, log = console.log) {
  log(`\n${title}\n${summaryLines(results).join('\n')}`)
  return results.every((result) => result.outcome === 'pass')
}
