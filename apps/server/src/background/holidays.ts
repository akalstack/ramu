import { z } from 'zod'
import type { HolidayCheck } from './timing'

/** Where a country's public holidays are read from: Nager.Date, free and keyless. Only the country and year are sent. */
const SOURCE = 'https://date.nager.at/api/v3/PublicHolidays'
/** Holiday lists change rarely (a new decree, a moved day); a month-old copy is read again. */
const REFRESH_MS = 30 * 24 * 60 * 60_000
/** A failed read is tried again after this long, so an offline host does not ask on every tick. */
const RETRY_MS = 6 * 60 * 60_000

const listSchema = z.array(z.object({ date: z.string().regex(/^\d{4}-\d\d-\d\d$/) })).max(400)
interface Cached {
  fetchedAt: number
  dates: string[]
}
interface Store {
  getAppState<T>(key: string, fallback: T): T
  setAppState(key: string, value: unknown): void
}

/**
 * The person's country's public holidays, so "every working day" skips them. The host fetches and caches a year at a
 * time; a rule's next time is computed from the cached list with no network call, and is computed again once a newer
 * list arrives.
 */
export class HolidayList {
  private readonly dates = new Map<string, Set<string>>()
  private readonly failedAt = new Map<string, number>()
  private readonly loading = new Set<string>()

  constructor(
    private readonly store: Store,
    /** ISO 3166 alpha-2 code, or null when the host does not know where the person is (no holidays are skipped). */
    private readonly country: () => string | null,
    /** Called when a list arrived, so next times that skip holidays are worked out again. */
    private readonly updated: () => void,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  readonly check: HolidayCheck = (date) => {
    const country = this.country()
    if (!country) return false
    const year = date.slice(0, 4)
    const key = `${country}:${year}`
    const known = this.dates.get(key) ?? this.fromCache(key)
    if (!known) void this.load(country, year)
    return known?.has(date) ?? false
  }

  /** Reads this year's and next year's lists when they are missing or old. */
  async refresh(now = Date.now()): Promise<void> {
    const country = this.country()
    if (!country) return
    const year = new Date(now).getUTCFullYear()
    await Promise.all([year, year + 1].map((y) => this.load(country, String(y), now)))
  }

  private fromCache(key: string): Set<string> | null {
    const cached = this.store.getAppState<Cached | null>(`holidays:${key}`, null)
    if (!cached) return null
    const set = new Set(cached.dates)
    this.dates.set(key, set)
    return set
  }

  private async load(country: string, year: string, now = Date.now()): Promise<void> {
    const key = `${country}:${year}`
    const cached = this.store.getAppState<Cached | null>(`holidays:${key}`, null)
    if (cached && now - cached.fetchedAt < REFRESH_MS) return
    if (this.loading.has(key) || now - (this.failedAt.get(key) ?? 0) < RETRY_MS) return
    this.loading.add(key)
    try {
      const response = await this.fetcher(`${SOURCE}/${year}/${encodeURIComponent(country)}`, {
        signal: AbortSignal.timeout(15_000),
      })
      // 404 means Nager.Date has no list for that country: remember it as none, rather than asking again.
      const dates =
        response.status === 404 ? [] : listSchema.parse(response.ok ? await response.json() : null).map((d) => d.date)
      this.store.setAppState(`holidays:${key}`, { fetchedAt: now, dates } satisfies Cached)
      this.dates.set(key, new Set(dates))
      this.updated()
    } catch {
      this.failedAt.set(key, now)
    } finally {
      this.loading.delete(key)
    }
  }
}

/** The country the host's locale names ("en-ID" is Indonesia), or null when it names none: a bare "en" is no guess. */
export function localeCountry(locale = Intl.DateTimeFormat().resolvedOptions().locale): string | null {
  try {
    const region = new Intl.Locale(locale).region
    return region && /^[A-Z]{2}$/.test(region) ? region : null
  } catch {
    return null
  }
}
