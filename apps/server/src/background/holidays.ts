import { z } from 'zod'
import type { HolidayCheck } from './timing'

/**
 * Where a country's public holidays are read from, both free and keyless; only the country and year are sent.
 * Indonesia has its own source, which also lists cuti bersama and the holidays Nager.Date leaves out (Idul Fitri,
 * Nyepi, Imlek, Waisak).
 */
const INDONESIA = 'https://tanggalmerah.upset.dev/api/holidays'
const ELSEWHERE = 'https://date.nager.at/api/v3/PublicHolidays'
/** Holiday lists change rarely (a new decree, a moved day); a month-old copy is read again. */
const REFRESH_MS = 30 * 24 * 60 * 60_000
/** A failed background read is tried again after this long, so an offline host does not ask on every tick. */
const RETRY_MS = 6 * 60 * 60_000

export interface Holiday {
  date: string
  name: string
  /** A day of collective leave (cuti bersama) beside a holiday, not the holiday itself. */
  leave: boolean
}

const date = z.string().regex(/^\d{4}-\d\d-\d\d$/)
const nagerSchema = z.array(z.object({ date, localName: z.string().max(200) })).max(400)
const indonesiaSchema = z.object({
  data: z.array(z.object({ date, name: z.string().max(200), type: z.string() })).max(400),
})
interface Cached {
  fetchedAt: number
  days: Holiday[]
}
interface Store {
  getAppState<T>(key: string, fallback: T): T
  setAppState(key: string, value: unknown): void
}

const stateKey = (key: string) => `holiday-days:${key}`

/**
 * Public holidays, cuti bersama included: "every working day" skips the person's country's, and the tanggal merah
 * notice lists Indonesia's. The host fetches and caches a year at a time; a rule's next time is computed from the
 * cached list with no network call, and is computed again once a newer list arrives.
 */
export class HolidayList {
  private readonly dates = new Map<string, Set<string>>()
  private readonly failedAt = new Map<string, number>()
  private readonly loading = new Map<string, Promise<Holiday[]>>()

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
    if (!known) void this.background(country, year)
    return known?.has(date) ?? false
  }

  /** Reads this year's and next year's lists when they are missing or old. */
  async refresh(now = Date.now()): Promise<void> {
    const country = this.country()
    if (!country) return
    const year = new Date(now).getUTCFullYear()
    await Promise.all([year, year + 1].map((y) => this.background(country, String(y), now)))
  }

  /**
   * A country's days in a year, read again when the copy is older than `maxAge`. An older copy still answers when the
   * read fails; with none at all, the failure is thrown. A year nobody has published yet is empty.
   */
  async days(country: string, year: string, maxAge: number, now = Date.now()): Promise<Holiday[]> {
    const key = `${country}:${year}`
    const cached = this.store.getAppState<Cached | null>(stateKey(key), null)
    if (cached && now - cached.fetchedAt < maxAge) return cached.days
    try {
      return await this.load(country, year, now)
    } catch (error) {
      if (cached) return cached.days
      throw error
    }
  }

  private fromCache(key: string): Set<string> | null {
    const cached = this.store.getAppState<Cached | null>(stateKey(key), null)
    if (!cached) return null
    const set = new Set(cached.days.map((day) => day.date))
    this.dates.set(key, set)
    return set
  }

  private async background(country: string, year: string, now = Date.now()): Promise<void> {
    if (now - (this.failedAt.get(`${country}:${year}`) ?? 0) < RETRY_MS) return
    await this.days(country, year, REFRESH_MS, now).catch(() => {})
  }

  private load(country: string, year: string, now: number): Promise<Holiday[]> {
    const key = `${country}:${year}`
    let job = this.loading.get(key)
    if (!job) {
      job = this.read(country, year)
        .then((days) => {
          this.store.setAppState(stateKey(key), { fetchedAt: now, days } satisfies Cached)
          this.dates.set(key, new Set(days.map((day) => day.date)))
          this.updated()
          return days
        })
        .catch((error: unknown) => {
          this.failedAt.set(key, now)
          throw error
        })
        .finally(() => this.loading.delete(key))
      this.loading.set(key, job)
    }
    return job
  }

  private async read(country: string, year: string): Promise<Holiday[]> {
    const indonesia = country === 'ID'
    const response = await this.fetcher(
      indonesia ? `${INDONESIA}?year=${year}` : `${ELSEWHERE}/${year}/${encodeURIComponent(country)}`,
      { signal: AbortSignal.timeout(10_000) },
    )
    // 404 means there is no list for that country or year: remember it as none, rather than asking again.
    if (response.status === 404) return []
    if (!response.ok) throw new Error(`The holiday list answered ${response.status}.`)
    const body: unknown = await response.json()
    if (!indonesia) return nagerSchema.parse(body).map((day) => ({ date: day.date, name: day.localName, leave: false }))
    return indonesiaSchema
      .parse(body)
      .data.filter((day) => day.type === 'holiday' || day.type === 'leave')
      .map((day) => {
        const leave = day.type === 'leave'
        return { date: day.date, name: day.name.trim() || (leave ? 'Cuti bersama' : 'Hari libur nasional'), leave }
      })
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
