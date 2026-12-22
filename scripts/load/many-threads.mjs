#!/usr/bin/env node
// Measures what many open threads, and threads waiting for pull request checks, cost a Ramu service.
//
//   pnpm --filter @ramu/server build
//   node scripts/load/many-threads.mjs --threads 150 --waiting 50 --label before
//
// It starts its own service on a profile it creates and removes (never the installed one), with the test agent and a
// GitHub answered inside the process, so it uses no model, account or network. One thread made through the service is
// copied `--threads` times with a long history; `--waiting` of them follow a pull request whose checks never finish.
// One window and one phone are connected and read again on each event as the real ones do. It reads:
//   idle     nobody works for `--idle` seconds; 60 always holds exactly one look at the waiting pull requests
//   working  `--working` threads run short turns one after another for `--work` seconds
//   calls    each list asked `--asks` times on its own
// `--profile <folder>` keeps a CPU profile of each phase. Run one at a time; other work on the machine skews pauses.
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  copyFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { connect, percentile, round } from '../perf/lib.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const { values: args } = parseArgs({
  options: {
    threads: { type: 'string', default: '50' },
    waiting: { type: 'string', default: '10' },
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
    out: { type: 'string' },
    profile: { type: 'string' },
    // Another checkout's built service, to compare two versions with the same test.
    server: { type: 'string', default: join(here, '../../apps/server/dist/cli.js') },
  },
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
const entry = resolve(args.server)
if (!existsSync(entry)) {
  console.error('Build the service first: pnpm --filter @ramu/server build')
  process.exit(2)
}

// A socket path has a short limit, which macOS's own temporary folder nearly uses up.
const base = mkdtempSync(join(process.platform === 'win32' ? tmpdir() : '/tmp', 'ramu-many-'))
const at = (...parts) => join(base, ...parts)
const REPOS = 3
const slug = (repo) => `load/repo-${repo}`
const branch = (n) => `load/thread-${n}`
const git = (cwd, ...params) =>
  execFileSync('git', ['-c', 'user.name=load', '-c', 'user.email=load@example.com', ...params], { cwd, stdio: 'pipe' })

const pulls = Array.from({ length: Math.min(waiting, threads) }, (_, n) => ({
  number: n + 1,
  slug: slug(n % REPOS),
  branch: branch(n),
}))
mkdirSync(at('bin'))
mkdirSync(at('home'))
writeFileSync(at('bin/gh'), '#!/bin/sh\nif [ "$1" = auth ]; then echo load-token; exit 0; fi\nexit 1\n')
// The service puts the login shell's folders first on its PATH; this shell keeps the test's own there.
writeFileSync(at('bin/shell'), '#!/bin/sh\nfor last; do :; done\nexec /bin/sh -c "$last"\n')
for (const name of ['gh', 'shell']) chmodSync(at('bin', name), 0o755)
const env = {
  PATH: [at('bin'), '/usr/bin', '/bin', '/usr/sbin', '/sbin', dirname(process.execPath)].join(':'),
  SHELL: at('bin/shell'),
  HOME: at('home'),
  USER: process.env.USER,
  LANG: 'en_US.UTF-8',
  TMPDIR: base,
  RAMU_USER_DATA: at('profile'),
  RAMU_WORKTREES: at('worktrees'),
  RAMU_SOCKET: at('s.sock'),
  RAMU_FAKE_AGENT: '1',
  RAMU_FAKE_AGENT_DELAY: '1000',
  RAMU_E2E_HEADLESS: '1',
  LOAD_GITHUB: JSON.stringify({ open: pulls }),
  LOAD_READING: at('reading.json'),
  ...(args.profile ? { LOAD_PROFILE: '1' } : {}),
}
mkdirSync(at('profile'))
mkdirSync(at('worktrees'))

let service
let log = ''
async function start() {
  service = spawn(process.execPath, ['--import', join(here, 'fakeGithub.mjs'), entry, 'serve'], {
    cwd: base,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  for (const stream of [service.stdout, service.stderr])
    stream.on('data', (chunk) => (log = (log + chunk).slice(-20_000)))
  for (let attempt = 0; attempt < 240; attempt += 1) {
    if (service.exitCode !== null) break
    const host = existsSync(env.RAMU_SOCKET) && (await connect(env.RAMU_SOCKET).catch(() => null))
    if (host) return host
    await delay(250)
  }
  throw new Error(`The service did not start:\n${log.slice(-3000)}`)
}
async function stop(host) {
  await host?.invoke('background.stop').catch(() => {})
  host?.close()
  for (let attempt = 0; attempt < 60 && service && service.exitCode === null; attempt += 1) await delay(100)
  if (service?.exitCode === null) service.kill('SIGKILL')
}

/** One real thread, made and run through the service, so every row copied from it is one the service wrote. */
async function template(host) {
  const projects = []
  for (let n = 0; n < REPOS; n += 1) {
    const repo = at(`repo-${n}`)
    mkdirSync(repo)
    writeFileSync(join(repo, 'README.md'), '# Load\n')
    git(repo, 'init', '-q', '-b', 'main')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'init')
    git(repo, 'remote', 'add', 'origin', `https://github.com/${slug(n)}.git`)
    const { project } = await host.invoke('projects.addFolder', repo)
    const [added] = await host.invoke('repos.list', project.id)
    projects.push({ id: project.id, repoId: added.id, root: added.root })
  }
  const task = await host.invoke('tasks.create', { projectId: projects[0].id, title: 'Template', mode: 'current' })
  const session = await host.invoke('agent.start', task.id, '[demo] Template')
  for (let attempt = 0; attempt < 80; attempt += 1) {
    await delay(250)
    if ((await host.invoke('agent.get', session.id ?? session)).state === 'idle') break
  }
  return { projects, taskId: task.id, sessionId: session.id ?? session }
}

/** Copies the template into `threads` worktree threads with a long history, straight into the stopped service's database. */
function seed({ projects, taskId, sessionId }) {
  const db = new DatabaseSync(at('profile/ramu.db'))
  const row = (table, where, value) => ({ ...db.prepare(`SELECT * FROM ${table} WHERE ${where} = ?`).get(value) })
  const insert = (table, value) => {
    const names = Object.keys(value)
    db.prepare(`INSERT INTO ${table} (${names.join(',')}) VALUES (${names.map(() => '?').join(',')})`).run(
      ...Object.values(value),
    )
  }
  const task = row('tasks', 'id', taskId)
  const session = row('agent_sessions', 'id', sessionId)
  const turn = db
    .prepare('SELECT event FROM agent_events WHERE session_id = ? ORDER BY seq')
    .all(sessionId)
    .map((entry) => entry.event)
    // Requests still open would leave every copy asking the person.
    .filter((event) => !/"kind":"(question|permission-request|elicitation)"/.test(event))
  const now = Date.now()
  const event = (value) => JSON.stringify({ at: now, ...value })
  const text = 'A line of work that a long thread keeps in its history. '
  const addEvent = db.prepare('INSERT INTO agent_events (session_id, seq, event, rev) VALUES (?, ?, ?, ?)')
  const addReview = db.prepare(
    'INSERT INTO change_reviews (id, task_id, session_id, state, data, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
  const addSummary = db.prepare('INSERT OR REPLACE INTO change_review_summaries (id, summary) VALUES (?, ?)')
  const watches = []
  const links = {}
  const copies = []
  db.exec('BEGIN')
  for (let n = 0; n < threads; n += 1) {
    const project = projects[n % REPOS]
    const cwd = at('worktrees', `repo-${n % REPOS}`, `thread-${n}`)
    git(project.root, 'worktree', 'add', '-q', '-b', branch(n), cwd)
    const ids = { task: randomUUID(), session: randomUUID(), workspace: randomUUID() }
    copies.push({ ...ids, cwd })
    insert('workspaces', { id: ids.workspace, project_id: project.id, name: `thread-${n}`, created_at: now - n })
    insert('tasks', {
      ...task,
      id: ids.task,
      project_id: project.id,
      title: `Thread ${n}`,
      mode: 'worktree',
      workspace_id: ids.workspace,
      created_at: now - n * 60_000,
    })
    insert('bindings', {
      task_id: ids.workspace,
      repo_id: project.repoId,
      mode: 'worktree',
      cwd,
      task_branch: branch(n),
      base_ref: 'main',
      setup_state: 'ready',
      setup_error: null,
    })
    insert('agent_sessions', {
      ...session,
      id: ids.session,
      task_id: ids.task,
      repo_id: project.repoId,
      cwd,
      covers: JSON.stringify([cwd]),
      state: 'idle',
      created_at: now - n * 60_000,
    })
    let seq = 0
    const add = (value) => addEvent.run(ids.session, ++seq, value, seq)
    for (const value of turn) add(value)
    // The mix one busy host had: mostly tools and their output, some large queue rows, a few helper cards.
    const length = n >= threads - working ? longEvents : eventsEach
    while (seq < length) {
      const at = seq
      const toolUseId = `${n}-${at}`
      if (at % 25 === 0)
        add(
          event({
            kind: 'agent',
            agentId: `helper-${at}`,
            name: 'Helper',
            taskType: at % 50 ? 'local_bash' : 'local_agent',
            status: 'completed',
            prompt: text.repeat(8),
          }),
        )
      else if (at % 11 === 0) add(event({ kind: 'queue', messages: [] }))
      else if (at % 3 === 0) add(event({ kind: 'text', text: text.repeat(6) }))
      else if (at % 3 === 1)
        add(
          event({
            kind: 'tool-use',
            toolUseId,
            name: 'Bash',
            summary: 'pnpm test',
            input: JSON.stringify({ command: 'pnpm test', description: text.repeat(20) }),
          }),
        )
      else
        add(
          event({
            kind: 'tool-result',
            toolUseId: `${n}-${at - 1}`,
            isError: false,
            summary: 'done',
            output: text.repeat(70),
          }),
        )
    }
    for (let r = 0; r < reviewsEach; r += 1) {
      const id = randomUUID()
      const review = JSON.stringify({
        id,
        taskId: ids.task,
        sessionId: ids.session,
        createdAt: now - r * 1000,
        state: 'ready',
        files: Array.from({ length: 9 }, (_, file) => ({
          id: `${id}-${file}`,
          repoId: project.repoId,
          repoName: `repo-${n % REPOS}`,
          path: `packages/area-${file}/src/feature-${r}.ts`,
          status: 'modified',
          binary: false,
          oldContent: '',
          newContent: '',
          addedLines: 4,
          removedLines: 2,
        })),
        comments: [],
        error: null,
        aiState: 'idle',
        aiSummary: null,
      })
      addReview.run(id, ids.task, ids.session, 'ready', review, now - r * 1000)
      addSummary.run(id, review)
    }
    const waits = !!pulls[n]
    const pull = pulls[n] ?? { number: 1000 + n, slug: slug(n % REPOS), branch: branch(n) }
    const url = `https://github.com/${pull.slug}/pull/${pull.number}`
    links[ids.task] = [
      {
        repoId: project.repoId,
        url,
        number: pull.number,
        snapshot: {
          title: `Change ${pull.number}`,
          state: waits ? 'open' : 'merged',
          draft: false,
          checks: waits ? 'pending' : 'success',
          role: 'author',
        },
      },
    ]
    if (!waits) continue
    watches.push({
      id: randomUUID(),
      cwd,
      repoId: project.repoId,
      branch: pull.branch,
      url,
      sessionId: ids.session,
      delivered: {},
      since: now,
      seen: [],
      unfinished: true,
      role: 'author',
    })
  }
  const state = db.prepare('INSERT OR REPLACE INTO app_state (key, value) VALUES (?, ?)')
  state.run('pull-request-watches', JSON.stringify(watches))
  state.run('pull-request-links', JSON.stringify(links))
  db.exec('COMMIT')
  db.close()
  return copies
}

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
async function client(subscription, onEvent) {
  const reads = {}
  const timers = new Map()
  const connection = await connect(env.RAMU_SOCKET, subscription, (channel, payload) => onEvent(self, channel, payload))
  const self = {
    reads,
    read: (method, ...params) => {
      reads[method] = (reads[method] ?? 0) + 1
      return connection.invoke(method, ...params).catch(() => null)
    },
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
  return self
}

/** The desktop window: `workspace.tsx`, `git/reviews.ts` and the Pull requests page's timer. */
function openWindow(open) {
  let threadsOnly = true
  let revision
  let whole = false
  // A service from before `reviews.changes` is read the way the window of its time did, so both can be compared.
  const readReviews = async (self) => {
    if (whole) return self.read('reviews.list')
    try {
      revision = (await self.read('reviews.changes', ...(revision ? [revision] : []))).revision
    } catch {
      whole = true
      await self.read('reviews.list')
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

async function measured(run) {
  rmSync(env.LOAD_READING, { force: true })
  process.kill(service.pid, 'SIGUSR2')
  await delay(200)
  await run()
  process.kill(service.pid, 'SIGUSR2')
  for (let attempt = 0; attempt < 100 && !existsSync(env.LOAD_READING); attempt += 1) await delay(100)
  await delay(50)
  const reading = JSON.parse(readFileSync(env.LOAD_READING, 'utf8'))
  const { pauses } = reading
  return {
    cpuPercent: round((reading.cpuSeconds / reading.seconds) * 100),
    pauses: {
      over50Ms: pauses.length,
      over200Ms: pauses.filter((ms) => ms > 200).length,
      p50Ms: percentile(pauses, 0.5),
      p95Ms: percentile(pauses, 0.95),
      maxMs: pauses.length ? Math.max(...pauses) : 0,
      totalMs: pauses.reduce((sum, ms) => sum + ms, 0),
    },
    github: reading.github,
  }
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
try {
  host = await start()
  const made = await template(host)
  await stop(host)
  const copies = seed(made)
  host = await start()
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
  let turns = 0
  const work = await measured(async () => {
    const until = Date.now() + workSeconds * 1000
    await Promise.all(
      copies.slice(-working).map(async (copy) => {
        while (Date.now() < until) {
          await host.invoke('agent.send', copy.session, '[slow] go on')
          turns += 1
          for (let attempt = 0; attempt < 100; attempt += 1) {
            await delay(100)
            if ((await host.invoke('agent.get', copy.session)).state === 'idle') break
          }
        }
      }),
    )
  })
  const workResult = { turns, ...work, clients: since(before, clients) }
  const calls = {}
  for (const [method, ...params] of [
    ['tasks.list', LIST],
    ['agent.all'],
    ['reviews.list'],
    ['agent.nextRoute', copies[0].session],
    ['tasks.bindings', copies[0].task],
    ['tasks.workspaceOptions', made.projects[0].id],
    ['forge.allPullRequests', false, false],
  ]) {
    const times = []
    for (let ask = 0; ask < asks; ask += 1) {
      const started = performance.now()
      await host.invoke(method, ...params)
      times.push(performance.now() - started)
    }
    calls[method] = { p50Ms: round(percentile(times, 0.5)), maxMs: round(Math.max(...times)) }
  }
  summary = { label: args.label, threads, waiting, load1: round(loadavg()[0]), idle, working: workResult, calls }
} catch (error) {
  console.error(log.slice(-3000))
  throw error
} finally {
  for (const [, self] of clients) self.close()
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
console.log(JSON.stringify(summary, null, 2))
