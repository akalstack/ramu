import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentProvider } from '@ramu/shared/types'
import { costReport, recordOwnWork, storedActivity, storedCostRows, type StoredCostRow } from '../src/agent/costReport'
import { INSERT_EVENT_SQL, UPDATE_EVENT_SQL } from '../src/agent/eventRevision'
import { openDb } from '../src/db'
import { runRead } from '../src/agent/readQueries'
import { threadCost } from '@ramu/shared/usageCost'

const stored = (patch: Partial<StoredCostRow>): StoredCostRow => ({
  day: '2026-12-01',
  provider: 'claude-code',
  model: 'claude-opus-5-5',
  accountId: 'default',
  turns: 1,
  input: 2e6,
  output: 1e5,
  cacheRead: 1e6,
  cacheWrite: 0,
  untokened: 0,
  reportedUsd: null,
  ...patch,
})

it('values turns at the API price, falls back to the reported cost, and marks API-key and OpenCode work billed', () => {
  const report = costReport({
    rows: [
      stored({}),
      stored({ accountId: 'key', reportedUsd: 3 }),
      stored({ model: 'unknown-model', reportedUsd: 0.25 }),
      stored({ model: '' }),
      stored({ provider: 'opencode', model: 'anthropic/claude-fable', reportedUsd: 0.1 }),
    ],
    since: 0,
    days: 30,
    price: (_provider, model) => (model === 'claude-opus-5-5' ? { input: 5, output: 25, cacheRead: 0.5 } : null),
    login: (_provider, accountId) =>
      accountId === 'key' ? { billed: true, plan: null } : { billed: false, plan: 'max_20x' },
  })
  // 1M fresh input at $5, 1M cache reads at $0.50 and 0.1M output at $25.
  expect(report.rows[0]).toMatchObject({ billed: false, estimatedUsd: 8 })
  expect(report.rows[1]).toMatchObject({ billed: true, estimatedUsd: 8, reportedUsd: 3 })
  expect(report.rows[2]!.estimatedUsd).toBe(0.25)
  expect(report.rows[3]!.estimatedUsd).toBeNull()
  expect(report.rows[4]).toMatchObject({ billed: true, estimatedUsd: 0.1 })
  expect(report.logins.map((login) => [login.provider, login.accountId, login.plan])).toEqual([
    ['claude-code', 'default', 'max_20x'],
    ['claude-code', 'key', null],
    ['opencode', 'default', 'max_20x'],
  ])
})

it('values turns whose cache share was never recorded at their reported cost rather than all input at full price', () => {
  const report = costReport({
    rows: [
      stored({ input: 2e6, cacheRead: 0, unsplit: true, reportedUsd: 1.5 }),
      stored({ input: 2e6, cacheRead: 0, unsplit: true }),
    ],
    since: 0,
    days: 30,
    price: () => ({ input: 5, output: 25, cacheRead: 0.5 }),
    login: () => ({ billed: false, plan: null }),
  })
  expect(report.rows.map((row) => row.estimatedUsd)).toEqual([1.5, 12.5])
})

describe('turns read from their own table', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })
  const DAY = 86_400_000
  const now = Date.UTC(2026, 11, 10, 12)

  /** The cost report's query as it read every transcript, kept to check the table against. */
  const transcriptCostRows = (db: DatabaseSync, since: number, sessions?: readonly string[]) => {
    const only = sessions ? JSON.stringify(sessions) : null
    return db
      .prepare(
        `SELECT day, provider, model, accountId, purpose,
           input IS NOT NULL AND cacheRead IS NULL AND cacheWrite IS NULL AS unsplit, COUNT(*) AS turns,
           COALESCE(SUM(input), 0) AS input, COALESCE(SUM(output), 0) AS output,
           COALESCE(SUM(cacheRead), 0) AS cacheRead, COALESCE(SUM(cacheWrite), 0) AS cacheWrite,
           SUM(input IS NULL OR output IS NULL) AS untokened, SUM(cost) AS reportedUsd
         FROM (
           SELECT date(json_extract(event, '$.at') / 1000, 'unixepoch', 'localtime') AS day, provider,
             COALESCE(json_extract(event, '$.model'), json_extract(settings, '$.model'), '') AS model,
             COALESCE(json_extract(event, '$.accountId'), json_extract(settings, '$.accountId'), 'default') AS accountId,
             CASE WHEN runningTotal AND cost >= previous THEN cost - previous ELSE cost END AS cost,
             json_extract(event, '$.tokens.input') AS input, json_extract(event, '$.tokens.output') AS output,
             json_extract(event, '$.tokens.cacheRead') AS cacheRead,
             json_extract(event, '$.tokens.cacheWrite') AS cacheWrite, NULL AS purpose
           FROM (
             SELECT e.event, s.provider, s.settings, json_extract(e.event, '$.costUsd') AS cost,
               s.provider IN ('claude-code', 'antigravity') AND json_extract(e.event, '$.turnCost') IS NULL AS runningTotal,
               COALESCE(LAG(json_extract(e.event, '$.costUsd')) OVER (PARTITION BY e.session_id ORDER BY e.seq), 0)
                 AS previous
             FROM agent_events e JOIN agent_sessions s ON s.id = e.session_id
             WHERE json_extract(e.event, '$.kind') = 'result'
               AND (? IS NULL OR e.session_id IN (SELECT value FROM json_each(?)))
           )
           WHERE json_extract(event, '$.at') >= ?
           UNION ALL
           SELECT date(at / 1000, 'unixepoch', 'localtime'), provider, model, account_id, cost, input, output, cache_read,
             cache_write, purpose
           FROM own_work_usage WHERE at >= ? AND ? IS NULL
         )
         GROUP BY day, provider, model, accountId, purpose, unsplit ORDER BY day`,
      )
      .all(only, only, since, since, only)
      .map((row) => {
        const { purpose, unsplit, ...rest } = row as Record<string, unknown>
        return { ...rest, ...(purpose === null ? {} : { purpose }), ...(unsplit ? { unsplit: true } : {}) }
      })
  }
  /** Activity's query as it read every transcript. */
  const transcriptActivity = (db: DatabaseSync, since: number) =>
    db
      .prepare(
        `SELECT day, provider, COUNT(*) AS turns, COALESCE(SUM(cost), 0) AS costUsd, SUM(cost IS NULL) AS unpriced,
           COALESCE(SUM(tokens), 0) AS tokens, SUM(tokens IS NULL) AS untokened
         FROM (
           SELECT date(json_extract(e.event, '$.at') / 1000, 'unixepoch', 'localtime') AS day, s.provider AS provider,
             json_extract(e.event, '$.costUsd') AS cost,
             json_extract(e.event, '$.tokens.input') + json_extract(e.event, '$.tokens.output') AS tokens
           FROM agent_events e JOIN agent_sessions s ON s.id = e.session_id
           WHERE json_extract(e.event, '$.kind') = 'result' AND json_extract(e.event, '$.at') >= ?
         )
         GROUP BY day, provider ORDER BY day`,
      )
      .all(since)

  /** A small repeatable generator, so a failure names data that fails again. */
  const random = (seed: number) => () => {
    seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296
    return seed / 4_294_967_296
  }
  const providers: AgentProvider[] = ['claude-code', 'antigravity', 'codex', 'opencode']
  /** Threads on every provider, with running totals that restart, turns without cost, tokens, time or model, and work between turns. */
  const write = (db: DatabaseSync, seed: number) => {
    const next = random(seed)
    db.exec(`INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0);
             INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'p', 'T', 'current', 'idle', 0);`)
    const add = db.prepare(INSERT_EVENT_SQL)
    for (let index = 0; index < 24; index++) {
      const id = `s${index}`
      const provider = providers[index % providers.length]!
      const settings = { ...DEFAULT_AGENT_SETTINGS, provider, model: `thread-${index % 3}` }
      db.prepare(
        'INSERT INTO agent_sessions (id,task_id,provider,cwd,covers,state,created_at,settings) VALUES (?,?,?,?,?,?,?,?)',
      ).run(
        id,
        't',
        provider,
        '/tmp',
        '[]',
        'idle',
        0,
        JSON.stringify(index % 5 ? { ...settings, accountId: 'work' } : settings),
      )
      let total = 0
      for (let turn = 0; turn < 40; turn++) {
        for (let step = Math.floor(next() * 4); step > 0; step--)
          add.run(id, id, id, JSON.stringify({ kind: 'text', text: `Said ${turn}`, at: now }))
        total = next() < 0.08 ? next() : total + next() * 0.3
        const tokens =
          next() < 0.15
            ? undefined
            : {
                input: Math.floor(next() * 5000),
                ...(next() < 0.1 ? {} : { output: Math.floor(next() * 900) }),
                ...(next() < 0.5 ? { cacheRead: Math.floor(next() * 4000) } : {}),
                ...(next() < 0.3 ? { cacheWrite: Math.floor(next() * 300) } : {}),
              }
        add.run(
          id,
          id,
          id,
          JSON.stringify({
            kind: 'result',
            isError: next() < 0.1,
            text: 'done',
            costUsd: next() < 0.1 ? null : total,
            ...(next() < 0.4 ? { turnCost: true } : {}),
            ...(tokens ? { tokens } : {}),
            ...(next() < 0.5 ? { model: `turn-${Math.floor(next() * 2)}` } : {}),
            ...(next() < 0.3 ? { accountId: 'other' } : {}),
            ...(next() < 0.05 ? {} : { at: now - Math.floor(next() * 40) * DAY - Math.floor(next() * DAY) }),
          }),
        )
      }
    }
    for (let index = 0; index < 10; index++)
      recordOwnWork(db, {
        purpose: index % 2 ? 'learning' : 'title',
        provider: 'codex',
        model: 'small',
        accountId: 'default',
        tokens: { input: 10 * index, output: index },
        costUsd: index % 3 ? 0.01 * index : null,
        at: now - index * DAY,
      })
  }
  const periods = [0, now - 30 * DAY, now - 7 * DAY, now - DAY, now + DAY]
  const expectSame = (db: DatabaseSync) => {
    for (const since of periods) {
      expect(storedCostRows(db, since), `since ${since}`).toEqual(transcriptCostRows(db, since))
      expect(storedActivity(db, since), `since ${since}`).toEqual(transcriptActivity(db, since))
      for (const sessions of [['s0', 's1', 's7'], [], ['missing']])
        expect(storedCostRows(db, since, sessions)).toEqual(transcriptCostRows(db, since, sessions))
    }
    expect(storedCostRows(db, 0).length).toBeGreaterThan(20)
  }

  it('reports the same costs and activity as reading every transcript did', () => {
    for (const seed of [1, 2, 3]) {
      const db = openDb(':memory:')
      write(db, seed)
      expectSame(db)
      db.close()
    }
  })

  it('stays in step when results are edited, moved to another thread or removed', () => {
    const db = openDb(':memory:')
    write(db, 4)
    const result = (cost: number) =>
      JSON.stringify({ kind: 'result', isError: false, text: 'done', costUsd: cost, turnCost: true, at: now })
    const firstResult = (id: string) =>
      (
        db
          .prepare(
            "SELECT seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'result' ORDER BY seq LIMIT 1",
          )
          .get(id) as { seq: number }
      ).seq
    db.prepare(UPDATE_EVENT_SQL).run(result(42), 's2', 's2', firstResult('s2'))
    // A streamed reply's row becomes a result, and a result stops being one.
    db.prepare(UPDATE_EVENT_SQL).run(result(1), 's3', 's3', 1)
    db.prepare(UPDATE_EVENT_SQL).run(JSON.stringify({ kind: 'text', text: 'x' }), 's4', 's4', firstResult('s4'))
    db.prepare('DELETE FROM agent_events WHERE session_id = ? AND seq >= ?').run('s5', 30)
    db.exec("DELETE FROM agent_events WHERE session_id = 's6'")
    db.prepare(
      'INSERT INTO agent_sessions (id,task_id,provider,cwd,covers,state,created_at,settings) SELECT ?, task_id, provider, cwd, covers, state, created_at, settings FROM agent_sessions WHERE id = ?',
    ).run('archive', 's7')
    db.prepare('UPDATE agent_events SET session_id = ? WHERE session_id = ?').run('archive', 's7')
    expectSame(db)
    expect(db.prepare("SELECT COUNT(*) AS n FROM turn_costs WHERE session_id IN ('s6', 's7')").get()).toEqual({ n: 0 })
    db.close()
  })

  it('fills the table from the results a profile already has when it upgrades', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ramu-turns-'))
    dirs.push(dir)
    const path = join(dir, 'ramu.db')
    openDb(path).close()
    // The profile as it stood before the table: results only in the transcripts.
    const old = new DatabaseSync(path)
    old.exec(
      'DROP TRIGGER turn_costs_insert; DROP TRIGGER turn_costs_update; DROP TRIGGER turn_costs_delete; DROP TABLE turn_costs; PRAGMA user_version = 2010',
    )
    write(old, 5)
    const before = periods.map((since) => transcriptCostRows(old, since))
    old.close()
    const db = openDb(path)
    expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: 2029 })
    expect(periods.map((since) => storedCostRows(db, since))).toEqual(before)
    expectSame(db)
    // The same rows a new profile's triggers write.
    const fresh = openDb(':memory:')
    write(fresh, 5)
    const rows = (target: DatabaseSync) => target.prepare('SELECT * FROM turn_costs ORDER BY session_id, seq').all()
    expect(rows(db)).toEqual(rows(fresh))
    fresh.close()
    db.close()
  })

  it('keeps turns saved without their cache share apart from those that recorded it', () => {
    const db = openDb(':memory:')
    write(db, 4)
    const rows = storedCostRows(db, 0)
    const unsplit = rows.filter((row) => row.unsplit)
    expect(unsplit.length).toBeGreaterThan(0)
    expect(unsplit.every((row) => row.cacheRead === 0 && row.cacheWrite === 0)).toBe(true)
    expect(rows.some((row) => !row.unsplit && row.cacheRead > 0)).toBe(true)
    db.close()
  })

  it('keeps a turn with the provider and model it ran on when its thread moves to another', () => {
    const db = openDb(':memory:')
    write(db, 6)
    const before = storedCostRows(db, 0, ['s2'])
    db.prepare("UPDATE agent_sessions SET provider = 'claude-code', settings = ? WHERE id = 's2'").run(
      JSON.stringify({ ...DEFAULT_AGENT_SETTINGS, provider: 'claude-code', model: 'later' }),
    )
    expect(storedCostRows(db, 0, ['s2'])).toEqual(before)
    // Reading every transcript counted them under the thread's provider and model of the moment.
    expect(transcriptCostRows(db, 0, ['s2'])).not.toEqual(before)
    db.close()
  })

  it("adds up one thread's turns, its helpers' included, and none of another thread's", () => {
    const db = openDb(':memory:')
    db.exec(`INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0);
             INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES
               ('t1', 'p', 'One', 'current', 'idle', 0), ('t2', 'p', 'Two', 'current', 'idle', 0);`)
    const session = db.prepare(
      'INSERT INTO agent_sessions (id,task_id,provider,cwd,covers,state,created_at,settings,parent_session_id) VALUES (?,?,?,?,?,?,?,?,?)',
    )
    const settings = JSON.stringify({ ...DEFAULT_AGENT_SETTINGS, provider: 'codex', model: 'gpt-test' })
    session.run('main', 't1', 'codex', '/tmp', '[]', 'idle', 0, settings, null)
    session.run('helper', 't1', 'codex', '/tmp', '[]', 'idle', 0, settings, 'main')
    session.run('other', 't2', 'codex', '/tmp', '[]', 'idle', 0, settings, null)
    const add = db.prepare(INSERT_EVENT_SQL)
    const result = (id: string, input: number, output: number) =>
      add.run(id, id, id, JSON.stringify({ kind: 'result', text: 'done', tokens: { input, output }, at: now }))
    result('main', 600_000, 100_000)
    result('helper', 400_000, 100_000)
    result('other', 9_000_000, 1_000_000)
    const rows = runRead(db, { kind: 'threadCostRows', taskId: 't1' })
    const report = (billed: boolean) =>
      costReport({
        rows,
        since: 0,
        days: 0,
        price: () => ({ input: 1, output: 10 }),
        login: () => ({ billed, plan: billed ? null : 'plus' }),
      })
    // 1M input at $1 and 200k output at $10 per million.
    expect(threadCost(report(false))).toEqual({ tokens: 1_200_000, usd: 3, estimated: true })
    expect(threadCost(report(true))?.estimated).toBe(true)
    expect(runRead(db, { kind: 'threadCostRows', taskId: 'missing' })).toEqual([])
    db.close()
  })
})
