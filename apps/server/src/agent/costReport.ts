import type { DatabaseSync } from 'node:sqlite'
import {
  MAX_COST_DAYS,
  ownWorkPurpose,
  tokenCost,
  type CostLogin,
  type CostReport,
  type CostRow,
  type OwnWorkPurpose,
  type TokenPrice,
} from '@ramu/shared/usageCost'
import type { AgentProvider, TurnTokens } from '@ramu/shared/types'

/** One model call Ramu made for its own work, as the provider reported it. */
export interface OwnWorkUse {
  purpose: OwnWorkPurpose
  provider: AgentProvider
  model: string
  accountId: string
  /** Absent when the provider reported no counts; the call still counts, as one without tokens. */
  tokens?: TurnTokens
  costUsd: number | null
  at?: number
}

/** A day longer than any report reads, so a period that starts just before midnight still finds its first day. */
const OWN_WORK_KEPT_MS = (MAX_COST_DAYS + 1) * 24 * 60 * 60_000

/** Keeps one own-work call for the cost report, and drops calls older than any report can show. */
export function recordOwnWork(db: DatabaseSync, use: OwnWorkUse): void {
  const at = use.at ?? Date.now()
  const count = (value: number | undefined) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null
  const cost = typeof use.costUsd === 'number' && Number.isFinite(use.costUsd) && use.costUsd >= 0 ? use.costUsd : null
  db.prepare(
    `INSERT INTO own_work_usage (at, purpose, provider, model, account_id, input, output, cache_read, cache_write, cost)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    at,
    use.purpose,
    use.provider,
    use.model,
    use.accountId,
    count(use.tokens?.input),
    count(use.tokens?.output),
    count(use.tokens?.cacheRead),
    count(use.tokens?.cacheWrite),
    cost,
  )
  db.prepare('DELETE FROM own_work_usage WHERE at < ?').run(at - OWN_WORK_KEPT_MS)
}

/** One group of finished turns as stored, before prices are applied. */
export interface StoredCostRow {
  day: string
  provider: AgentProvider
  model: string
  accountId: string
  turns: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  untokened: number
  reportedUsd: number | null
  /** Set for Ramu's own work; agents' turns have none. */
  purpose?: OwnWorkPurpose
}

/**
 * Finished turns since `since`, by local day, provider, model and login. A turn recorded before results carried their
 * model and login counts under its thread's current ones. Ability calls count under the provider and model that ran
 * them, on that provider's default login. Ramu's own calls count apart, by what they were for.
 */
export function storedCostRows(db: DatabaseSync, since: number, sessions?: readonly string[]): StoredCostRow[] {
  // With `sessions`, only those threads' turns count (a routine's runs), and none of Ramu's own work.
  const only = sessions ? JSON.stringify(sessions) : null
  const rows = db
    .prepare(
      `SELECT day, provider, model, accountId, purpose, COUNT(*) AS turns,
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
           -- Claude results recorded before turnCost, and Antigravity results from builds that read its cost, carry
           -- the process's running total, so each turn is what it added to the one before; a total lower than the
           -- last means the process restarted.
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
         SELECT date(json_extract(e.event, '$.at') / 1000, 'unixepoch', 'localtime'),
           json_extract(e.event, '$.call.provider'), COALESCE(json_extract(e.event, '$.call.model'), ''), 'default',
           json_extract(e.event, '$.call.costUsd'),
           json_extract(e.event, '$.call.tokens.input'), json_extract(e.event, '$.call.tokens.output'), NULL, NULL, NULL
         FROM agent_events e
         WHERE json_extract(e.event, '$.kind') = 'ability' AND json_extract(e.event, '$.call.status') = 'done'
           AND json_extract(e.event, '$.call.provider') != 'ramu' AND json_extract(e.event, '$.at') >= ?
           AND (? IS NULL OR e.session_id IN (SELECT value FROM json_each(?)))
         UNION ALL
         SELECT date(at / 1000, 'unixepoch', 'localtime'), provider, model, account_id, cost, input, output, cache_read,
           cache_write, purpose
         FROM own_work_usage WHERE at >= ? AND ? IS NULL
       )
       GROUP BY day, provider, model, accountId, purpose ORDER BY day`,
    )
    .all(only, only, since, since, only, only, since, only) as unknown as (Omit<StoredCostRow, 'purpose'> & {
    purpose: string | null
  })[]
  return rows.map(({ purpose, ...row }) => (purpose === null ? row : { ...row, purpose: ownWorkPurpose(purpose) }))
}

/**
 * The report a device draws: each row valued at its model's API price, or at what the provider reported when the
 * model has no published price, and marked billed when its login pays per token. OpenCode bills the routes it calls
 * on their own keys, so its reported cost is what was really spent.
 */
export function costReport(input: {
  rows: readonly StoredCostRow[]
  since: number
  days: number
  price: (provider: AgentProvider, model: string) => TokenPrice | null
  login: (provider: AgentProvider, accountId: string) => Omit<CostLogin, 'provider' | 'accountId'>
}): CostReport {
  const logins = new Map<string, CostLogin>()
  const rows = input.rows.map((row): CostRow => {
    const key = `${row.provider}:${row.accountId}`
    const login = logins.get(key) ?? {
      provider: row.provider,
      accountId: row.accountId,
      ...input.login(row.provider, row.accountId),
    }
    logins.set(key, login)
    const price = row.model ? input.price(row.provider, row.model) : null
    const estimatedUsd = price ? tokenCost(row, price) : row.reportedUsd
    return { ...row, billed: login.billed || row.provider === 'opencode', estimatedUsd }
  })
  return { since: input.since, days: input.days, rows, logins: [...logins.values()] }
}
