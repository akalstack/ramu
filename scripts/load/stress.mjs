#!/usr/bin/env node
// Puts a measured load on a Ramu service and records how the host held up, so a change to how threads wait for room
// can be compared before and after on the same machine.
//
//   pnpm --filter @ramu/server build
//   node scripts/load/stress.mjs --agents 6 --mem 500 --cpu 2 --secs 20 --turns 2 --remote 2 --label level-2
//
// It starts its own service on a profile it creates and removes (never the installed one), with the test agent
// (RAMU_FAKE_AGENT=1), so no model usage is spent. A chat's agent starts `--agents` threads, each running `--turns`
// heavy commands that hold `--mem` MB and keep `--cpu` cores busy for `--secs` seconds, plus `--remote` threads that
// only wait on a remote run. Every second it asks the service what the Resources panel asks, and times the answers.
// Run one level at a time; the machine's own load is part of the result.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { cpus, loadavg, tmpdir, totalmem } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .map((arg, index, all) => (arg.startsWith('--') ? [arg.slice(2), all[index + 1] ?? ''] : null))
    .filter(Boolean),
)
const number = (name, fallback) => (args[name] === undefined ? fallback : Number(args[name]))
const options = {
  agents: number('agents', 4),
  remote: number('remote', 0),
  mem: number('mem', 400),
  cpu: number('cpu', 1),
  secs: number('secs', 15),
  turns: number('turns', 2),
  timeout: number('timeout', 900),
  // Other work on the host skews a run: wait up to this many seconds for the load to fall under `calmLoad`.
  calm: number('calm', 0),
  calmLoad: number('calmLoad', 3),
  limit: args.limit === undefined ? null : Number(args.limit),
  label: args.label ?? 'run',
  out: args.out ? resolve(args.out) : null,
}

const entry = join(root, 'apps/server/dist/cli.js')
if (!existsSync(entry)) {
  console.error('Build the service first: pnpm --filter @ramu/server build')
  process.exit(2)
}

const calmBy = Date.now() + options.calm * 1000
while (loadavg()[0] > options.calmLoad && Date.now() < calmBy) await new Promise((done) => setTimeout(done, 5000))
const loadAtStart = Math.round(loadavg()[0] * 10) / 10
if (loadAtStart > options.calmLoad)
  console.error(`Starting with a load of ${loadAtStart}: other work on this host skews the figures.`)

const base = mkdtempSync(join(tmpdir(), 'ramu-stress-'))
const profile = join(base, 'profile')
const repo = join(base, 'repo')
const socketPath = join(base, 'ramu.sock')
mkdirSync(profile, { recursive: true })
mkdirSync(repo, { recursive: true })
writeFileSync(join(repo, 'README.md'), '# Stress\n')
for (const git of [
  ['init', '-q', '-b', 'main'],
  ['add', '.'],
  ['-c', 'user.name=stress', '-c', 'user.email=stress@example.com', 'commit', '-q', '-m', 'init'],
])
  execFileSync('git', git, { cwd: repo })

const env = {
  ...process.env,
  RAMU_USER_DATA: profile,
  RAMU_WORKTREES: join(base, 'worktrees'),
  RAMU_SOCKET: socketPath,
  RAMU_FAKE_AGENT: '1',
  RAMU_E2E_HEADLESS: '1',
}
for (const name of ['ELECTRON_RUN_AS_NODE', 'ELECTRON_RENDERER_URL', 'RAMU_TASK_ID']) delete env[name]

const log = []
const service = spawn(process.execPath, [entry, 'serve'], { cwd: base, env, stdio: ['ignore', 'pipe', 'pipe'] })
service.stdout.on('data', (chunk) => log.push(chunk.toString()))
service.stderr.on('data', (chunk) => log.push(chunk.toString()))
let exited = false
service.on('exit', () => (exited = true))

const WebSocket = createRequire(join(root, 'packages/client-runtime/package.json'))('ws')

/** A connection to the service's own socket, as its windows use it. */
function connect() {
  return new Promise((resolveConnection, reject) => {
    const socket = new WebSocket(`ws+unix://${socketPath}:/socket`)
    const waits = new Map()
    let next = 1
    socket.on('error', reject)
    socket.on('message', (data) => {
      const frame = JSON.parse(data.toString())
      if (frame.t === 'ready')
        resolveConnection({
          invoke: (method, ...params) =>
            new Promise((ok, fail) => {
              const id = next++
              waits.set(id, { ok, fail })
              socket.send(JSON.stringify({ t: 'invoke', id, method, args: params }))
            }),
          close: () => socket.close(),
        })
      else if (frame.t === 'result') {
        waits.get(frame.id)?.ok(frame.result ?? frame.value)
        waits.delete(frame.id)
      } else if (frame.t === 'error') {
        waits.get(frame.id)?.fail(new Error(frame.message ?? JSON.stringify(frame)))
        waits.delete(frame.id)
      }
    })
  })
}

async function connected() {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (exited) throw new Error(`The service exited while starting:\n${log.join('').slice(-2000)}`)
    if (existsSync(socketPath)) {
      const host = await connect().catch(() => null)
      if (host) return host
    }
    await delay(500)
  }
  throw new Error('The service did not start in a minute.')
}

/** The host's own reading of its memory and swap, beside what the service reports. */
function hostReading() {
  const read = (name) => {
    try {
      return execFileSync('sysctl', ['-n', name], { encoding: 'utf8', timeout: 3000 }).trim()
    } catch {
      return ''
    }
  }
  const swap = /used = ([\d.]+)M/.exec(read('vm.swapusage'))
  const level = Number(read('kern.memorystatus_vm_pressure_level'))
  return {
    swapUsedMb: swap ? Number(swap[1]) : null,
    // macOS: 1 normal, 2 warning, 4 critical.
    pressureLevel: Number.isFinite(level) && level > 0 ? level : null,
    load1: loadavg()[0],
  }
}

const percentile = (values, share) => {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]
}
const round = (value) => (value === null || value === undefined ? null : Math.round(value * 10) / 10)

/** Times one call; a call that takes longer than ten seconds counts as that long and is left to end by itself. */
async function timed(host, method, ...params) {
  const started = performance.now()
  const result = await Promise.race([
    host.invoke(method, ...params).then(
      (value) => ({ value }),
      (error) => ({ error: String(error) }),
    ),
    delay(10_000).then(() => ({ late: true })),
  ])
  return { ms: performance.now() - started, ...result }
}

let host
const samples = []
const waits = new Map()
const paused = new Set()
let pauseEvents = 0
let summary
try {
  host = await connected()
  if (options.limit !== null) {
    const preferences = await host.invoke('settings.app.get')
    await host.invoke('settings.app.set', { ...preferences, agentsAtOnce: options.limit })
  }
  const { project } = await host.invoke('projects.addFolder', repo)
  const load = `[load mem=${options.mem} cpu=${options.cpu} secs=${options.secs} turns=${options.turns} cmd="pnpm test"]`
  const waiting = `[load mem=0 cpu=0 secs=${options.secs * options.turns} turns=1 cmd="gh run watch 1"]`
  const threads = [
    ...Array.from({ length: options.agents }, (_, index) => ({
      prompt: `${load} thread ${index + 1}`,
      title: `Load ${index + 1}`,
      project: project.name,
    })),
    ...Array.from({ length: options.remote }, (_, index) => ({
      prompt: `${waiting} remote ${index + 1}`,
      title: `Remote ${index + 1}`,
      project: project.name,
    })),
  ]
  // An agent may start eight threads for one request before the person is asked, so a larger load is spread over
  // several starting threads, as several chats would.
  const parents = []
  const startedAt = Date.now()
  for (let from = 0; from < threads.length; from += 8) {
    const parent = await host.invoke('tasks.create', {
      projectId: project.id,
      title: `Stress parent ${parents.length + 1}`,
      mode: 'current',
    })
    parents.push(parent.id)
    const call = { name: 'thread_start', arguments: { threads: threads.slice(from, from + 8) } }
    await host.invoke('agent.start', parent.id, `[slow] <tool-call>${JSON.stringify(call)}</tool-call>`)
  }
  const expected = threads.length
  let done = 0
  let seen = 0
  let peakWorking = 0
  while (Date.now() - startedAt < options.timeout * 1000) {
    await delay(1000)
    const [snapshot, list, servers] = [
      await timed(host, 'resources.snapshot'),
      await timed(host, 'tasks.list'),
      await timed(host, 'servers.list'),
    ]
    const room = snapshot.value?.room
    const tasks = (list.value ?? []).filter((task) => !parents.includes(task.id))
    seen = Math.max(seen, tasks.length)
    const working = tasks.filter((task) => ['running', 'starting'].includes(task.executionState)).length
    peakWorking = Math.max(peakWorking, working)
    done = tasks.filter((task) => task.executionState === 'idle' || task.executionState === 'stopped').length
    const now = Date.now()
    for (const entry of room?.waiting ?? []) if (!waits.has(entry.taskId)) waits.set(entry.taskId, { since: now })
    for (const [taskId, wait] of waits)
      if (!wait.until && !(room?.waiting ?? []).some((entry) => entry.taskId === taskId)) wait.until = now
    for (const entry of room?.paused ?? [])
      if (!paused.has(entry.taskId)) {
        paused.add(entry.taskId)
        pauseEvents += 1
      }
    for (const taskId of [...paused])
      if (!(room?.paused ?? []).some((entry) => entry.taskId === taskId)) paused.delete(taskId)
    samples.push({
      at: now - startedAt,
      snapshotMs: snapshot.ms,
      listMs: list.ms,
      serversMs: servers.ms,
      late: [snapshot, list, servers].filter((call) => call.late).length,
      used: room?.used ?? null,
      limit: room?.limit ?? null,
      waiting: room?.waiting?.length ?? 0,
      paused: room?.paused?.length ?? 0,
      heavy: room?.heavyCommands ?? null,
      working,
      loopP99: snapshot.value?.responsiveness?.p99Ms ?? null,
      loopMax: snapshot.value?.responsiveness?.maxMs ?? null,
      pressure: snapshot.value?.pressure ?? null,
      ...hostReading(),
    })
    if (seen >= expected && done >= expected && now - startedAt > 5000) break
    // The starting turns are long over and started nothing: waiting longer shows nothing.
    if (!seen && now - startedAt > 45_000) break
  }
  if (seen < expected) {
    // Some threads never started: what the starting agents did says why.
    const sessions = (await Promise.all(parents.map((id) => host.invoke('agent.list', id).catch(() => [])))).flat()
    for (const session of sessions) {
      const events = await host
        .invoke('agent.events', session.id)
        .catch((error) => [{ kind: 'error', message: String(error) }])
      for (const event of events.slice(-12)) console.error(`chat: ${JSON.stringify(event).slice(0, 600)}`)
    }
  }
  const elapsed = (Date.now() - startedAt) / 1000
  const waited = [...waits.values()].map((wait) => ((wait.until ?? Date.now()) - wait.since) / 1000)
  const calls = samples.flatMap((sample) => [sample.snapshotMs, sample.listMs, sample.serversMs])
  const swap = samples.map((sample) => sample.swapUsedMb).filter((value) => value !== null)
  summary = {
    label: options.label,
    options,
    host: { cores: cpus().length, memoryGb: round(totalmem() / 1024 ** 3), platform: process.platform, loadAtStart },
    finished: done >= expected,
    threads: { expected, seen, done, peakWorking },
    seconds: round(elapsed),
    throughputTurnsPerMinute: round((done * options.turns * 60) / elapsed),
    limit: { first: samples.find((sample) => sample.limit !== null)?.limit ?? null, lowest: null, highest: null },
    admission: {
      waited: waited.length,
      medianSeconds: round(percentile(waited, 0.5)),
      longestSeconds: round(waited.length ? Math.max(...waited) : null),
    },
    heavyQueue: { peakRunning: Math.max(0, ...samples.map((sample) => sample.heavy ?? 0)) },
    autoPause: { events: pauseEvents, peakThreads: Math.max(0, ...samples.map((sample) => sample.paused)) },
    service: {
      callP50Ms: round(percentile(calls, 0.5)),
      callP99Ms: round(percentile(calls, 0.99)),
      callMaxMs: round(calls.length ? Math.max(...calls) : null),
      lateCalls: samples.reduce((sum, sample) => sum + sample.late, 0),
      loopP99Ms: round(Math.max(0, ...samples.map((sample) => sample.loopP99 ?? 0))),
      loopMaxMs: round(Math.max(0, ...samples.map((sample) => sample.loopMax ?? 0))),
    },
    memory: {
      swapStartMb: swap[0] ?? null,
      swapPeakMb: swap.length ? Math.max(...swap) : null,
      swapGrowthMb: swap.length ? round(Math.max(...swap) - swap[0]) : null,
      worstPressureLevel: Math.max(0, ...samples.map((sample) => sample.pressureLevel ?? 0)) || null,
      pressureSeconds: samples.filter((sample) => sample.pressure?.memory).length,
    },
    processor: {
      peakLoad1: round(Math.max(0, ...samples.map((sample) => sample.load1))),
      pressureSeconds: samples.filter((sample) => sample.pressure?.cpu).length,
    },
  }
  const limits = samples.map((sample) => sample.limit).filter((value) => value !== null)
  summary.limit.lowest = limits.length ? Math.min(...limits) : null
  summary.limit.highest = limits.length ? Math.max(...limits) : null
} finally {
  await host?.invoke('background.stop').catch(() => {})
  host?.close()
  for (let attempt = 0; attempt < 40 && !exited; attempt += 1) await delay(250)
  if (!exited) service.kill('SIGKILL')
  // The load processes are the service's children and end with their turns; any still alive would hold memory.
  try {
    execFileSync('pkill', ['-f', base], { stdio: 'ignore' })
  } catch {
    // Nothing of this run is left.
  }
  if (options.out) {
    mkdirSync(options.out, { recursive: true })
    writeFileSync(join(options.out, `${options.label}.json`), JSON.stringify({ summary, samples }, null, 2))
    // The service writes its own log into its profile; what it printed comes after it.
    const own = join(profile, 'background.log')
    writeFileSync(
      join(options.out, `${options.label}.log`),
      `${existsSync(own) ? readFileSync(own, 'utf8') : ''}\n${log.join('')}`,
    )
  }
  rmSync(base, { recursive: true, force: true })
}
console.log(JSON.stringify(summary, null, 2))
if (!summary?.finished) process.exit(1)
