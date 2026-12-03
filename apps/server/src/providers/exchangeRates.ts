// What a US dollar is worth in other currencies, so cost can also be read in the person's own. The host reads the
// European Central Bank's daily reference rates (through Frankfurter) at most once a day and keeps the last good copy;
// it is a plain download of a public file and sends nothing about the person.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { ExchangeRates } from '@ramu/shared/usageCost'

export const RATES_URL = 'https://api.frankfurter.dev/v1/latest?base=USD'
const REFRESH_MS = 24 * 60 * 60_000
const RETRY_MS = 60 * 60_000

/** The rates from Frankfurter's answer, keeping only well-formed three-letter codes and positive numbers. */
export function parseRates(data: unknown): ExchangeRates | null {
  if (!data || typeof data !== 'object') return null
  const { date, rates } = data as { date?: unknown; rates?: unknown }
  if (typeof date !== 'string' || !rates || typeof rates !== 'object') return null
  const kept: Record<string, number> = {}
  for (const [code, rate] of Object.entries(rates))
    if (/^[A-Z]{3}$/.test(code) && typeof rate === 'number' && Number.isFinite(rate) && rate > 0) kept[code] = rate
  return Object.keys(kept).length ? { date: date.slice(0, 10), rates: { ...kept, USD: 1 } } : null
}

export class ExchangeRateSource {
  private saved: { fetchedAt: number; rates: ExchangeRates } | null = null
  private refreshing: Promise<void> | null = null
  private failedAt = Number.NEGATIVE_INFINITY

  constructor(
    private readonly path: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    try {
      const saved = JSON.parse(readFileSync(path, 'utf8')) as { fetchedAt?: unknown; rates?: unknown }
      const rates = parseRates(saved.rates)
      if (typeof saved.fetchedAt === 'number' && rates) this.saved = { fetchedAt: saved.fetchedAt, rates }
    } catch {
      // Nothing saved yet.
    }
  }

  /** The rates to use now. Waits for a first read only when none was ever saved; null when none can be had. */
  async current(now = Date.now()): Promise<ExchangeRates | null> {
    const stale = !this.saved || now - this.saved.fetchedAt > REFRESH_MS
    if (stale && now - this.failedAt > RETRY_MS) {
      const read = this.refresh(now)
      if (!this.saved) await read
    }
    return this.saved?.rates ?? null
  }

  private refresh(now: number): Promise<void> {
    this.refreshing ??= (async () => {
      try {
        const response = await this.fetcher(RATES_URL, {
          signal: AbortSignal.timeout(15_000),
          headers: { Accept: 'application/json' },
        })
        if (!response.ok) throw new Error(`Exchange rates answered ${response.status}`)
        const text = await response.text()
        if (text.length > 64 * 1024) throw new Error('Exchange rates are larger than expected')
        const rates = parseRates(JSON.parse(text) as unknown)
        if (!rates) throw new Error('Exchange rates could not be read')
        this.saved = { fetchedAt: now, rates }
        mkdirSync(dirname(this.path), { recursive: true })
        writeFileSync(`${this.path}.tmp`, JSON.stringify(this.saved), { mode: 0o600 })
        renameSync(`${this.path}.tmp`, this.path)
      } catch {
        this.failedAt = now
      } finally {
        this.refreshing = null
      }
    })()
    return this.refreshing
  }
}
