// Public facts about models that their CLIs do not report: when each was released (models.dev, the catalog OpenCode
// keeps), when a provider retires it or calls it deprecated (models.dev and LiteLLM's model list), and its public API
// price, which values work done on a subscription at what it would cost through an API key. The host reads
// both at most once a day, keeps only the few fields it uses, and works from its cached copy or without them when the
// network fails. A daily read asks whether each file changed (ETag, Last-Modified), so an unchanged one costs a short
// reply rather than megabytes, and one source failing keeps the other. Nothing about the person is sent; these are
// plain downloads of public files.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { AgentModel, ProviderCatalog } from '@ramu/shared/types'

export const MODELS_DEV_URL = 'https://models.dev/api.json'
export const LITELLM_URL = 'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json'
const REFRESH_MS = 24 * 60 * 60_000
/** A failed read waits this long before the next try, so an offline host does not retry on every catalog read. */
const RETRY_MS = 60 * 60_000
const MAX_BYTES = 32 * 1024 * 1024

/** A model's public API price, in US dollars per million tokens. */
export interface ModelPrice {
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
}

/** What the host knows about one model from outside, by matching key. */
export interface ModelSignal {
  /** ISO date the model came out. */
  released?: string
  /** The provider marks it deprecated. */
  deprecated?: true
  /** ISO date the provider retires it. */
  retires?: string
  price?: ModelPrice
}
export type ModelSignals = Record<string, ModelSignal>

/**
 * One key for the same model however a source spells it: `anthropic/claude-opus-4.8`, `claude-opus-4-8-20260101` and
 * `claude-opus-4-8[1m]` all become `claude-opus-4-8`; `gpt-5.6-sol` becomes `gpt-5-6-sol`.
 */
export function signalKey(id: string): string {
  return id
    .toLowerCase()
    .replace(/\[[^\]]*\]$/, '')
    .replace(/^.*\//, '')
    .replace(/[._:]/g, '-')
    .replace(/-\d{8}$/, '')
}

const perMillion = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null

/** A price from its four parts, or nothing when input and output are not both known. */
function price(input: number | null, output: number | null, cacheRead: number | null, cacheWrite: number | null) {
  if (input === null || output === null) return undefined
  return {
    input,
    output,
    ...(cacheRead !== null ? { cacheRead } : {}),
    ...(cacheWrite !== null ? { cacheWrite } : {}),
  }
}

const isoDate = (value: unknown) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : undefined

/** The model makers whose own entries win when two providers list the same model. */
const MAKERS = ['anthropic', 'openai', 'google', 'xai', 'deepseek', 'mistral', 'moonshotai', 'zai', 'alibaba']
/** LiteLLM rows from the providers' own APIs, not resellers that retire models on their own schedule. */
const DIRECT = new Set(['anthropic', 'openai', 'gemini', 'vertex_ai-language-models', 'xai', 'deepseek', 'mistral'])

/** The fields used, from models.dev's catalog: release dates and its deprecated status, makers first. */
export function fromModelsDev(data: unknown): ModelSignals {
  const providers =
    data && typeof data === 'object' ? (data as Record<string, { models?: Record<string, unknown> }>) : {}
  const order = [
    ...MAKERS.filter((id) => id in providers),
    ...Object.keys(providers).filter((id) => !MAKERS.includes(id)),
  ]
  const signals: ModelSignals = {}
  for (const provider of order) {
    for (const [id, raw] of Object.entries(providers[provider]?.models ?? {})) {
      if (!raw || typeof raw !== 'object') continue
      const model = raw as {
        release_date?: unknown
        status?: unknown
        cost?: { input?: unknown; output?: unknown; cache_read?: unknown; cache_write?: unknown }
      }
      const key = signalKey(id)
      if (signals[key]) continue
      const released = isoDate(model.release_date)
      const cost = model.cost
        ? price(
            perMillion(model.cost.input),
            perMillion(model.cost.output),
            perMillion(model.cost.cache_read),
            perMillion(model.cost.cache_write),
          )
        : undefined
      signals[key] = {
        ...(released ? { released } : {}),
        ...(model.status === 'deprecated' ? { deprecated: true as const } : {}),
        ...(cost ? { price: cost } : {}),
      }
    }
  }
  return signals
}

/**
 * Retirement dates and prices from LiteLLM's model list, only for rows from the model makers' own APIs. Its prices are
 * per token; they are kept per million, as models.dev gives them.
 */
export function fromLiteLlm(data: unknown): ModelSignals {
  const rows = data && typeof data === 'object' ? (data as Record<string, unknown>) : {}
  const signals: ModelSignals = {}
  const million = (value: unknown) => {
    const each = perMillion(value)
    return each === null ? null : Math.round(each * 1e6 * 1e6) / 1e6
  }
  for (const [id, raw] of Object.entries(rows)) {
    if (!raw || typeof raw !== 'object' || id.includes('/')) continue
    const row = raw as {
      litellm_provider?: unknown
      deprecation_date?: unknown
      input_cost_per_token?: unknown
      output_cost_per_token?: unknown
      cache_read_input_token_cost?: unknown
      cache_creation_input_token_cost?: unknown
    }
    if (typeof row.litellm_provider !== 'string' || !DIRECT.has(row.litellm_provider)) continue
    const key = signalKey(id)
    const retires = isoDate(row.deprecation_date)
    const cost = price(
      million(row.input_cost_per_token),
      million(row.output_cost_per_token),
      million(row.cache_read_input_token_cost),
      million(row.cache_creation_input_token_cost),
    )
    const signal: ModelSignal = { ...signals[key] }
    if (retires && (!signal.retires || retires < signal.retires)) signal.retires = retires
    if (cost && !signal.price) signal.price = cost
    if (signal.retires || signal.price) signals[key] = signal
  }
  return signals
}

/** Both sources together: LiteLLM's retirement dates win, and its price fills in only where models.dev has none. */
export function mergeSignals(dev: ModelSignals, litellm: ModelSignals): ModelSignals {
  const merged: ModelSignals = { ...dev }
  for (const [key, { retires, price: cost }] of Object.entries(litellm))
    merged[key] = {
      ...merged[key],
      ...(retires ? { retires } : {}),
      ...(cost && !merged[key]?.price ? { price: cost } : {}),
    }
  return merged
}

/**
 * Adds release and retirement dates to a provider's catalog, and marks legacy what the sources call deprecated or
 * retired. A provider's own lifecycle label is never overridden, and a model the sources do not know is left to
 * Ramu's version rule, which runs after this.
 */
export function applyModelSignals(catalog: ProviderCatalog, signals: ModelSignals, now = Date.now()): ProviderCatalog {
  return {
    ...catalog,
    models: catalog.models.map((model): AgentModel => {
      const signal = signals[signalKey(model.id)]
      if (!signal) return model
      const retired = signal.retires !== undefined && Date.parse(signal.retires) <= now
      return {
        ...model,
        ...(signal.released ? { releasedAt: signal.released } : {}),
        ...(signal.retires && !retired ? { retiresAt: signal.retires } : {}),
        ...(model.isLegacy === undefined && (signal.deprecated || retired) ? { isLegacy: true } : {}),
      }
    }),
  }
}

/** One source's last good reading and what the server said identifies that version of the file. */
interface SourceCache {
  signals: ModelSignals
  etag?: string
  modified?: string
}
type SourceName = 'dev' | 'litellm'

/** Raised when what is kept from each file changes, so a copy saved by an older Ramu is read again in full. */
const CACHE_VERSION = 2

interface Cache {
  version?: number
  fetchedAt: number
  signals: ModelSignals
  sources?: Partial<Record<SourceName, SourceCache>>
}

const SOURCES: { name: SourceName; url: string; parse: (data: unknown) => ModelSignals }[] = [
  { name: 'dev', url: MODELS_DEV_URL, parse: fromModelsDev },
  { name: 'litellm', url: LITELLM_URL, parse: fromLiteLlm },
]

/** Downloads the two sources daily and keeps the merged signals in memory and on disk. */
export class ModelSignalSource {
  private cache: Cache | null = null
  private refreshing: Promise<void> | null = null
  private failedAt = 0

  constructor(
    private readonly path: string,
    /** Off in Settings: no requests, and no signals. */
    private readonly enabled: () => boolean,
    private readonly fetcher: typeof fetch = fetch,
    private readonly changed: () => void = () => {},
  ) {
    try {
      const saved = JSON.parse(readFileSync(path, 'utf8')) as Cache
      if (typeof saved.fetchedAt === 'number' && saved.signals && typeof saved.signals === 'object')
        // An older copy lacks fields read since: it is used until the full read that replaces it now.
        this.cache = saved.version === CACHE_VERSION ? saved : { signals: saved.signals, fetchedAt: 0 }
    } catch {
      // Nothing saved yet.
    }
  }

  /** The signals to use now; starts a background refresh when they are stale. Never waits on the network. */
  current(now = Date.now()): ModelSignals {
    if (!this.enabled()) return {}
    if ((!this.cache || now - this.cache.fetchedAt > REFRESH_MS) && now - this.failedAt > RETRY_MS)
      void this.refresh(now)
    return this.cache?.signals ?? {}
  }

  refresh(now = Date.now()): Promise<void> {
    this.refreshing ??= (async () => {
      try {
        const before = this.cache?.sources ?? {}
        const read = await Promise.all(
          SOURCES.map(async ({ name, url, parse }) => {
            try {
              return [name, await this.read(url, parse, before[name])] as const
            } catch {
              return [name, null] as const
            }
          }),
        )
        const sources: Partial<Record<SourceName, SourceCache>> = {}
        for (const [name, source] of read) {
          const kept = source ?? before[name]
          if (kept) sources[name] = kept
        }
        const failed = read.some(([, source]) => !source)
        if (!Object.keys(sources).length) throw new Error('No model list could be read.')
        // A source that failed keeps its last good copy; the read is tried again within the hour, not tomorrow.
        this.cache = {
          version: CACHE_VERSION,
          fetchedAt: failed ? (this.cache?.fetchedAt ?? 0) : now,
          signals: mergeSignals(sources.dev?.signals ?? {}, sources.litellm?.signals ?? {}),
          sources,
        }
        if (failed) this.failedAt = now
        mkdirSync(dirname(this.path), { recursive: true })
        writeFileSync(`${this.path}.tmp`, JSON.stringify(this.cache), { mode: 0o600 })
        renameSync(`${this.path}.tmp`, this.path)
        this.changed()
      } catch {
        this.failedAt = now
      } finally {
        this.refreshing = null
      }
    })()
    return this.refreshing
  }

  /** One source, asking first whether it changed since `previous`; an unchanged file keeps `previous` as it is. */
  private async read(
    url: string,
    parse: (data: unknown) => ModelSignals,
    previous: SourceCache | undefined,
  ): Promise<SourceCache> {
    const response = await this.fetcher(url, {
      signal: AbortSignal.timeout(20_000),
      headers: {
        Accept: 'application/json',
        ...(previous?.etag ? { 'If-None-Match': previous.etag } : {}),
        ...(previous?.modified ? { 'If-Modified-Since': previous.modified } : {}),
      },
    })
    if (response.status === 304 && previous) return previous
    if (!response.ok) throw new Error(`${url} answered ${response.status}`)
    const length = Number(response.headers.get('content-length') ?? 0)
    if (length > MAX_BYTES) throw new Error(`${url} is larger than Ramu reads`)
    const text = await response.text()
    if (text.length > MAX_BYTES) throw new Error(`${url} is larger than Ramu reads`)
    const etag = response.headers.get('etag')
    const modified = response.headers.get('last-modified')
    return {
      signals: parse(JSON.parse(text) as unknown),
      ...(etag ? { etag } : {}),
      ...(modified ? { modified } : {}),
    }
  }
}
