import type { ProviderCatalog } from '../types'

export const hasModels = (catalogs: readonly ProviderCatalog[]): boolean =>
  catalogs.some((catalog) => catalog.models.length > 0)

/**
 * What an app shows once a host answered. A provider that lists nothing keeps the models known from before, unless the
 * host says it is signed out, and so does an answer that names no provider at all. One the answer leaves out is turned
 * off there.
 */
export function keepKnownCatalogs(
  known: readonly ProviderCatalog[],
  answer: readonly ProviderCatalog[],
): ProviderCatalog[] {
  if (!answer.length) return [...known]
  return answer.map((entry) => {
    if (entry.models.length || entry.signedOut) return entry
    const before = known.find((catalog) => catalog.provider === entry.provider)
    return before?.models.length ? { ...entry, models: before.models } : entry
  })
}

/**
 * Where an app stands with a host's models: `ready` once it has any, `loading` before the first answer, `failed` while
 * the list could not be read, and `none` when the host answered that no provider offers one.
 */
export type ModelListState = 'loading' | 'failed' | 'none' | 'ready'

export interface HostCatalogs {
  catalogs: ProviderCatalog[]
  state: ModelListState
  /** The host is being asked now. */
  reading: boolean
}

const UNREAD: HostCatalogs = { catalogs: [], state: 'loading', reading: false }

/** Waits before a list that could not be read, or named no model, is asked for again on its own. */
const RETRY_MS = [2_000, 8_000, 30_000]

interface Entry {
  shown: HostCatalogs
  answered: boolean
  failed: boolean
  /** The read under way; it resolves to what went wrong, or null, and never rejects. */
  reading: Promise<Error | null> | null
  next: { refresh: boolean; done: Promise<Error | null> } | null
  retries: number
  /** The host connected while a read was under way, which may have been lost with the old connection. */
  connected: boolean
  timer: ReturnType<typeof setTimeout> | undefined
}

interface Options {
  /** Asks a host for its models; `refresh` has it ask every provider again. */
  read(host: string, refresh: boolean): Promise<ProviderCatalog[]>
  changed(host: string): void
  /** Whether a list that is still missing is worth asking for on its own. */
  wanted(host: string): boolean
}

/**
 * The models of each host an app shows: the last good list per host, one request at a time, and a few spaced retries
 * while there is none. The apps ask again when a host connects and when a model menu opens without a list.
 */
export class HostCatalogReader {
  private readonly entries = new Map<string, Entry>()
  constructor(private readonly options: Options) {}

  get(host: string): HostCatalogs {
    return this.entries.get(host)?.shown ?? UNREAD
  }

  /** Reads the list, or joins the read under way. */
  async read(host: string): Promise<void> {
    const entry = this.entry(host)
    entry.retries = 0
    await (entry.reading ?? this.start(host, entry, false))
  }

  /** Reads the list when there is none, or the last read failed. */
  async ask(host: string): Promise<void> {
    const entry = this.entries.get(host)
    if (!entry || entry.failed || entry.shown.state !== 'ready') await this.read(host)
  }

  /** Reads the list after a change: one asked for before it does not count. Rejects when the host cannot answer. */
  async reload(host: string, refresh: boolean): Promise<void> {
    const entry = this.entry(host)
    entry.retries = 0
    if (entry.reading && !entry.next) {
      const next = { refresh, done: Promise.resolve<Error | null>(null) }
      next.done = entry.reading.then(() => {
        entry.next = null
        return this.start(host, entry, next.refresh)
      })
      entry.next = next
    } else if (entry.next) entry.next.refresh ||= refresh
    const error = await (entry.next?.done ?? this.start(host, entry, refresh))
    if (error) throw error
  }

  /** A host an app has asked before connected again. */
  connected(host: string): void {
    const entry = this.entries.get(host)
    if (!entry) return
    if (entry.reading) entry.connected = true
    else void this.read(host)
  }

  forget(host: string): void {
    clearTimeout(this.entries.get(host)?.timer)
    this.entries.delete(host)
  }

  private entry(host: string): Entry {
    let entry = this.entries.get(host)
    if (!entry) {
      entry = {
        shown: UNREAD,
        answered: false,
        failed: false,
        reading: null,
        next: null,
        retries: 0,
        connected: false,
        timer: undefined,
      }
      this.entries.set(host, entry)
    }
    return entry
  }

  private start(host: string, entry: Entry, refresh: boolean): Promise<Error | null> {
    clearTimeout(entry.timer)
    const reading = this.options.read(host, refresh).then(
      (answer) => this.settle(host, entry, answer, null),
      (reason: unknown) =>
        this.settle(host, entry, null, reason instanceof Error ? reason : new Error(String(reason), { cause: reason })),
    )
    entry.reading = reading
    this.show(host, entry, entry.shown.catalogs)
    return reading
  }

  private settle(host: string, entry: Entry, answer: ProviderCatalog[] | null, error: Error | null): Error | null {
    entry.reading = null
    if (this.entries.get(host) !== entry) return error
    entry.failed = !answer
    entry.answered ||= !!answer
    const again = entry.connected && !answer
    entry.connected = false
    this.show(host, entry, answer ? keepKnownCatalogs(entry.shown.catalogs, answer) : entry.shown.catalogs)
    if (answer && hasModels(answer)) entry.retries = 0
    else if (!entry.next) this.retry(host, entry, again)
    return error
  }

  private retry(host: string, entry: Entry, now: boolean): void {
    const wait = now ? 0 : RETRY_MS[entry.retries++]
    if (wait === undefined) return
    entry.timer = setTimeout(() => {
      if (!entry.reading && this.options.wanted(host)) void this.start(host, entry, false)
    }, wait)
  }

  private show(host: string, entry: Entry, catalogs: ProviderCatalog[]): void {
    const state = hasModels(catalogs) ? 'ready' : entry.failed ? 'failed' : entry.answered ? 'none' : 'loading'
    entry.shown = { catalogs, state, reading: !!entry.reading }
    this.options.changed(host)
  }
}

/**
 * What a model picker says in place of its models, in English for each app to translate; null when it has a list, so an
 * empty one is up to what was typed.
 */
export function modelListNotice(state: ModelListState | undefined): string | null {
  switch (state) {
    case 'loading':
      return 'Loading this host’s models…'
    case 'failed':
      return 'Couldn’t read this host’s models.'
    case 'none':
      return 'No provider on this host lists any models. Set one up or sign in to use it.'
    default:
      return null
  }
}
