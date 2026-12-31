// One made-up host: a Ramu service on a profile of its own, with the test agent and a GitHub answered inside the process.
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { connect, percentile, round } from '../perf/lib.mjs'

const here = dirname(fileURLToPath(import.meta.url))

/** `isolated` threads, the first ones, have a worktree of their own; the last `working` ones have the long history. */
export function loadHost({
  entry,
  threads,
  waiting,
  isolated,
  projects: REPOS,
  eventsEach,
  longEvents,
  reviewsEach,
  working,
  profile = false,
  // Projects, as the sidebar calls them, each with a long conversation and its share of the threads.
  chats = 0,
  chatName = 'Project',
  // The first project started half of the threads the others did not, and its conversation is the longest of all.
  longChat = false,
  // Where other computers reach it, for a second host.
  listen,
  // Writes down every call the service is asked, at `calls.jsonl`.
  calls = false,
  // Words that differ from row to row, so a link's compression gains what it does on real threads.
  varied = false,
}) {
  // A socket path has a short limit, which macOS's own temporary folder nearly uses up.
  const base = mkdtempSync(join(process.platform === 'win32' ? tmpdir() : '/tmp', 'ramu-many-'))
  const at = (...parts) => join(base, ...parts)
  const slug = (repo) => `load/repo-${repo}`
  const branch = (n) => `load/thread-${n}`
  const git = (cwd, ...params) =>
    execFileSync('git', ['-c', 'user.name=load', '-c', 'user.email=load@example.com', ...params], {
      cwd,
      stdio: 'pipe',
    })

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
    // Where the app looks for the service of this profile.
    RAMU_SOCKET: at(
      `ramu-${process.getuid?.()}-${createHash('sha256').update(at('profile')).digest('hex').slice(0, 20)}.sock`,
    ),
    RAMU_FAKE_AGENT: '1',
    RAMU_FAKE_AGENT_DELAY: '1000',
    RAMU_E2E_HEADLESS: '1',
    ...(listen ? { RAMU_LISTEN: listen } : {}),
    LOAD_GITHUB: JSON.stringify({ open: pulls }),
    LOAD_READING: at('reading.json'),
    ...(profile ? { LOAD_PROFILE: '1' } : {}),
    ...(calls ? { LOAD_CALLS: at('calls.jsonl') } : {}),
  }
  mkdirSync(at('profile'))
  mkdirSync(at('worktrees'))

  let service
  let log = ''
  async function start() {
    service = spawn(
      process.execPath,
      [
        '--import',
        join(here, 'fakeGithub.mjs'),
        ...(calls ? ['--import', join(here, 'countCalls.mjs')] : []),
        entry,
        'serve',
      ],
      {
        cwd: base,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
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
      if (chats)
        for (let area = 0; area < 12; area += 1) {
          mkdirSync(join(repo, `area-${area}`))
          for (let file = 0; file < 12; file += 1)
            writeFileSync(join(repo, `area-${area}/file-${file}.ts`), `export const value = ${file}\n`.repeat(60))
        }
      git(repo, 'init', '-q', '-b', 'main')
      git(repo, 'add', '.')
      git(repo, 'commit', '-q', '-m', 'init')
      git(repo, 'remote', 'add', 'origin', `https://github.com/${slug(n)}.git`)
      const { project } = await host.invoke('projects.addFolder', repo)
      const [added] = await host.invoke('repos.list', project.id)
      projects.push({ id: project.id, repoId: added.id, root: added.root })
    }
    const task = await host.invoke('tasks.create', { projectId: projects[0].id, title: 'Template', mode: 'current' })
    const places = [task.id]
    const sessions = []
    // A new project is offered again until something is said in it, so each is talked to before the next is made.
    for (let n = 0; n <= chats; n += 1) {
      if (n) places.push((await host.invoke('chats.start')).taskId)
      const session = await host.invoke('agent.start', places[n], '[demo] Template')
      sessions.push(session.id ?? session)
    }
    for (const id of sessions)
      for (let attempt = 0; attempt < 80; attempt += 1) {
        if ((await host.invoke('agent.get', id)).state === 'idle') break
        await delay(250)
      }
    return {
      projects,
      taskId: task.id,
      sessionId: sessions[0],
      chats: places.slice(1).map((id, n) => ({ id, sessionId: sessions[n + 1] })),
    }
  }

  /** Work not committed yet, for the Changes tab. */
  const change = (cwd) => {
    for (let area = 0; area < 12; area += 1)
      writeFileSync(join(cwd, `area-${area}/file-0.ts`), `export const value = ${area}\n`.repeat(70))
  }

  /** Copies the template into `threads` worktree threads with a long history, straight into the stopped service's database. */
  function seed({ projects, taskId, sessionId, chats: made }) {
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
    const line = 'A line of work that a long thread keeps in its history. '
    // The same numbers each run.
    let last = 7
    const random = () => (last = (last * 48_271) % 2_147_483_647) / 2_147_483_647
    const letters = 'etaoinshrdlucmfwypvbgkjqxz'
    const words = Array.from({ length: 4000 }, () =>
      Array.from({ length: 2 + Math.floor(random() * 9) }, () => letters[Math.floor(random() ** 1.6 * 26)]).join(''),
    )
    const text = varied
      ? {
          repeat: (times) =>
            Array.from({ length: times * 10 }, () => words[Math.floor(random() ** 2 * 4000)]).join(' '),
        }
      : line
    const addEvent = db.prepare('INSERT INTO agent_events (session_id, seq, event, rev) VALUES (?, ?, ?, ?)')
    const addReview = db.prepare(
      'INSERT INTO change_reviews (id, task_id, session_id, state, data, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    const addSummary = db.prepare('INSERT OR REPLACE INTO change_review_summaries (id, summary) VALUES (?, ?)')
    // With projects, a conversation goes back and forth as a person's does, and says whose it is at its end.
    const asked = turn.find((entry) => JSON.parse(entry).kind === 'user')
    const ended = turn.findLast((entry) => JSON.parse(entry).kind === 'result')
    /** Fills a conversation up to `length` rows. */
    const write = (sessionId, name, length, n, from = 0) => {
      let seq = from
      const add = (value) => addEvent.run(sessionId, ++seq, value, seq)
      if (!from) for (const value of turn) add(value)
      // The mix one busy host had: mostly tools and their output, some large queue rows, a few helper cards.
      while (seq < length) {
        const at = seq
        const toolUseId = `${n}-${at}`
        if (made.length && at % 40 === 0) {
          add(ended)
          add(JSON.stringify({ ...JSON.parse(asked), at: now, text: `Go on with part ${at} of ${name}` }))
        } else if (at % 25 === 0)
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
      if (!made.length) return
      add(event({ kind: 'text', text: `This is the end of ${name}.` }))
      add(ended)
    }
    const watches = []
    const links = {}
    const copies = []
    db.exec('BEGIN')
    for (let n = 0; n < threads; n += 1) {
      const project = projects[n % REPOS]
      const own = n < isolated
      const cwd = own ? at('worktrees', `repo-${n % REPOS}`, `thread-${n}`) : project.root
      if (own) git(project.root, 'worktree', 'add', '-q', '-b', branch(n), cwd)
      const ids = { task: randomUUID(), session: randomUUID(), workspace: randomUUID() }
      copies.push({ ...ids, cwd, title: `Thread ${n}` })
      if (made.length && (own || n < isolated + REPOS)) change(cwd)
      if (own)
        insert('workspaces', { id: ids.workspace, project_id: project.id, name: `thread-${n}`, created_at: now - n })
      insert('tasks', {
        ...task,
        id: ids.task,
        project_id: project.id,
        title: `Thread ${n}`,
        mode: own ? 'worktree' : 'current',
        workspace_id: own ? ids.workspace : null,
        created_at: now - n * 60_000,
      })
      if (own)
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
      // The last ones work, and have the long history.
      write(ids.session, `Thread ${n}`, n >= threads - working ? longEvents : eventsEach, n)
      const share = n < threads - working ? n % (made.length * 2) : Infinity
      const chat = made[share] ?? (longChat && share < made.length * 1.5 ? made[0] : undefined)
      if (chat)
        insert('thread_links', {
          id: randomUUID(),
          group_id: chat.id,
          source_task_id: chat.id,
          source_session_id: chat.sessionId,
          target_task_id: ids.task,
          // Without its conversation the service has nothing to report, or every project would be sent reports at once.
          target_session_id: null,
          depth: 1,
          created_at: now - n * 60_000,
        })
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
      // A thread whose pull request is merged is done, and done threads leave a project's lists.
      if (made.length && !waits) continue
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
    const rename = db.prepare('UPDATE tasks SET title = ? WHERE id = ?')
    const lastRow = db.prepare('SELECT MAX(seq) AS seq FROM agent_events WHERE session_id = ?')
    for (const [n, chat] of made.entries()) {
      rename.run(`${chatName} ${n}`, chat.id)
      // Every third one is as long as the conversation a person comes back to for weeks.
      const length = n % 3 ? eventsEach * 3 : longChat && !n ? longEvents : longEvents / 4
      write(chat.sessionId, `${chatName} ${n}`, length, `chat-${n}`, lastRow.get(chat.sessionId).seq)
    }
    const state = db.prepare('INSERT OR REPLACE INTO app_state (key, value) VALUES (?, ?)')
    state.run('pull-request-watches', JSON.stringify(watches))
    state.run('pull-request-links', JSON.stringify(links))
    db.exec('COMMIT')
    db.close()
    return copies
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

  return {
    base,
    env,
    start,
    stop,
    template,
    seed,
    measured,
    log: () => log,
    pid: () => service.pid,
    remove: () => rmSync(base, { recursive: true, force: true }),
  }
}
