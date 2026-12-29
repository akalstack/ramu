// What the performance harness measures outside the window: each process's CPU time and memory, read from `ps`, and
// the service's own socket, as a phone uses it.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const WebSocket = createRequire(join(root, 'packages/client-runtime/package.json'))('ws')

/** `ps` CPU time as seconds: `[[dd-]hh:]mm:ss.cc`. */
export function cpuSeconds(text) {
  const [days, rest] = text.includes('-') ? text.split('-') : ['0', text]
  return Number(days) * 86400 + rest.split(':').reduce((total, part) => total * 60 + Number(part), 0)
}

/** Every process on the host: parent, resident memory in MB, CPU time in seconds and command. */
export function processes() {
  const out = execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,rss=,time=,command='], {
    encoding: 'utf8',
    maxBuffer: 16_000_000,
  })
  const rows = new Map()
  for (const line of out.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line)
    if (match)
      rows.set(Number(match[1]), {
        pid: Number(match[1]),
        ppid: Number(match[2]),
        rssMb: Number(match[3]) / 1024,
        cpu: cpuSeconds(match[4]),
        command: match[5],
      })
  }
  return rows
}

function descendants(rows, rootPid) {
  const found = new Set([rootPid])
  for (let grew = true; grew;) {
    grew = false
    for (const row of rows.values())
      if (!found.has(row.pid) && found.has(row.ppid)) {
        found.add(row.pid)
        grew = true
      }
  }
  return [...found].filter((pid) => rows.has(pid))
}

/** The desktop's processes by role and the service with what it started, as CPU seconds and MB at this moment. */
export function reading(electronPid, servicePid) {
  const rows = processes()
  const groups = { main: [], renderer: [], gpu: [], helpers: [], service: [] }
  for (const pid of descendants(rows, electronPid)) {
    const row = rows.get(pid)
    if (pid === electronPid) groups.main.push(row)
    else if (row.command.includes('--type=renderer')) groups.renderer.push(row)
    else if (row.command.includes('--type=gpu-process')) groups.gpu.push(row)
    else if (pid !== servicePid) groups.helpers.push(row)
  }
  for (const pid of descendants(rows, servicePid)) groups.service.push(rows.get(pid))
  return {
    at: performance.now(),
    groups: Object.fromEntries(
      Object.entries(groups).map(([name, list]) => [
        name,
        {
          cpu: list.reduce((sum, row) => sum + row.cpu, 0),
          rssMb: list.reduce((sum, row) => sum + row.rssMb, 0),
          count: list.length,
        },
      ]),
    ),
  }
}

/** CPU as percent of one core between two readings, and memory at the later one, per role and in total. */
export function usageBetween(before, after) {
  const seconds = (after.at - before.at) / 1000
  const roles = {}
  let cpu = 0
  let rssMb = 0
  for (const [name, now] of Object.entries(after.groups)) {
    const then = before.groups[name] ?? { cpu: now.cpu }
    // A process that ended or started between the readings makes the sum jump; such a role reads as zero.
    const share = Math.max(0, ((now.cpu - then.cpu) / seconds) * 100)
    roles[name] = { cpuPercent: round(share), rssMb: Math.round(now.rssMb), processes: now.count }
    cpu += share
    rssMb += now.rssMb
  }
  return { seconds: round(seconds), cpuPercent: round(cpu), rssMb: Math.round(rssMb), roles }
}

/**
 * One start, in ms, from Chromium's startup trace: the page opening and painting first, how long its code ran while
 * loading, and the app being ready behind the startup mark (the `ramu:ready` mark). Null when it never got that far.
 */
export function startupReading(events) {
  const ready = events.find((event) => event.name === 'ramu:ready')
  if (!ready) return null
  const timed = events.filter((event) => event.ts > 0)
  const began = timed.reduce((first, event) => Math.min(first, event.ts), Infinity)
  const page = timed.filter((event) => event.pid === ready.pid)
  const opened = page.reduce((first, event) => Math.min(first, event.ts), Infinity)
  const painted = page.find((event) => event.name === 'firstContentfulPaint')
  const ms = (from, to) => (to - from) / 1000
  return {
    pageMs: ms(began, opened),
    firstPaintMs: painted ? ms(began, painted.ts) : null,
    codeMs: page
      .filter((event) => event.name === 'v8.evaluateModule' && event.ts < ready.ts)
      .reduce((total, event) => total + (event.dur ?? 0) / 1000, 0),
    readyMs: ms(began, ready.ts),
  }
}

/**
 * Megabytes a process has asked the system to write to disk since it started; null where that cannot be read. On macOS
 * these are the "logical writes" its disk-writes reports count, of which 2,147 MB a day is too much.
 */
export function writtenMb(pid) {
  try {
    if (process.platform === 'linux')
      return Number(/^write_bytes: (\d+)$/m.exec(readFileSync(`/proc/${pid}/io`, 'utf8'))[1]) / 1e6
    // RUSAGE_INFO_V4: a 16-byte id, then 64-bit counters, of which ri_logical_writes is the 28th.
    const script = `import ctypes
usage = (ctypes.c_uint64 * 64)()
if ctypes.CDLL('/usr/lib/libproc.dylib').proc_pid_rusage(${Number(pid)}, 4, ctypes.byref(usage)): raise SystemExit(1)
print(usage[29])`
    return Number(execFileSync('python3', ['-c', script], { encoding: 'utf8' })) / 1e6
  } catch {
    return null
  }
}

/** What was written between two readings, as megabytes an hour at that pace. */
export const writesPerHour = (before, after, seconds) =>
  before === null || after === null ? null : round(((after - before) / seconds) * 3600)

export const round = (value) => (value === null || value === undefined ? null : Math.round(value * 10) / 10)

export function percentile(values, share) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1)]
}

/**
 * Picks which budget set applies: `local` (physical Mac target) or `ci` (virtualized GitHub runner).
 * `PERF_RUNNER=ci` or `PERF_RUNNER=local` overrides; otherwise `CI=true` selects `ci`.
 */
export function selectPerfRunner(env = process.env) {
  if (env.PERF_RUNNER === 'ci' || env.PERF_RUNNER === 'local') return env.PERF_RUNNER
  return env.CI === 'true' || env.CI === '1' ? 'ci' : 'local'
}

/**
 * Evaluates measured metrics against the active runner's limits while keeping both local and CI limits on each entry
 * so logs and JSON reports show drift against the real physical-Mac target.
 */
export function evaluateBudgets(measured, budgets, { baseline = false, runner = 'local' } = {}) {
  const headroom = baseline ? 1 : budgets.checkHeadroom.limit
  const results = Object.fromEntries(
    Object.entries(measured).map(([name, actual]) => {
      const limit = budgets[name].limit
      const ciLimit = budgets.ci?.[name] ?? limit
      const activeLimit = runner === 'ci' ? ciLimit : limit
      const maxAllowed = round(activeLimit * headroom)
      return [
        name,
        {
          actual,
          limit,
          ciLimit,
          pass: typeof actual === 'number' && actual <= maxAllowed,
        },
      ]
    }),
  )
  return { runner, headroom, results }
}

/** Formats every metric beside both local and CI limits so CI and local logs show drift at a glance. */
export function formatBudgetLines(results, { runner, headroom }) {
  const lines = [`Budget summary (runner=${runner}${headroom > 1 ? `, headroom=x${headroom}` : ''}):`]
  for (const [name, budget] of Object.entries(results)) {
    const activeLimit = runner === 'ci' ? budget.ciLimit : budget.limit
    const maxAllowed = round(activeLimit * headroom)
    lines.push(
      `  ${name}: ${budget.actual} (local ${budget.limit}, ci ${budget.ciLimit}, max ${maxAllowed}) ${budget.pass ? 'PASS' : 'FAIL'}`,
    )
  }
  return lines
}

/**
 * A connection to the service's socket. `subscription`, when given, is sent as the phone sends it, and every event
 * frame is counted and given to `onEvent`.
 */
export function connect(socketPath, subscription, onEvent) {
  return new Promise((resolveConnection, reject) => {
    const socket = new WebSocket(`ws+unix://${socketPath}:/socket`)
    const waits = new Map()
    const counts = { frames: 0, bytes: 0, channels: {} }
    let next = 1
    socket.on('error', reject)
    // A closed socket answers nothing more: what waits on it fails instead of holding the run open.
    socket.on('close', (code) => {
      for (const wait of waits.values()) wait.fail(new Error(`The service's socket closed (${code})`))
      waits.clear()
    })
    socket.on('message', (data) => {
      const text = data.toString()
      const frame = JSON.parse(text)
      if (frame.t === 'event') {
        counts.frames += 1
        counts.bytes += text.length
        const kind = frame.payload?.event?.kind
        const name = kind ? `${frame.channel} ${kind}` : frame.channel
        counts.channels[name] = (counts.channels[name] ?? 0) + 1
        onEvent?.(frame.channel, frame.payload)
      }
      if (frame.t === 'ready') {
        const invoke = (method, ...params) =>
          new Promise((ok, fail) => {
            const id = next++
            waits.set(id, { ok, fail })
            socket.send(JSON.stringify({ t: 'invoke', id, method, args: params }))
          })
        const subscribe = (value) =>
          new Promise((ok, fail) => {
            const id = next++
            waits.set(id, { ok, fail })
            socket.send(JSON.stringify({ t: 'subscribe', id, flow: true, deltas: true, later: true, ...value }))
          })
        const connection = { invoke, subscribe, counts, close: () => socket.close() }
        if (subscription) subscribe(subscription).then(() => resolveConnection(connection), reject)
        else resolveConnection(connection)
      } else if (frame.t === 'result') {
        waits.get(frame.id)?.ok(frame.result ?? frame.value)
        waits.delete(frame.id)
      } else if (frame.t === 'error') {
        waits.get(frame.id)?.fail(new Error(frame.error ?? frame.message ?? JSON.stringify(frame)))
        waits.delete(frame.id)
      }
    })
  })
}

/**
 * A DevTools protocol session with a running Node process, opened with SIGUSR1 as `node --inspect` would be. Used by
 * --profile to profile the service; null when the process does not open an inspector.
 */
export async function inspectProcess(pid) {
  process.kill(pid, 'SIGUSR1')
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((done) => setTimeout(done, 250))
    const list = await fetch('http://127.0.0.1:9229/json/list').then(
      (response) => response.json(),
      () => null,
    )
    const target = list?.[0]?.webSocketDebuggerUrl
    if (!target) continue
    const socket = new WebSocket(target)
    await new Promise((done, fail) => (socket.once('open', done), socket.once('error', fail)))
    const waits = new Map()
    let next = 1
    socket.on('message', (data) => {
      const frame = JSON.parse(data.toString())
      waits.get(frame.id)?.(frame.result)
      waits.delete(frame.id)
    })
    return {
      send: (method, params = {}) =>
        new Promise((done) => {
          const id = next++
          waits.set(id, done)
          socket.send(JSON.stringify({ id, method, params }))
        }),
      close: () => socket.close(),
    }
  }
  return null
}
