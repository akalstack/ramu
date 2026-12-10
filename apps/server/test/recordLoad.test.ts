import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { it } from 'vitest'
import { AgentService } from '../src/agent'
import { openDb } from '../src/db'
import { fakeQuery } from '../src/providers/fakeAgent'
import { DEFAULT_AGENT_SETTINGS, type AgentEvent } from '@ramu/shared/types'

// Ten threads streaming at once into a database on disk, as the host sees them: replies growing a paragraph at a
// time, tools starting, reporting progress and ending. Reports events saved per second, the whole run's time and how
// long the main loop was held. Opt in with `RAMU_RECORD_LOAD=1 pnpm --filter @ramu/server exec vitest run test/recordLoad.test.ts`.
const SESSIONS = 10
const TURNS = 40
const PROGRESS = 6

const tick = () => new Promise<void>((resolve) => setImmediate(resolve))

async function load(): Promise<void> {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-record-load-')))
  const db = openDb(join(tmp, 'ramu.db'))
  // Every page written stays in the log, so its length is what reached the disk.
  db.exec('PRAGMA wal_autocheckpoint = 0')
  db.exec(
    `INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0); INSERT INTO repositories VALUES ('r', 'p', 'repo', '${tmp}');`,
  )
  for (let i = 0; i < SESSIONS; i++)
    db.prepare(
      "INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES (?, 'p', 'T', 'current', 'idle', 0)",
    ).run(`t${i}`)
  const svc = new AgentService(db, () => {}, fakeQuery)
  const record = (id: string, event: AgentEvent) =>
    (svc as unknown as { record(id: string, event: AgentEvent): void }).record(id, event)
  const ids: string[] = []
  for (let i = 0; i < SESSIONS; i++)
    ids.push(svc.start(`t${i}`, { cwd: tmp, additionalDirs: [], covers: [tmp] }, 'hello', DEFAULT_AGENT_SETTINGS).id)
  while (ids.some((id) => svc.get(id).state !== 'idle')) await new Promise((resolve) => setTimeout(resolve, 20))

  const delay = monitorEventLoopDelay({ resolution: 10 })
  delay.enable()
  const started = performance.now()
  let events = 0
  const paragraph = 'The agent explains what it is about to change and why, in a few complete sentences.\n\n'
  for (let turn = 0; turn < TURNS; turn++) {
    for (let step = 0; step < 4; step++) {
      for (const id of ids) {
        record(id, { kind: 'text', messageId: `m${turn}`, text: paragraph.repeat(step + 1) })
        events++
      }
      await tick()
    }
    for (const id of ids) {
      record(id, { kind: 'tool-use', toolUseId: `c${turn}`, name: 'Bash', summary: 'pnpm test', input: 'pnpm test' })
      events++
    }
    for (let step = 0; step < PROGRESS; step++) {
      for (const id of ids) {
        record(id, {
          kind: 'tool-result',
          toolUseId: `c${turn}`,
          isError: false,
          summary: `Running ${step}`,
          running: true,
          content: [{ type: 'text', text: 'output line\n'.repeat(20 * (step + 1)) }],
        })
        events++
      }
      await tick()
    }
    for (const id of ids) {
      record(id, {
        kind: 'tool-result',
        toolUseId: `c${turn}`,
        isError: false,
        summary: 'Done',
        content: [{ type: 'text', text: 'ok' }],
      })
      events++
    }
    await tick()
  }
  const elapsed = performance.now() - started
  delay.disable()
  db.exec('SELECT 1')
  const { log } = db.prepare('PRAGMA wal_checkpoint(PASSIVE)').get() as { log: number }
  svc.stopAll()
  db.close()
  rmSync(tmp, { recursive: true, force: true })
  const ms = (ns: number) => (ns / 1e6).toFixed(1)
  console.log(
    `${SESSIONS} sessions, ${events} events in ${elapsed.toFixed(0)} ms: ${Math.round((events / elapsed) * 1000)} events/s, ` +
      `loop delay p99 ${ms(delay.percentile(99))} ms, max ${ms(delay.max)} ms, ${log} pages written`,
  )
}

it.skipIf(!process.env.RAMU_RECORD_LOAD)('ten sessions recording at once', load, 120_000)
