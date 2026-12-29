#!/usr/bin/env node
// Measures what many open threads, and threads waiting for pull request checks, cost a Ramu service.
//
//   pnpm --filter @ramu/server build
//   pnpm perf:service                 about a minute: fails when the service pauses longer than its budget
//   node scripts/load/many-threads.mjs --threads 150 --waiting 50 --label before
//   node scripts/load/many-threads.mjs --threads 190 --worktrees 46 --reviews 35 --projects 25 --working 3 --desktop .
//                                     the built desktop app on the same service: opening it, threads and pages
//
// It starts its own service on a profile it creates and removes (never the installed one), with the test agent and a
// GitHub answered inside the process, so it uses no model, account or network. One thread made through the service is
// copied `--threads` times with a long history; `--waiting` of them follow a pull request whose checks never finish.
// One window and one phone are connected and read again on each event as the real ones do. It reads:
//   idle     nobody works for `--idle` seconds; 60 always holds exactly one look at the waiting pull requests
//   working  `--working` threads run short turns one after another for `--work` seconds
//   calls    each list asked `--asks` times on its own
// `--profile <folder>` keeps a CPU profile of each phase. Run one at a time; other work on the machine skews pauses.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, copyFileSync, rmSync, writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { connect, percentile, round } from '../perf/lib.mjs'
import { loadHost } from './host.mjs'
import { openDesktop } from './window.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const { values: args } = parseArgs({
  options: {
    threads: { type: 'string', default: '50' },
    waiting: { type: 'string', default: '10' },
    // How many have a worktree of their own, the first ones; the rest share their project's checkout. All by default.
    worktrees: { type: 'string' },
    projects: { type: 'string', default: '3' },
    events: { type: 'string', default: '440' },
    // The history of the threads that work, as the chat a person talks to most is far longer than the rest.
    long: { type: 'string', default: '20000' },
    reviews: { type: 'string', default: '19' },
    tabs: { type: 'string', default: '8' },
    settle: { type: 'string', default: '18' },
    idle: { type: 'string', default: '60' },
    work: { type: 'string', default: '15' },
    working: { type: 'string', default: '1' },
    asks: { type: 'string', default: '5' },
    label: { type: 'string', default: 'run' },
    // Judge the reading by budgets.json, with the sizes of a busy real host: `pnpm perf:service`.
    check: { type: 'boolean', default: false },
    // A checkout whose built app opens on this service instead of the made-up clients, to read what the window takes.
    desktop: { type: 'string' },
    attempt: { type: 'string', default: '1' },
    out: { type: 'string' },
    profile: { type: 'string' },
    // Another checkout's built service, to compare two versions with the same test.
    server: { type: 'string', default: join(here, '../../apps/server/dist/cli.js') },
  },
})
if (args.check)
  Object.assign(args, {
    ...{ threads: '190', waiting: '20', worktrees: '46', reviews: '35', settle: '8', idle: '10' },
    ...{ work: '14', working: '3', asks: '2' },
  })
const [
  threads,
  waiting,
  eventsEach,
  longEvents,
  reviewsEach,
  tabs,
  settleSeconds,
  idleSeconds,
  workSeconds,
  working,
  asks,
] = [
  args.threads,
  args.waiting,
  args.events,
  args.long,
  args.reviews,
  args.tabs,
  args.settle,
  args.idle,
  args.work,
  args.working,
  args.asks,
].map(Number)
const isolated = Math.max(waiting, Number(args.worktrees ?? threads))
const entry = resolve(args.server)
if (!existsSync(entry)) {
  console.error('Build the service first: pnpm --filter @ramu/server build')
  process.exit(2)
}

const server = loadHost({
  entry,
  threads,
  waiting,
  isolated,
  projects: Number(args.projects),
  eventsEach,
  longEvents,
  reviewsEach,
  working,
  profile: !!args.profile,
})
const { base, env, start, stop, template, seed, measured } = server

const SUMMARY_EVENTS = new Set([
  'state',
  'user',
  'settings',
  'provider-wait',
  'goal',
  'queue',
  'permission-request',
  'question',
  'elicitation',
  'secret-request',
  'request-resolved',
  'recovery',
])
// Threads on no screen arrive in brief, as both real clients ask.
const EVENTS = {
  channels: [],
  everything: true,
  skip: { 'agent:event': ['text', 'thinking', 'tool-use', 'tool-result', 'turn-diff'] },
}
const LIST = { recentDone: 20, keep: [] }

/** A connected client that reads again on events; `reads` counts every call it made. */
/** Calls whose answer was more than a client accepts, so the window never got it. */
const tooLarge = new Set()

async function client(subscription, onEvent) {
  const reads = {}
  const timers = new Map()
  // An event can come while the connection is still being made.
  let ready = false
  const connection = await connect(
    env.RAMU_SOCKET,
    subscription,
    (channel, payload) => ready && onEvent(self, channel, payload),
  )
  const self = {
    reads,
    ask: (method, ...params) => {
      reads[method] = (reads[method] ?? 0) + 1
      return connection.invoke(method, ...params).catch((error) => {
        if (/too large/.test(error.message)) tooLarge.add(method)
        throw error
      })
    },
    read: (method, ...params) => self.ask(method, ...params).catch(() => null),
    soon: (name, ms, run, restart = true) => {
      if (timers.has(name)) {
        if (!restart) return
        clearTimeout(timers.get(name))
      }
      timers.set(
        name,
        setTimeout(() => {
          timers.delete(name)
          void run()
        }, ms),
      )
    },
    counts: connection.counts,
    close: () => {
      for (const timer of timers.values()) clearTimeout(timer)
      connection.close()
    },
  }
  ready = true
  return self
}

/** The desktop window: `workspace.tsx`, `git/reviews.ts` and the Pull requests page's timer. */
function openWindow(open) {
  let threadsOnly = true
  // A window reads the reviews of the threads it shows, and before that could be asked, every thread's.
  const revisions = new Map()
  let ways = ['reviews.threadChanges', 'reviews.changes', 'reviews.list']
  const readReviews = async (self) => {
    for (const task of ways[0] === 'reviews.threadChanges' ? open.map((copy) => copy.task) : [null])
      try {
        const since = revisions.get(task)
        const answer = await self.ask(ways[0], ...(task ? [task] : []), ...(since ? [since] : []))
        if (ways[0] !== 'reviews.list') revisions.set(task, answer.revision)
      } catch (error) {
        if (/Unknown method/.test(error.message)) {
          ways = ways.slice(1)
          return readReviews(self)
        }
      }
  }
  const refresh = async (self) => {
    const [projects] = await Promise.all([
      self.read('projects.list'),
      self.read('tasks.list', LIST),
      self.read('workspaces.list'),
    ])
    await Promise.all((projects ?? []).map((project) => self.read('repos.list', project.id)))
    await Promise.all(open.map((copy) => self.read('tasks.bindings', copy.task)))
  }
  return client(EVENTS, (self, channel, payload) => {
    if (channel === 'background:changed') {
      if (payload?.scope !== 'reviews') void refresh(self)
      self.soon('reviews', 750, () => readReviews(self), false)
    } else if (channel === 'workspace:changed') {
      threadsOnly &&= payload?.scope === 'threads'
      self.soon('workspace', 60, () => {
        const light = threadsOnly
        threadsOnly = true
        return light ? self.read('tasks.list', LIST) : refresh(self)
      })
    } else if (channel === 'agent:event' && SUMMARY_EVENTS.has(payload?.event?.kind))
      self.soon('tasks', 50, () => self.read('tasks.list', LIST))
  })
}

/**
 * The phone in front: `store.tsx` reads everything on a workspace change and once a minute, and keeps each project's
 * repositories when only threads' own rows changed.
 */
async function openPhone() {
  let busy = null
  let threadsOnly = true
  const refresh = (self, light = false) =>
    (busy ??= (async () => {
      const [projects] = await Promise.all([
        self.read('projects.list'),
        self.read('tasks.list', LIST),
        self.read('agent.all'),
      ])
      if (!light) await Promise.all((projects ?? []).map((project) => self.read('repos.list', project.id)))
    })().finally(() => (busy = null)))
  const self = await client(EVENTS, (phone, channel, payload) => {
    if (channel !== 'workspace:changed') return
    threadsOnly &&= payload?.scope === 'threads'
    phone.soon('refresh', 120, () => {
      const light = threadsOnly
      threadsOnly = true
      return refresh(phone, light)
    })
  })
  const minute = setInterval(() => void refresh(self), 60_000)
  return { ...self, close: () => (clearInterval(minute), self.close()) }
}

const snapshotOf = (clients) =>
  Object.fromEntries(
    clients.map(([name, self]) => [name, { reads: { ...self.reads }, events: { ...self.counts.channels } }]),
  )
const since = (before, clients) =>
  Object.fromEntries(
    Object.entries(snapshotOf(clients)).map(([name, now]) => [
      name,
      Object.fromEntries(
        ['reads', 'events'].map((kind) => [
          kind,
          Object.fromEntries(
            Object.entries(now[kind])
              .map(([key, count]) => [key, count - (before[name][kind][key] ?? 0)])
              .filter(([, count]) => count),
          ),
        ]),
      ),
    ]),
  )

let host
let clients = []
let summary
let desktop
try {
  host = await start()
  const made = await template(host)
  await stop(host)
  const copies = seed(made)
  host = await start()
  let turns = 0
  const keepWorking = async (until) => {
    await Promise.all(
      copies.slice(-working).map(async (copy) => {
        while (Date.now() < until()) {
          await host.invoke('agent.send', copy.session, '[slow] go on')
          turns += 1
          for (let attempt = 0; attempt < 100; attempt += 1) {
            await delay(100)
            if ((await host.invoke('agent.get', copy.session)).state === 'idle') break
          }
        }
      }),
    )
  }
  if (args.desktop) {
    await delay(settleSeconds * 1000)
    const opening = await measured(async () => {
      desktop = await openDesktop(
        resolve(args.desktop),
        { ...env, RAMU_EXIT_WITH_PID: String(process.pid) },
        args.profile &&
          ((name, profile, trace) => {
            mkdirSync(args.profile, { recursive: true })
            writeFileSync(join(args.profile, `${args.label}-window-${name}.cpuprofile`), JSON.stringify(profile))
            writeFileSync(join(args.profile, `${args.label}-window-${name}.trace.json`), JSON.stringify(trace))
          }),
      )
      await delay(5000)
    })
    const { startMs, rowsMs, startTasks } = desktop
    const atStart = await desktop.memory()
    await desktop.listMore(16)
    const rows = await desktop.visible()
    // Each round with what the service itself did meanwhile.
    const readRound = async (name, cold) => {
      let window
      const service = await measured(async () => (window = await desktop.round(name, cold)))
      return { ...window, service }
    }
    const quiet = await readRound('quiet', rows.slice(0, 8))
    const afterQuiet = await desktop.memory()
    let ends = Infinity
    const load = keepWorking(() => ends)
    // A failure in the window ends the service under this, and is the one to report.
    load.catch(() => {})
    await delay(1500)
    const busy = await readRound('busy', rows.slice(8, 16))
    ends = 0
    await load
    const memory = { atStart, afterQuiet, afterBusy: await desktop.memory() }
    const { errors } = desktop
    const said = server
      .log()
      .split('\n')
      .filter((line) => /^The (service|computer)/.test(line))
    summary = {
      label: args.label,
      said,
      rows: rows.length,
      opening,
      startMs,
      rowsMs,
      startTasks,
      quiet,
      busy,
      memory,
      errors,
    }
  } else {
    const open = copies.slice(0, tabs)
    clients = [
      ['window', await openWindow(open)],
      ['phone', await openPhone()],
    ]
    // Work the start itself causes (the first look at every repository) is over before anything is read.
    await delay(settleSeconds * 1000)
    let before = snapshotOf(clients)
    const idle = { ...(await measured(() => delay(idleSeconds * 1000))), clients: since(before, clients) }
    before = snapshotOf(clients)
    const work = await measured(async () => {
      const until = Date.now() + workSeconds * 1000
      await keepWorking(() => until)
    })
    const workResult = { turns, ...work, clients: since(before, clients) }
    const calls = {}
    for (const [method, ...params] of [
      ['tasks.list', LIST],
      ['agent.all'],
      ['reviews.threadChanges', copies[0].task],
      ['agent.nextRoute', copies[0].session],
      ['tasks.bindings', copies[0].task],
      ['tasks.workspaceOptions', made.projects[0].id],
      ['forge.allPullRequests', false, false],
    ]) {
      const times = []
      let refused
      for (let ask = 0; ask < asks; ask += 1) {
        const started = performance.now()
        // One too large to send is a finding, not the end of the run.
        await host.invoke(method, ...params).catch((error) => (refused = error.message))
        times.push(performance.now() - started)
      }
      calls[method] = {
        p50Ms: round(percentile(times, 0.5)),
        maxMs: round(Math.max(...times)),
        ...(refused ? { refused } : {}),
      }
    }
    summary = { label: args.label, threads, waiting, load1: round(loadavg()[0]), idle, working: workResult, calls }
  }
} catch (error) {
  console.error(server.log().slice(-3000))
  throw error
} finally {
  for (const [, self] of clients) self.close()
  await desktop?.close()
  await stop(host)
  if (args.profile) {
    mkdirSync(args.profile, { recursive: true })
    for (const name of readdirSync(base).filter((entry) => entry.endsWith('.cpuprofile')))
      copyFileSync(join(base, name), join(args.profile, `${args.label}-${name}`))
  }
  rmSync(base, { recursive: true, force: true })
}
if (args.out) {
  mkdirSync(args.out, { recursive: true })
  writeFileSync(join(args.out, `${args.label}-${threads}-${waiting}.json`), JSON.stringify(summary, null, 2))
}
if (!args.check) console.log(JSON.stringify(summary, null, 2))
else {
  const budgets = JSON.parse(readFileSync(join(here, '../perf/budgets.json'), 'utf8'))
  const limit = budgets.serviceBlockMs.limit * budgets.checkHeadroom.limit
  const longest = Math.max(summary.idle.pauses.maxMs, summary.working.pauses.maxMs)
  console.log(
    `The service's longest pause with ${threads} threads: ${longest ? `${Math.round(longest)} ms` : 'none over 50 ms'} (fails above ${limit} ms). ` +
      `Processor while ${working} work: ${summary.working.cpuPercent}%.`,
  )
  if (tooLarge.size) console.log(`Answers too large for a window: ${[...tooLarge].join(', ')}.`)
  const failed = longest > limit || tooLarge.size > 0
  // One slow moment of the computer is not the service's: a second reading decides.
  if (failed && args.attempt === '1') {
    console.log('Reading once more…')
    const again = spawnSync(process.execPath, [...process.argv.slice(1), '--attempt', '2'], { stdio: 'inherit' })
    process.exitCode = again.status ?? 1
  } else process.exitCode = failed ? 1 : 0
}
