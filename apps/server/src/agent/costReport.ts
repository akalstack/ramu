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
import type { ActivityRow } from '@ramu/shared/usageAcrossHosts'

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
  /** The turns' input counts cache reads and writes that were not recorded apart (results saved before they were). */
  unsplit?: boolean
}

/**
 * Finished turns since `since`, by local day, provider, model and login, read from `turn_costs`. A turn recorded before
 * results carried their model and login counts under its thread's ones when the turn was saved. Ramu's own calls count
 * apart, by what they were for.
 */
export function storedCostRows(db: DatabaseSync, since: number, sessions?: readonly string[]): StoredCostRow[] {
  // With `sessions`, only those threads' turns count (a routine's runs), and none of Ramu's own work: they are read
  // by their own rows, never by going through every thread's.
  const only = sessions ? JSON.stringify(sessions) : null
  const rows = db
    .prepare(
      `SELECT day, provider, model, accountId, purpose,
         input IS NOT NULL AND cacheRead IS NULL AND cacheWrite IS NULL AS unsplit, COUNT(*) AS turns,
         COALESCE(SUM(input), 0) AS input, COALESCE(SUM(output), 0) AS output,
         COALESCE(SUM(cacheRead), 0) AS cacheRead, COALESCE(SUM(cacheWrite), 0) AS cacheWrite,
         SUM(input IS NULL OR output IS NULL) AS untokened, SUM(cost) AS reportedUsd
       FROM (
         SELECT date(at / 1000, 'unixepoch', 'localtime') AS day, provider, model, account_id AS accountId,
           CASE WHEN running_total AND cost >= previous THEN cost - previous ELSE cost END AS cost,
           input, output, cache_read AS cacheRead, cache_write AS cacheWrite, NULL AS purpose
         FROM (
           -- A running total is what the process had spent, so each turn is what it added to the one before; a total
           -- lower than the last means the process restarted. Only threads with a turn in the period are read, but
           -- each of them whole, since its first turn there takes its share from the one before.
           SELECT *, COALESCE(LAG(cost) OVER (PARTITION BY session_id ORDER BY seq), 0) AS previous
           FROM turn_costs
           WHERE ${only ? 'session_id IN (SELECT value FROM json_each(?))' : 'session_id IN (SELECT session_id FROM turn_costs WHERE at >= ?)'}
         )
         WHERE at >= ?
         UNION ALL
         SELECT date(at / 1000, 'unixepoch', 'localtime'), provider, model, account_id, cost, input, output, cache_read,
           cache_write, purpose
         FROM own_work_usage WHERE at >= ? AND ? IS NULL
       )
       GROUP BY day, provider, model, accountId, purpose, unsplit ORDER BY day`,
    )
    .all(only ?? since, since, since, only) as unknown as (Omit<StoredCostRow, 'purpose' | 'unsplit'> & {
    purpose: string | null
    unsplit: number
  })[]
  return rows.map(({ purpose, unsplit, ...row }) => ({
    ...row,
    ...(purpose === null ? {} : { purpose: ownWorkPurpose(purpose) }),
    ...(unsplit ? { unsplit: true } : {}),
  }))
}

/** Finished turns per local day and provider since `since`, with the cost and tokens the providers reported. */
export function storedActivity(db: DatabaseSync, since: number): ActivityRow[] {
  return db
    .prepare(
      `SELECT date(at / 1000, 'unixepoch', 'localtime') AS day, provider, COUNT(*) AS turns,
         COALESCE(SUM(cost), 0) AS costUsd, SUM(cost IS NULL) AS unpriced,
         COALESCE(SUM(input + output), 0) AS tokens, SUM(input + output IS NULL) AS untokened
       FROM turn_costs WHERE at >= ?
       GROUP BY day, provider ORDER BY day`,
    )
    .all(since) as unknown as ActivityRow[]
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
    // Input whose cache share was never recorded would be charged in full at the price, many times what it cost, so
    // what the provider reported stands for it when there is one.
    const estimatedUsd =
      row.unsplit && row.reportedUsd !== null ? row.reportedUsd : price ? tokenCost(row, price) : row.reportedUsd
    return { ...row, billed: login.billed || row.provider === 'opencode', estimatedUsd }
  })
  return { since: input.since, days: input.days, rows, logins: [...logins.values()] }
}
