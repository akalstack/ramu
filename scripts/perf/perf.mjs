/* global document, window, requestAnimationFrame */
// Measures the built desktop app against scripts/perf/budgets.json under the loads a person puts on it: idle, one
// thread streaming, a phone following one thread, three threads streaming while they type, and five streaming while
// they switch threads. The test agent (RAMU_FAKE_AGENT=1) streams, so no model usage is spent.
//
//   pnpm build && pnpm perf:check                        short run; fails above a budget times its headroom
//   node scripts/perf/perf.mjs --baseline --visible       full-length run with the window on screen
//   node scripts/perf/perf.mjs --baseline --out output/perf --label before
//   node scripts/perf/perf.mjs --long                    days of use in some ten minutes, against its own limits
//   pnpm perf:growth                                     the same kind of use for a few minutes; fails when it adds up
//   pnpm perf:writes                                     about a minute: only what the service writes to disk
//   node scripts/perf/perf.mjs --startup 10              only starts the app, ten times, and reads how long each took
//
// It starts the app on a profile it creates and removes, never the installed one. Run it alone: other work on the
// host is part of what it reads.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { cpus, loadavg, tmpdir, totalmem } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron as electron } from 'playwright-core'
import { hostSubscription } from '../../apps/mobile/src/runtime/hostSubscription.ts'
import {
  connect,
  evaluateBudgets,
  formatBudgetLines,
  inspectProcess,
  percentile,
  reading,
  round,
  selectPerfRunner,
  startupReading,
  usageBetween,
  writesPerHour,
  writtenMb,
} from './lib.mjs'
import { countTimers, longSession } from './longSession.mjs'

const root = resolve(import.meta.dirname, '../..')
const argv = process.argv.slice(2)
const flag = (name) => argv.includes(`--${name}`)
const value = (name, fallback) => {
  const index = argv.indexOf(`--${name}`)
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback
}
const baseline = flag('baseline')
const short = flag('growth')
const longRun = short || flag('long')
const writesOnly = flag('writes')
const label = value('label', baseline ? 'baseline' : short ? 'growth' : 'check')
const out = resolve(value('out', join(root, 'output/perf')))
const budgets = JSON.parse(readFileSync(join(import.meta.dirname, 'budgets.json'), 'utf8'))
// Seconds each load is read for: the baseline's are long enough to average out, the check's short enough to gate.
const span = baseline
  ? { settle: 20, idle: 60, stream: 30, seed: 10 }
  : { settle: flag('writes') ? 8 : 25, idle: Number(value('idle', 15)), stream: flag('writes') ? 20 : 10, seed: 4 }

// Other work on the host is part of every reading: with --calm <seconds>, wait that long at most for the load average to
// fall under half the cores before starting.
const calmLoad = cpus().length / 2
const calmBy = Date.now() + Number(value('calm', 0)) * 1000
while (loadavg()[0] > calmLoad && Date.now() < calmBy) await delay(5000)

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-perf-')))
const profile = join(dir, 'profile')
const repo = join(dir, 'repo')
const socketPath = join(
  tmpdir(),
  `ramu-${process.getuid()}-${createHash('sha256').update(profile).digest('hex').slice(0, 20)}.sock`,
)
mkdirSync(repo, { recursive: true })
writeFileSync(join(repo, 'README.md'), '# Perf\n')
for (const git of [
  ['init', '-q', '-b', 'main'],
  ['add', '.'],
  ['-c', 'user.name=perf', '-c', 'user.email=perf@example.com', 'commit', '-q', '-m', 'init'],
])
  execFileSync('git', git, { cwd: repo })

const env = {
  ...process.env,
  RAMU_USER_DATA: profile,
  RAMU_WORKTREES: join(dir, 'worktrees'),
  RAMU_FAKE_AGENT: '1',
  RAMU_E2E_HEADLESS: '1',
  // The service ends with this run, even if the app outlives it.
  RAMU_EXIT_WITH_PID: String(process.pid),
}
delete env.ELECTRON_RENDERER_URL
delete env.ELECTRON_RUN_AS_NODE

const log = (line) => console.error(`[perf ${((performance.now() - started) / 1000).toFixed(0)}s] ${line}`)
const started = performance.now()
const runner = selectPerfRunner()
const result = {
  label,
  mode: baseline ? 'baseline' : 'check',
  runner,
  host: {
    memoryGb: round(totalmem() / 1024 ** 3),
    load1AtStart: round(loadavg()[0]),
    swapUsedMb: (() => {
      try {
        return Number(/used = ([\d.]+)M/.exec(execFileSync('sysctl', ['-n', 'vm.swapusage'], { encoding: 'utf8' }))[1])
      } catch {
        return null
      }
    })(),
  },
  phases: {},
}

let app
let page
let host
let phone
let servicePid
let serviceInspector
const errors = []
let appLog = ''
const launch = () =>
  electron.launch({
    ...(env.RAMU_PACKAGED_EXECUTABLE
      ? { executablePath: env.RAMU_PACKAGED_EXECUTABLE, args: [] }
      : { args: [join(root, 'apps/desktop')] }),
    cwd: join(root, 'apps/desktop'),
    env,
    timeout: 30_000,
  })

/**
 * Starts the app `count` times on a service that already runs, as reopening it does, and reads each from Chromium's own
 * startup trace. Nothing is attached to these starts: with a debugger on, V8 parses every script again whenever its code
 * makes an error while loading, which added 110 ms no person waits for. The start that also starts the service is left out.
 */
async function startup(count) {
  const executable = env.RAMU_PACKAGED_EXECUTABLE ?? createRequire(join(root, 'package.json'))('electron')
  const starts = []
  for (let n = 0; n <= count; n += 1) {
    const file = join(dir, `startup-${n}.json`)
    const child = spawn(
      executable,
      [
        // As Playwright starts it: this profile never asks for the person's keychain.
        '--use-mock-keychain',
        ...(env.RAMU_PACKAGED_EXECUTABLE ? [] : [join(root, 'apps/desktop')]),
        '--trace-startup=v8,loading,blink.user_timing,devtools.timeline',
        `--trace-startup-file=${file}`,
        '--trace-startup-duration=4',
        '--trace-startup-format=json',
      ],
      { cwd: join(root, 'apps/desktop'), env, stdio: 'ignore' },
    )
    const exited = new Promise((done) => child.once('exit', done))
    // The trace is written once its time is up; it is whole when it stops growing.
    let size = 0
    for (let waited = 0; waited < 80; waited += 1) {
      await delay(250)
      const now = statSync(file, { throwIfNoEntry: false })?.size ?? 0
      if (now && now === size) break
      size = now
    }
    child.kill('SIGKILL')
    await exited
    if (!size) throw new Error('The app wrote no startup trace')
    const read = startupReading(JSON.parse(readFileSync(file, 'utf8')).traceEvents)
    if (!read) throw new Error('The app was not ready within its startup trace')
    if (n) starts.push(read)
  }
  return Object.fromEntries(
    Object.keys(starts[0]).map((name) => {
      const values = starts.map((start) => start[name]).filter((ms) => ms !== null)
      return [name, { p50: round(percentile(values, 0.5)), p95: round(percentile(values, 0.95)) }]
    }),
  )
}

/** Puts the loads a person causes on the app, one after another. */
async function loads() {
  app = await launch()
  const electronPid = app.process().pid
  for (const stream of [app.process().stdout, app.process().stderr])
    stream?.on('data', (chunk) => (appLog = (appLog + chunk.toString()).slice(-8000)))
  app.process().on('exit', (code, signal) => (appLog += `\nThe desktop app exited: ${code ?? signal}`))
  page = await app.firstWindow({ timeout: 15_000 })
  page.on('pageerror', (error) => errors.push(error.message))
  // macOS ends an app with no Dock icon about 30 seconds after it starts, and the test mode hides it.
  await app.evaluate(({ app }) => app.dock?.show())
  await page.waitForSelector('nav.app-sidebar .sidebar-place[data-place="needs-you"]', { timeout: 30_000 })
  // A window that was never shown keeps the GPU process drawing at idle, which a person's window does not, so it is
  // shown without focus. Unless --visible asks to watch, it is see-through and lets clicks pass, so a run stays out of
  // the way of whoever uses the computer.
  await app.evaluate(({ BrowserWindow }, visible) => {
    const window = BrowserWindow.getAllWindows()[0]
    window?.setSize(1400, 900)
    if (!visible) {
      window?.setOpacity(0)
      window?.setIgnoreMouseEvents(true)
    }
    window?.showInactive()
  }, flag('visible'))
  host = await connect(socketPath)
  servicePid = (await host.invoke('background.status')).pid
  // The main process's own loop, as the service reads its own.
  await app.evaluate(() => {
    const { monitorEventLoopDelay } = process.getBuiltinModule('node:perf_hooks')
    globalThis.perfLoop = monitorEventLoopDelay({ resolution: 10 })
  })
  const watchMainLoop = (on) => app.evaluate((_, on) => globalThis.perfLoop[on ? 'enable' : 'disable'](), on)
  const mainLoop = () =>
    app.evaluate(() => {
      const loop = globalThis.perfLoop
      const value = { p99Ms: loop.percentile(99) / 1e6, maxMs: loop.max / 1e6 }
      loop.reset()
      return value
    })
  // The window's own frames: long tasks, and how long input waits for the next paint.
  await page.evaluate(() => {
    window.perf = { longTasks: [], inputs: [] }
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.perf.longTasks.push(entry.duration)
    }).observe({ type: 'longtask' })
    document.addEventListener(
      'keydown',
      (event) => {
        const pressed = event.timeStamp
        requestAnimationFrame(() => setTimeout(() => window.perf.inputs.push(performance.now() - pressed)))
      },
      true,
    )
  })
  // The long-task reading is only worth its zero if a task it must see shows up.
  result.longTaskProbeMs = await page.evaluate(
    () =>
      new Promise((done) => {
        setTimeout(() => {
          const began = performance.now()
          while (performance.now() - began < 120);
          setTimeout(() => done(Math.max(0, ...window.perf.longTasks)), 200)
        })
      }),
  )
  if (!(result.longTaskProbeMs >= 100))
    throw new Error(`The window did not report a 120 ms task (${result.longTaskProbeMs})`)

  serviceInspector = flag('profile') ? await inspectProcess(servicePid) : null
  if (flag('profile') && !serviceInspector) log('the service opened no inspector; profiling the windows only')
  await serviceInspector?.send('Profiler.enable')
  const { project } = await host.invoke('projects.addFolder', repo)
  if (longRun) {
    // The page starts over with its timers counted from its first line.
    await page.addInitScript(countTimers)
    await page.reload()
    await page.waitForSelector('nav.app-sidebar .sidebar-place[data-place="needs-you"]', { timeout: 30_000 })
    result.long = await longSession({
      page,
      host,
      projectId: project.id,
      electronPid,
      servicePid,
      count: Number(value('threads', short ? 10 : 30)),
      turns: Number(value('turns', short ? 1 : 3)),
      switches: Number(value('switches', 500)),
      blocks: Number(value('blocks', short ? 4 : 6)),
      rounds: Number(value('rounds', short ? 9 : 45)),
      short,
      log,
    })
    return
  }
  const threads = []
  for (let n = 1; n <= 5; n += 1)
    threads.push(await host.invoke('tasks.create', { projectId: project.id, title: `Perf ${n}`, mode: 'current' }))
  const states = async () =>
    new Map((await host.invoke('tasks.list')).map((task) => [task.id, task.executionState ?? task.state]))
  const settled = async (limitSeconds = 60) => {
    for (let waited = 0; waited < limitSeconds * 2; waited += 1) {
      const now = await states()
      if ([...threads, ...longThreads].every((thread) => !['running', 'starting'].includes(now.get(thread.id)))) return
      await delay(500)
    }
    throw new Error('Threads were still running after the load ended')
  }
  const stream = (count, seconds, rate = 30) =>
    Promise.all(
      threads
        .slice(0, count)
        // A thread is named after its message, so each says which one it is.
        .map((thread) =>
          host.invoke('agent.start', thread.id, `${thread.title} [stream secs=${seconds} rate=${rate}]`),
        ),
    )
  // Two very long conversations, some 5,000 events each. They are archived once read, so the loads below are five threads.
  const longThreads = []
  for (let n = 1; n <= 2; n += 1)
    longThreads.push(
      await host.invoke('tasks.create', { projectId: project.id, title: `Perf long ${n}`, mode: 'current' }),
    )
  // Each thread gets a transcript to open: a few minutes of a real reply's length, streamed fast.
  log('seeding transcripts')
  const [, ...longStarted] = await Promise.all([
    stream(5, span.seed, 200),
    ...longThreads.map((thread) => host.invoke('agent.start', thread.id, `${thread.title} [steps count=1600]`)),
  ])
  await settled()
  await page.waitForSelector('nav.app-sidebar [data-task-row]', { timeout: 15_000 })

  /** Clicks a thread's row and gives the time until its conversation is painted. */
  const openThread = (thread) =>
    page.evaluate(
      ({ id, title }) =>
        new Promise((done, fail) => {
          const row = document.querySelector(`nav.app-sidebar [data-task-row][data-task-id="${id}"]`)
          if (!row) return fail(new Error(`No sidebar row for ${id}`))
          const clicked = performance.now()
          row.click()
          const check = () => {
            const pane = document.querySelector('section.task-pane[data-panel-visible]')
            const region = pane?.querySelector('[role="region"][aria-label="Conversation"]')
            const shown =
              row.classList.contains('active') &&
              // The thread left behind stays on screen until the new one is ready, and does not count as shown.
              pane?.querySelector('.task-header')?.textContent.includes(title) &&
              region &&
              !region.classList.contains('invisible') &&
              region.querySelector('[data-transcript-row]')
            if (shown) requestAnimationFrame(() => setTimeout(() => done(performance.now() - clicked)))
            else if (performance.now() - clicked > 10_000) fail(new Error(`Thread ${id} did not paint`))
            else requestAnimationFrame(check)
          }
          check()
        }),
      { id: thread.id, title: thread.title },
    )

  // The very first thread also loads the conversation view's own code, so a short one goes first.
  log('opening very long conversations')
  await openThread(threads[0])
  await delay(500)
  const longOpens = []
  for (const thread of longThreads) {
    longOpens.push(round(await openThread(thread)))
    await delay(300)
  }
  result.longThreadOpen = {
    events: (await host.invoke('agent.events', longStarted[0].id)).length,
    coldMs: longOpens,
  }
  await openThread(threads[0])
  for (const { id } of longThreads) await host.invoke('tasks.archive', id, true)

  log('settling')
  await delay(span.settle * 1000)

  /** Reads one load: CPU and memory per process, both loops, service call latency and, with a phone, its socket. */
  async function phase(name, seconds, during = async () => {}) {
    log(`${name} for ${seconds}s`)
    // Reading the main process's loop wakes it 100 times a second and the calls wake the service twice, so an idle
    // reading takes neither: together they used about as much as the idle app.
    const watched = name !== 'idle'
    await watchMainLoop(watched)
    await mainLoop()
    await page.evaluate(() => {
      window.perf.longTasks = []
      window.perf.inputs = []
    })
    const phoneBefore = phone ? { ...phone.counts, channels: { ...phone.counts.channels } } : null
    const before = reading(electronPid, servicePid)
    const writtenBefore = writtenMb(servicePid)
    const calls = []
    let calling = watched
    const pinging = (async () => {
      while (calling) {
        const began = performance.now()
        await host.invoke('background.status')
        calls.push(performance.now() - began)
        await delay(500)
      }
    })()
    // --profile keeps a CPU profile of the window for each load, to open in DevTools' Performance panel.
    const cdp = flag('profile') ? await app.context().newCDPSession(page) : null
    if (cdp) {
      await cdp.send('Profiler.enable')
      await cdp.send('Profiler.start')
      // The main process too, through its own inspector.
      await app.evaluate(() => {
        const { Session } = process.getBuiltinModule('node:inspector')
        globalThis.perfProfiler = new Session()
        globalThis.perfProfiler.connect()
        globalThis.perfProfiler.post('Profiler.enable')
        globalThis.perfProfiler.post('Profiler.start')
      })
      await serviceInspector?.send('Profiler.start')
    }
    const work = during()
    await delay((seconds * 1000) / 2)
    // What keeps the window painting: every running animation halfway through the load, by name and element.
    const animations = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((animation) => animation.playState === 'running')
        .map((animation) => {
          const target = animation.effect?.target
          const name = animation.animationName ?? animation.transitionProperty ?? animation.id ?? 'script'
          const where = target ? `${target.tagName.toLowerCase()}.${[...target.classList].slice(0, 3).join('.')}` : ''
          return `${name} ${where}`
        }),
    )
    await delay((seconds * 1000) / 2)
    const extra = await work
    if (cdp) {
      const { profile: cpu } = await cdp.send('Profiler.stop')
      mkdirSync(out, { recursive: true })
      writeFileSync(join(out, `${label}-${name}.cpuprofile`), JSON.stringify(cpu))
      await cdp.detach()
      const main = await app.evaluate(
        () =>
          new Promise((done) =>
            globalThis.perfProfiler.post('Profiler.stop', (_error, value) => {
              globalThis.perfProfiler.disconnect()
              done(JSON.stringify(value.profile))
            }),
          ),
      )
      writeFileSync(join(out, `${label}-${name}-main.cpuprofile`), main)
      const service = await serviceInspector?.send('Profiler.stop')
      if (service) writeFileSync(join(out, `${label}-${name}-service.cpuprofile`), JSON.stringify(service.profile))
    }
    calling = false
    await pinging
    const after = reading(electronPid, servicePid)
    const usage = usageBetween(before, after)
    const written = writesPerHour(writtenBefore, writtenMb(servicePid), usage.seconds)
    const window = await page.evaluate(() => ({
      longTaskMaxMs: Math.max(0, ...window.perf.longTasks),
      longTasks: window.perf.longTasks.length,
      heapMb: Math.round(performance.memory.usedJSHeapSize / 1024 / 1024),
    }))
    const snapshot = await host.invoke('resources.snapshot').catch(() => null)
    result.phases[name] = {
      ...usage,
      serviceWritesMbPerHour: written,
      mainLoop: watched
        ? await mainLoop().then((loop) => ({ p99Ms: round(loop.p99Ms), maxMs: round(loop.maxMs) }))
        : null,
      serviceLoop: snapshot?.responsiveness ?? null,
      load1: round(loadavg()[0]),
      serviceCallP50Ms: round(percentile(calls, 0.5)),
      serviceCallP99Ms: round(percentile(calls, 0.99)),
      renderer: { longTaskMaxMs: round(window.longTaskMaxMs), longTasks: window.longTasks, heapMb: window.heapMb },
      animations: Object.entries(
        animations.reduce((counts, name) => ({ ...counts, [name]: (counts[name] ?? 0) + 1 }), {}),
      ).map(([name, count]) => (count > 1 ? `${name} x${count}` : name)),
      ...(phoneBefore
        ? {
            phone: {
              messagesPerSecond: round((phone.counts.frames - phoneBefore.frames) / usage.seconds),
              kbPerSecond: round((phone.counts.bytes - phoneBefore.bytes) / 1024 / usage.seconds),
              byChannel: Object.fromEntries(
                Object.entries(phone.counts.channels)
                  .map(([name, count]) => [name, count - (phoneBefore.channels[name] ?? 0)])
                  .filter(([, count]) => count > 0),
              ),
            },
          }
        : {}),
      ...(extra ?? {}),
    }
    log(JSON.stringify(result.phases[name]))
  }

  await phase('idle', span.idle)

  await phase('stream1', span.stream, () => stream(1, span.stream + 2).then(() => undefined))
  await settled()
  if (writesOnly) return

  // The phone follows one thread's transcript in full, by the agent session that streams it, as its thread screen does;
  // every other thread arrives in brief.
  phone = await connect(socketPath, hostSubscription([]))
  await phase('phone', span.stream, async () => {
    await stream(1, span.stream + 2)
    const sessions = await host.invoke('agent.list', threads[0].id)
    const session = sessions.find((each) => ['running', 'starting'].includes(each.state)) ?? sessions.at(-1)
    await phone.subscribe(hostSubscription([{ channels: ['agent:event'], keys: { 'agent:event': [session.id] } }]))
  })
  await settled()
  phone.close()
  phone = null

  // Typing in the open thread's composer while three threads stream.
  const row = (thread) => page.locator(`nav.app-sidebar [data-task-row][data-task-id="${thread.id}"]`)
  await row(threads[0]).click()
  const composer = page.locator('section.task-pane[data-panel-visible] [data-composer-input]')
  await composer.waitFor({ timeout: 15_000 })
  await phase('stream3Typing', span.stream, async () => {
    await stream(3, span.stream + 2)
    await delay(1000)
    await page.evaluate(() => {
      window.perf.longTasks = []
      window.perf.inputs = []
    })
    await composer.click()
    const text = 'Check the session refresh path and keep the retry once. '
    const ends = Date.now() + (span.stream - 2) * 1000
    while (Date.now() < ends) await composer.pressSequentially(text.slice(0, 12), { delay: 70 })
    const typing = await page.evaluate(() => ({ inputs: window.perf.inputs, longTasks: window.perf.longTasks }))
    await composer.press('ControlOrMeta+a')
    await composer.press('Backspace')
    return {
      typing: {
        keys: typing.inputs.length,
        inputToPaintP50Ms: round(percentile(typing.inputs, 0.5)),
        inputToPaintP95Ms: round(percentile(typing.inputs, 0.95)),
        inputToPaintMaxMs: round(Math.max(0, ...typing.inputs)),
        longTaskMaxMs: round(Math.max(0, ...typing.longTasks)),
      },
    }
  })
  await settled()

  // Switching between the five threads while they all stream; each opens once cold, then from its kept pane.
  await phase('stream5Open', span.stream, async () => {
    await stream(5, span.stream + 2)
    await delay(500)
    const opens = []
    const ends = Date.now() + (span.stream - 2) * 1000
    for (let index = 0; Date.now() < ends || index < 5; index += 1) {
      const thread = threads[(index + 1) % threads.length]
      const ms = await openThread(thread)
      opens.push({ ms, cold: index < threads.length - 1 })
      await delay(150)
    }
    const all = opens.map((open) => open.ms)
    return {
      threadOpen: {
        opens: opens.length,
        p50Ms: round(percentile(all, 0.5)),
        p95Ms: round(percentile(all, 0.95)),
        maxMs: round(Math.max(...all)),
        coldMaxMs: round(Math.max(...opens.filter((open) => open.cold).map((open) => open.ms))),
      },
    }
  })
  await settled()
}

try {
  const starts = Number(value('startup', 0))
  if (starts) {
    result.startup = await startup(starts)
    host = await connect(socketPath)
    servicePid = (await host.invoke('background.status')).pid
  } else await loads()
} catch (error) {
  result.error = String(error?.stack ?? error)
  console.error(result.error)
  try {
    console.error(`Desktop app output:\n${appLog}`)
    console.error(`Background service log:\n${readFileSync(join(profile, 'background.log'), 'utf8').slice(-4000)}`)
  } catch {}
} finally {
  phone?.close()
  serviceInspector?.close()
  if (app) {
    const forced = setTimeout(() => app.process().kill('SIGKILL'), 5_000)
    await Promise.race([app.close().catch(() => {}), delay(8_000)])
    clearTimeout(forced)
  }
  await host?.invoke('background.stop').catch(() => {})
  host?.close()
  await delay(500)
  if (servicePid)
    try {
      process.kill(servicePid, 0)
      process.kill(servicePid, 'SIGKILL')
    } catch {}
  rmSync(dir, { recursive: true, force: true })
}

const p = result.phases
const long = result.long
const growth = {
  growthHeapMb: long?.growth?.heapMb,
  growthDetached: long?.growth?.detached,
  growthListeners: long?.growth?.listeners,
  growthKept: long?.growth?.kept,
}
const writes = {
  idleWritesMbPerHour: p.idle?.serviceWritesMbPerHour,
  streamWritesMbPerHour: p.stream1?.serviceWritesMbPerHour,
}
const measured = short
  ? growth
  : longRun
    ? {
        ...growth,
        longHeapGrowthMb: long && round(long.steps.switched.heapMb - long.steps.settled.heapMb),
        longHeapLateGrowthMb: long && round(long.steps.switched.heapMb - long.steps.halfway.heapMb),
        longNodes: long?.steps.panels.nodes,
        longListeners: long?.steps.panels.listeners,
        longBlockMs: long?.longestBlockMs,
        longIdleCpuPercent: long?.idle.cpuPercent,
      }
    : writesOnly
      ? writes
      : {
          ...writes,
          idleCpuPercent: p.idle?.cpuPercent,
          rssMbFiveThreads: p.stream5Open?.rssMb,
          threadOpenP95Ms: p.stream5Open?.threadOpen?.p95Ms,
          longThreadOpenMs: result.longThreadOpen && Math.max(...result.longThreadOpen.coldMs),
          typingInputToPaintP95Ms: p.stream3Typing?.typing?.inputToPaintP95Ms,
          typingLongTaskMaxMs: p.stream3Typing?.typing?.longTaskMaxMs,
        }
const { headroom, results: evaluated } = evaluateBudgets(measured, budgets, { baseline, runner })
result.budgets = result.startup ? {} : evaluated
result.rendererErrors = errors
result.seconds = round((performance.now() - started) / 1000)
mkdirSync(out, { recursive: true })
writeFileSync(join(out, `${label}.json`), JSON.stringify(result, null, 2))
console.log(JSON.stringify(result, null, 2))
for (const line of formatBudgetLines(result.budgets, { runner, headroom })) console.error(line)
const failed = Object.entries(result.budgets).filter(([, budget]) => !budget.pass)
for (const [name, budget] of failed) {
  const activeLimit = runner === 'ci' ? budget.ciLimit : budget.limit
  console.error(
    `Over budget (${runner}): ${name} ${budget.actual} > ${activeLimit}${headroom > 1 ? ` x ${headroom}` : ''} (local ${budget.limit}, ci ${budget.ciLimit})`,
  )
}
// A shared runner can stall for a few seconds; a budget fails the check only when a second full run is over it too.
const attempt = Number(value('attempt', 1))
if (!result.error && failed.length && !baseline && attempt < Number(value('attempts', 1))) {
  console.error(`Run ${attempt} was over budget; running again.`)
  const again = argv.filter((arg, index) => arg !== '--attempt' && argv[index - 1] !== '--attempt')
  const { status } = spawnSync(
    process.execPath,
    [...process.execArgv, process.argv[1], ...again, '--attempt', String(attempt + 1)],
    {
      stdio: 'inherit',
    },
  )
  process.exit(status ?? 1)
}
if (result.error || (failed.length && !baseline)) process.exit(1)
