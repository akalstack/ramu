import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { build } from 'vite'
import { DEFAULT_AGENT_SETTINGS, type AgentEvent } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { SessionStore } from '../src/agent/sessionStore'
import { INSERT_EVENT_SQL, UPDATE_EVENT_SQL } from '../src/agent/eventRevision'
import { readTranscript, withNewer, type TranscriptJob, type TranscriptRead } from '../src/agent/transcriptQueries'
import { ReadPool } from '../src/agent/readPool'
import { runRead, type ReadJob } from '../src/agent/readQueries'
import { openWork, WHOLE_ROWS, workSpans } from '@ramu/shared/chat/earlierWork'

let built: string
let script: string
let dir: string
let path: string
let db: Db
const pools: ReadPool[] = []

beforeAll(async () => {
  // The worker as it ships: bundled by the same build, loaded by path.
  built = mkdtempSync(join(tmpdir(), 'ramu-worker-'))
  await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      ssr: resolve(__dirname, '../src/agent/readWorker.ts'),
      target: 'node24',
      outDir: built,
      rollupOptions: { output: { format: 'es', entryFileNames: 'worker.mjs' } },
    },
    ssr: { noExternal: [/^@ramu\//] },
  })
  script = join(built, 'worker.mjs')
}, 60_000)
afterAll(() => rmSync(built, { recursive: true, force: true }))

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-reader-'))
  path = join(dir, 'ramu.db')
  db = openDb(path)
  db.exec(`INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0);
           INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'p', 'T', 'current', 'idle', 0);`)
  db.prepare(
    'INSERT INTO agent_sessions (id,task_id,provider,cwd,covers,state,created_at,settings) VALUES (?,?,?,?,?,?,?,?)',
  ).run('s', 't', 'claude-code', dir, '[]', 'idle', 0, JSON.stringify(DEFAULT_AGENT_SETTINGS))
})
afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.close()))
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const pool = (options: ConstructorParameters<typeof ReadPool>[1] = { script }) => {
  const made = new ReadPool(path, options)
  pools.push(made)
  return made
}
/** A transcript read on the pool. */
const readOn = (made: ReadPool, job: TranscriptJob) => made.run({ kind: 'transcript', job })
const text = (value: string) => ({ kind: 'text', text: value }) as AgentEvent
const add = (event: AgentEvent) => db.prepare(INSERT_EVENT_SQL).run('s', 's', 's', JSON.stringify(event))
const edit = (seq: number, event: AgentEvent) => db.prepare(UPDATE_EVENT_SQL).run(JSON.stringify(event), 's', 's', seq)
const texts = ({ events }: { events: { seq: number; event: AgentEvent }[] }) =>
  events.map(({ seq, event }) => `${seq}:${event.kind === 'text' ? event.text : event.kind}`)

describe('the worker itself', () => {
  it('answers every read exactly as the host does, and sees each write once it is saved', async () => {
    for (let index = 0; index < 40; index++)
      add(
        index % 9 === 0
          ? ({ kind: 'user', text: `Ask ${index}` } as AgentEvent)
          : index % 5 === 0
            ? ({
                kind: 'tool-result',
                toolUseId: `call-${index}`,
                summary: 'Done',
                isError: false,
                content: [
                  { type: 'image', mimeType: 'image/png', data: 'A'.repeat(20_000) },
                  { type: 'text', text: 'output '.repeat(600) },
                ],
              } as AgentEvent)
            : text(`Line ${index} — “quoted” 🦊`),
      )
    edit(3, text('Edited'))
    const base = { sessionId: 's' } as const
    const changes = { ...base, kind: 'changes', cursor: 0, knownLastSeq: 0 } as const
    const jobs: TranscriptJob[] = [
      { ...base, kind: 'events' },
      { ...base, kind: 'events', later: true },
      { ...base, kind: 'tail', maxRows: 12 },
      { ...base, kind: 'tail', maxBytes: 30_000, later: true },
      changes,
      { ...changes, paged: true, snapshotAfter: 0, limit: 7 },
      { ...changes, paged: true, snapshotAfter: 14, maxBytes: 25_000, later: true },
      { ...changes, cursor: 10, knownLastSeq: 10, paged: true, limit: 5 },
      { ...changes, cursor: 30, knownLastSeq: 30 },
      { ...changes, cursor: 9_999, knownLastSeq: 1 },
      { ...changes, sessionId: 'nothing' },
    ]
    const aside = pool()
    const answers = await Promise.all(jobs.map((job) => readOn(aside, job)))
    jobs.forEach((job, index) => expect(answers[index], JSON.stringify(job)).toEqual(readTranscript(db, job)))
    add(text('Newest'))
    expect(texts(await readOn(aside, { ...base, kind: 'events' })).at(-1)).toBe('41:Newest')
  })

  it('leaves out what an unfinished write has not saved', async () => {
    add(text('Saved'))
    const aside = pool()
    db.exec('BEGIN IMMEDIATE')
    add(text('Not yet'))
    expect(texts(await readOn(aside, { kind: 'events', sessionId: 's' }))).toEqual(['1:Saved'])
    db.exec('ROLLBACK')
  })

  it('counts a part by what it sends, so pictures left out do not split it', () => {
    for (let index = 0; index < 6; index++)
      add({
        kind: 'tool-result',
        toolUseId: `c${index}`,
        summary: '',
        isError: false,
        content: [{ type: 'image', mimeType: 'image/png', data: 'A'.repeat(50_000) }],
      } as AgentEvent)
    const job = {
      kind: 'changes',
      sessionId: 's',
      cursor: 0,
      knownLastSeq: 0,
      paged: true,
      snapshotAfter: 0,
      maxBytes: 100_000,
    } as const
    expect(readTranscript(db, job)).toMatchObject({ changes: { more: true, after: 1 } })
    expect(readTranscript(db, { ...job, later: true }).events).toHaveLength(6)
  })
})

describe('when the worker cannot answer', () => {
  it('fails the read, and stops being started after it has failed three times', async () => {
    const log = vi.fn()
    const broken = pool({ script: join(dir, 'missing.mjs'), log })
    for (let attempt = 0; attempt < 5; attempt++)
      await expect(readOn(broken, { kind: 'events', sessionId: 's' })).rejects.toThrow()
    expect(log).toHaveBeenCalledTimes(3)
    expect(log.mock.lastCall![0]).toContain('The host reads for itself')
  })

  it('gives up on one that hangs, and starts another for the next read', async () => {
    const marker = join(dir, 'once')
    const slow = join(dir, 'slow.mjs')
    writeFileSync(
      slow,
      `import { existsSync, writeFileSync } from 'node:fs'
       import { parentPort } from 'node:worker_threads'
       const first = !existsSync(${JSON.stringify(marker)})
       writeFileSync(${JSON.stringify(marker)}, '')
       parentPort.on('message', (message) => {
         if (!first && message !== 'close') parentPort.postMessage({ id: message.id, answer: { head: { rev: 0, seq: 0 }, events: [] } })
       })`,
    )
    const aside = pool({ script: slow, timeoutMs: 1_500, size: 1 })
    const hung = [1, 2].map(() => readOn(aside, { kind: 'events', sessionId: 's' }))
    for (const read of hung) await expect(read).rejects.toThrow('took too long')
    await expect(readOn(aside, { kind: 'events', sessionId: 's' })).resolves.toMatchObject({ events: [] })
  })

  it('ends its reads when the host stops, and takes no more', async () => {
    const aside = pool()
    const read = readOn(aside, { kind: 'events', sessionId: 's' })
    const failed = expect(read).rejects.toThrow('stopping')
    await aside.close()
    await failed
    await expect(readOn(aside, { kind: 'events', sessionId: 's' })).rejects.toThrow('not available')
  })
})

describe('other reads', () => {
  const result = (costUsd: number | null, at: number) =>
    ({ kind: 'result', isError: false, text: 'done', costUsd, at, tokens: { input: 10, output: 2 } }) as AgentEvent
  beforeEach(() => {
    const now = Date.now()
    add({ kind: 'user', text: 'Fix it' } as AgentEvent)
    add({ kind: 'tool-use', toolUseId: 'a', name: 'Bash', summary: 'npm test' } as AgentEvent)
    add({ kind: 'tool-result', toolUseId: 'a', summary: 'passed', isError: false } as AgentEvent)
    add(text('Fixed.'))
    add(result(0.5, now))
    add(text('Again.'))
    add(result(0.75, now - 86_400_000))
  })
  const jobs: ReadJob[] = [
    { kind: 'costRows', since: 0 },
    { kind: 'costRows', since: 0, sessions: ['s'] },
    { kind: 'activity', since: 0 },
    { kind: 'conversation', sessionId: 's' },
  ]

  it('answers each exactly as the host does', async () => {
    const reads = pool()
    const answers = await Promise.all(jobs.map((job) => reads.run(job)))
    jobs.forEach((job, index) => expect(answers[index], JSON.stringify(job)).toEqual(runRead(db, job)))
  })

  it('answers a short read while another worker is busy with a long one', async () => {
    const slowScript = join(dir, 'slow-first.mjs')
    writeFileSync(
      slowScript,
      `import { parentPort } from 'node:worker_threads'
       parentPort.on('message', (message) => {
         if (message === 'close') return parentPort.close()
         const answer = () => parentPort.postMessage({ id: message.id, answer: message.job.kind })
         if (message.job.kind === 'conversation') setTimeout(answer, 1_500)
         else answer()
       })`,
    )
    const reads = pool({ script: slowScript })
    const order: string[] = []
    const long = reads.run({ kind: 'conversation', sessionId: 's' }).then(() => order.push('long'))
    await reads.run({ kind: 'activity', since: 0 }).then(() => order.push('short'))
    await long
    expect(order).toEqual(['short', 'long'])
  })

  it('lets a worker go that a read left large, once nothing waits for it, and starts another for the next', async () => {
    const large = join(dir, 'large.mjs')
    writeFileSync(
      large,
      `import { parentPort, threadId } from 'node:worker_threads'
       parentPort.on('message', (message) => {
         if (message === 'close') return parentPort.close()
         parentPort.postMessage({ id: message.id, answer: threadId, large: message.job.kind === 'conversation' })
       })`,
    )
    const log = vi.fn()
    const reads = pool({ script: large, size: 1, log })
    const conversation = { kind: 'conversation', sessionId: 's' } as const
    const activity = { kind: 'activity', since: 0 } as const
    const [first, second] = await Promise.all([reads.run(conversation), reads.run(activity)])
    // The one waiting behind it is answered by the same worker, which stays since that read was a small one.
    expect(second).toBe(first)
    expect(await reads.run(conversation)).toBe(first)
    expect(await reads.run(activity)).not.toBe(first)
    expect(log).not.toHaveBeenCalled()
  })

  it('fails only the read that fails, and the worker goes on answering', async () => {
    const log = vi.fn()
    const reads = pool({ script, log })
    db.exec('DROP TABLE turn_costs')
    await expect(reads.run({ kind: 'activity', since: 0 })).rejects.toThrow('turn_costs')
    await expect(reads.run({ kind: 'conversation', sessionId: 's' })).resolves.toContain('Fixed.')
    expect(log).not.toHaveBeenCalled()
  })

  it('reads on the host when the workers cannot', async () => {
    const store = new SessionStore({ onEvent: () => {} }, db)
    store.reads = { run: () => Promise.reject(new Error('crashed')) }
    for (const job of jobs) expect(await store.readPooled(job)).toEqual(runRead(db, job))
    store.reads = null
    expect(await store.readPooled({ kind: 'conversation', sessionId: 's' })).toContain('Fix it')
  })
})

describe('what changes during a read', () => {
  const setup = (during: () => void) => {
    const store = new SessionStore({ onEvent: () => {} }, db)
    const run = vi.fn(async (job: ReadJob) => {
      if (job.kind !== 'transcript') throw new Error('Only transcripts here.')
      const answer = readTranscript(db, job.job)
      await Promise.resolve()
      during()
      return answer
    })
    store.reads = { run: run as ReadPool['run'] }
    return store
  }
  const whole = { kind: 'changes', sessionId: 's', cursor: 0, knownLastSeq: 0, paged: true, snapshotAfter: 0 } as const
  beforeEach(() => {
    for (const value of ['One', 'Two', 'Three']) add(text(value))
  })

  it('is in the answer: a row edited, and one added', async () => {
    const store = setup(() => {
      edit(2, text('Two, edited'))
      add(text('Four'))
    })
    const { read } = await store.readAside(whole)
    expect(texts(read)).toEqual(['1:One', '2:Two, edited', '3:Three', '4:Four'])
    expect(read.head.seq).toBe(4)
    // The cursor stays at what was read, so nothing after it can be missed.
    expect(read.changes!.cursor).toBe(3)
  })

  it('is in a catch-up, also for a row that had not changed before', async () => {
    const cursor = readTranscript(db, whole).head.rev
    add(text('Four'))
    const store = setup(() => edit(1, text('One, edited')))
    const { read } = await store.readAside({ kind: 'changes', sessionId: 's', cursor, knownLastSeq: 3, paged: true })
    expect(texts(read)).toEqual(['4:Four', '1:One, edited'])
  })

  it('leaves what follows a part to the next part', async () => {
    const store = setup(() => {
      edit(1, text('One, edited'))
      add(text('Four'))
    })
    const { read } = await store.readAside({ ...whole, limit: 2 })
    expect(texts(read)).toEqual(['1:One, edited', '2:Two'])
    expect(read.changes).toMatchObject({ more: true, after: 2 })
  })

  it('adds nothing from before the end of a thread to it', async () => {
    const store = setup(() => {
      edit(1, text('One, edited'))
      add(text('Four'))
    })
    const { read } = await store.readAside({ kind: 'tail', sessionId: 's', maxRows: 1 })
    expect(texts(read)).toEqual(['3:Three', '4:Four'])
  })

  it('never brings back messages removed by an edit of an earlier one, though their numbers are used again', async () => {
    const store = setup(() => {
      store.rowsRemoved('s')
      db.prepare('DELETE FROM agent_events WHERE session_id = ? AND seq >= ?').run('s', 2)
      add(text('Instead'))
    })
    const { read } = await store.readAside(whole)
    expect(texts(read)).toEqual(['1:One', '2:Instead'])
  })

  it('leaves long output out of what it adds, as of the rest', async () => {
    const store = setup(() =>
      add({
        kind: 'tool-result',
        toolUseId: 'c',
        summary: '',
        isError: false,
        content: [{ type: 'text', text: 'x '.repeat(5_000) }],
      } as AgentEvent),
    )
    const { read } = await store.readAside({ ...whole, later: true })
    expect(JSON.stringify(read.events.at(-1)).length).toBeLessThan(1_500)
  })

  it('is read again when there is too much of it', async () => {
    const store = setup(() => {
      for (let index = 0; index < 250; index++) add(text(`More ${index}`))
    })
    expect((await store.readAside(whole)).read.events).toHaveLength(253)
  })

  it('fails as any read does when its thread is deleted', async () => {
    const store = setup(() => db.exec("DELETE FROM agent_events; DELETE FROM agent_sessions WHERE id = 's'"))
    await expect(store.readAside(whole)).rejects.toThrow()
  })

  it('reads on the host when the worker fails', async () => {
    const store = new SessionStore({ onEvent: () => {} }, db)
    store.reads = { run: () => Promise.reject(new Error('crashed')) }
    expect(texts((await store.readAside(whole)).read)).toEqual(['1:One', '2:Two', '3:Three'])
  })
})

describe('earlier work', () => {
  /** A small repeatable generator, so a failure names a conversation that fails again. */
  const random = (seed: number) => () => {
    seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296
    return seed / 4_294_967_296
  }
  const write = (seed: number, count: number) => {
    const next = random(seed)
    const open: string[] = []
    db.exec('BEGIN')
    for (let index = 0; index < count; index++) {
      const pick = next()
      const helper = next() < 0.08 ? { agentId: 'helper' } : {}
      if (pick < 0.35) {
        open.push(`call-${index}`)
        add({ kind: 'tool-use', toolUseId: `call-${index}`, name: 'Bash', summary: 'ls', ...helper } as AgentEvent)
      } else if (pick < 0.7 && open.length) {
        const [toolUseId] = open.splice(Math.floor(next() * open.length), 1)
        const failed = next() < 0.1
        add({ kind: 'tool-result', toolUseId, summary: 'x', isError: failed, ...helper } as AgentEvent)
      } else if (pick < 0.8) add({ kind: 'thinking', text: `Thought ${index}`, ...helper } as AgentEvent)
      else if (pick < 0.83) add({ kind: 'context', used: index, max: 9_000 } as AgentEvent)
      else if (pick < 0.86) add({ kind: 'user', text: `Ask ${index}` } as AgentEvent)
      else add(text(`Said ${index}`))
    }
    db.exec('COMMIT')
  }
  /** Reads a thread as a client does, in parts. */
  const snapshot = (limit: number) => {
    const held = new Map<number, AgentEvent>()
    for (let after = 0; ;) {
      const read = readTranscript(db, {
        kind: 'changes',
        sessionId: 's',
        cursor: 0,
        knownLastSeq: 0,
        paged: true,
        snapshotAfter: after,
        later: true,
        limit,
      })
      for (const row of read.events) held.set(row.seq, row.event)
      if (!read.changes!.more) return held
      after = read.changes!.after!
    }
  }
  const inOrder = (held: Map<number, AgentEvent>) => [...held].sort(([a], [b]) => a - b)

  it('never folds part of a turn: the newest rows keep the whole turn they begin in', () => {
    db.exec('BEGIN')
    // Turns of 50 rows: the person's message, then calls and their results.
    for (let seq = 1; seq <= 1_000; seq++)
      if (seq % 50 === 21) add({ kind: 'user', text: `Ask ${seq}` } as AgentEvent)
      else if (seq % 2 === 0) add({ kind: 'tool-use', toolUseId: `c${seq}`, name: 'Bash', summary: 'ls' } as AgentEvent)
      else add({ kind: 'tool-result', toolUseId: `c${seq - 1}`, summary: 'ok', isError: false } as AgentEvent)
    db.exec('COMMIT')
    const events = readTranscript(db, {
      kind: 'changes',
      sessionId: 's',
      cursor: 0,
      knownLastSeq: 0,
      later: true,
    }).events
    // Row 400 is the last the newest 600 leave out, and its turn began at 371: that turn stays whole.
    const folded = events.filter(({ event }) => event.kind === 'earlier-work').map(({ event }) => event)
    expect(Math.max(...folded.map((event) => (event.kind === 'earlier-work' ? event.to : 0)))).toBeLessThanOrEqual(370)
    expect(folded.length).toBeGreaterThan(0)
    expect(events.filter(({ seq }) => seq >= 371).map(({ seq }) => seq)).toEqual(
      Array.from({ length: 630 }, (_, index) => 371 + index),
    )
  })

  it('comes back whole and exactly as it was, whatever the parts it was read in', () => {
    for (const [seed, limit] of [
      [1, 2000],
      [2, 300],
      [3, 97],
      [4, 41],
    ] as const) {
      db.exec('DELETE FROM agent_events')
      write(seed, 1_500)
      const all = readTranscript(db, { kind: 'events', sessionId: 's' }).events
      const held = snapshot(limit)
      expect(held.size, `conversation ${seed}`).toBeLessThan(all.length)
      // Everything said, every failure and everything newest is there without asking.
      for (const { seq, event } of all)
        if (
          seq > all.length - WHOLE_ROWS ||
          event.agentId ||
          ['text', 'user'].includes(event.kind) ||
          (event.kind === 'tool-result' && event.isError)
        )
          expect(held.get(seq), `row ${seq} of conversation ${seed}`).toEqual(event)
      for (const span of workSpans(inOrder(held).map(([, event]) => event)))
        openWork(
          held,
          span,
          readTranscript(db, { kind: 'work', sessionId: 's', ...span, later: true }).events,
          (event) => event,
          (row) => row.event,
        )
      const shown = inOrder(held)
      expect(shown.filter(([, event]) => event.kind === 'earlier-work')).toEqual([])
      // Only output with no call of its own to show may be missing, and no call is.
      const missing = all.filter(({ seq }) => !held.has(seq))
      expect(missing.every(({ event }) => event.kind === 'tool-result')).toBe(true)
      for (const [seq, event] of shown) expect(event).toEqual(all[seq - 1]!.event)
      const answered = new Set(shown.flatMap(([, event]) => (event.kind === 'tool-result' ? [event.toolUseId] : [])))
      for (const { event } of all)
        if (
          event.kind === 'tool-result' &&
          shown.some(([, e]) => e.kind === 'tool-use' && e.toolUseId === event.toolUseId)
        )
          expect(answered.has(event.toolUseId), event.toolUseId).toBe(true)
    }
  })

  it('brings each call its result, though it came after something the agent said', () => {
    add({ kind: 'tool-use', toolUseId: 'a', name: 'Bash', summary: 'ls' } as AgentEvent)
    add(text('Meanwhile'))
    add({ kind: 'tool-result', toolUseId: 'a', summary: 'out', isError: false } as AgentEvent)
    const read = readTranscript(db, { kind: 'work', sessionId: 's', from: 1, to: 1 })
    expect(read.events.map((row) => row.seq)).toEqual([1, 3])
    expect(withNewerIsLeft(read)).toBe(true)
  })

  it('is left out only of a snapshot for a client that asks, never of what changed or of a short thread', () => {
    write(7, 1_200)
    const base = { kind: 'changes', sessionId: 's', cursor: 0, knownLastSeq: 0 } as const
    const markers = (read: TranscriptRead) => read.events.filter((row) => row.event.kind === 'earlier-work').length
    expect(markers(readTranscript(db, { ...base, later: true }))).toBeGreaterThan(0)
    expect(markers(readTranscript(db, base))).toBe(0)
    expect(markers(readTranscript(db, { ...base, cursor: 1, knownLastSeq: 1, later: true }))).toBe(0)
    expect(markers(readTranscript(db, { kind: 'tail', sessionId: 's', later: true }))).toBe(0)
    db.exec('DELETE FROM agent_events')
    write(7, WHOLE_ROWS)
    expect(markers(readTranscript(db, { ...base, later: true }))).toBe(0)
  })

  it('keeps the calls that started helpers', () => {
    add({ kind: 'tool-use', toolUseId: 'start', name: 'Task', summary: 'Map' } as AgentEvent)
    add({ kind: 'tool-result', toolUseId: 'start', summary: 'ok', isError: false } as AgentEvent)
    add({ kind: 'agent', agentId: 'h', name: 'Map', status: 'completed', toolUseId: 'start' } as AgentEvent)
    write(9, WHOLE_ROWS + 50)
    expect(snapshot(2000).get(1)).toMatchObject({ toolUseId: 'start' })
  })
})

/** A run of earlier work takes nothing written since, beyond newer versions of its own rows. */
const withNewerIsLeft = (read: TranscriptRead) =>
  withNewer(read, [{ seq: 99, event: text('Newest') }]).events.length === read.events.length

it('reads whose conversations are whose, and no files, which apps up to 1.1.0 still expect as a list', async () => {
  db.exec(
    `INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('u', 'p', 'U', 'current', 'idle', 0);`,
  )
  db.prepare(
    'INSERT INTO agent_sessions (id,task_id,provider,cwd,covers,state,created_at,settings) VALUES (?,?,?,?,?,?,?,?)',
  ).run('v', 'u', 'claude-code', dir, '[]', 'idle', 0, JSON.stringify(DEFAULT_AGENT_SETTINGS))
  const file = { id: 'one', name: 'one.png', size: 1, mimeType: 'image/png', path: '/a/one' }
  db.prepare(INSERT_EVENT_SQL).run('s', 's', 's', JSON.stringify({ kind: 'user', text: 'x', attachments: [file] }))
  const job: ReadJob = { kind: 'files', taskIds: ['t', 'u', 'gone'] }
  expect(await pool().run(job)).toEqual({ added: [], sessions: { s: 't', v: 'u' } })
  expect(runRead(db, { kind: 'files', taskIds: [] })).toEqual({ added: [], sessions: {} })
})
