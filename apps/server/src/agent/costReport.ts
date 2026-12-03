import type { DatabaseSync } from 'node:sqlite'
import { tokenCost, type CostLogin, type CostReport, type CostRow, type TokenPrice } from '@ramu/shared/usageCost'
import type { AgentProvider } from '@ramu/shared/types'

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
}

/**
 * Finished turns since `since`, by local day, provider, model and login. A turn recorded before results carried their
 * model and login counts under its thread's current ones. Ability calls count under the provider and model that ran
 * them, on that provider's default login.
 */
export function storedCostRows(db: DatabaseSync, since: number): StoredCostRow[] {
  return db
    .prepare(
      `SELECT day, provider, model, accountId, COUNT(*) AS turns,
         COALESCE(SUM(input), 0) AS input, COALESCE(SUM(output), 0) AS output,
         COALESCE(SUM(cacheRead), 0) AS cacheRead, COALESCE(SUM(cacheWrite), 0) AS cacheWrite,
         SUM(input IS NULL OR output IS NULL) AS untokened, SUM(cost) AS reportedUsd
       FROM (
         SELECT date(json_extract(e.event, '$.at') / 1000, 'unixepoch', 'localtime') AS day, s.provider AS provider,
           COALESCE(json_extract(e.event, '$.model'), json_extract(s.settings, '$.model'), '') AS model,
           COALESCE(json_extract(e.event, '$.accountId'), json_extract(s.settings, '$.accountId'), 'default') AS accountId,
           json_extract(e.event, '$.costUsd') AS cost,
           json_extract(e.event, '$.tokens.input') AS input, json_extract(e.event, '$.tokens.output') AS output,
           json_extract(e.event, '$.tokens.cacheRead') AS cacheRead,
           json_extract(e.event, '$.tokens.cacheWrite') AS cacheWrite
         FROM agent_events e JOIN agent_sessions s ON s.id = e.session_id
         WHERE json_extract(e.event, '$.kind') = 'result' AND json_extract(e.event, '$.at') >= ?
         UNION ALL
         SELECT date(json_extract(e.event, '$.at') / 1000, 'unixepoch', 'localtime'),
           json_extract(e.event, '$.call.provider'), COALESCE(json_extract(e.event, '$.call.model'), ''), 'default',
           json_extract(e.event, '$.call.costUsd'),
           json_extract(e.event, '$.call.tokens.input'), json_extract(e.event, '$.call.tokens.output'), NULL, NULL
         FROM agent_events e
         WHERE json_extract(e.event, '$.kind') = 'ability' AND json_extract(e.event, '$.call.status') = 'done'
           AND json_extract(e.event, '$.call.provider') != 'ramu' AND json_extract(e.event, '$.at') >= ?
       )
       GROUP BY day, provider, model, accountId ORDER BY day`,
    )
    .all(since, since) as unknown as StoredCostRow[]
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
