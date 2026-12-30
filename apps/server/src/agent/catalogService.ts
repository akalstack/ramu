import { classifyLegacyCatalog } from '../providers/modelLifecycle'
import { applyModelSignals, type ModelSignals } from '../providers/modelSignals'
import type { ModelNews } from '../providers/modelNews'
import { grokCommandLogin, providerAccountId } from '../providers/providerBinaries'
import { acpModels } from '../providers/acp'
import { launchCompatibility } from '../providers/launchCompatibility'
import { providerName, providerEnabled, usableAccountId } from '@ramu/shared/providers/providers'
import type { AppPreferences, AgentSettings, AgentProvider, AgentModel, ProviderCatalog } from '@ramu/shared/types'
import { codexModels } from '../providers/codex'
import type { QueryFn } from './types'
import { fakeCatalogs, discoverCatalogs, claudeModels, grokBuildModels } from './catalog'
import type { ContextUsageTracker } from './contextUsage'
import { errorMessage } from './util'

/** How long a catalog with a discovery error stays cached before an automatic retry. */
const FAILED_DISCOVERY_RETRY_MS = 30_000
/** How long a successful catalog read stays cached before the next read asks providers again for new models. */
export const CATALOG_REFRESH_MS = 6 * 60 * 60_000

/** How long a provider that stopped answering keeps the models it last listed, before its error is shown instead. */
const LAST_GOOD_KEPT_MS = 60 * 60_000

/** No signals: one shared empty set, so an unchanged catalog keeps its classified result. */
const EMPTY: ModelSignals = {}

/** What CatalogService needs from the rest of the service. */
export interface CatalogServiceHost extends Partial<
  Pick<ContextUsageTracker, 'rememberModelContext' | 'modelContextWindow'>
> {
  catalog(refresh?: boolean): Promise<ProviderCatalog[]>
  preferences(): AppPreferences | undefined
  providerQuery: QueryFn
  /** Release and retirement dates from public catalogs, when the host may read them. */
  modelSignals?(): ModelSignals
  /** Learns which models each provider offers, announces new ones and tags them New. */
  modelNews?(): Pick<ModelNews, 'observe' | 'tag'> | undefined
}

/** Model catalog discovery (cached) and validation of a chat's settings against it. */
export class CatalogService {
  constructor(private readonly host: CatalogServiceHost) {}

  private catalogs: Promise<ProviderCatalog[]> | null = null
  /** The last finished discovery, answered while the next one runs; null once a provider's setup changed. */
  private settled: ProviderCatalog[] | null = null
  /** What each provider last listed, and since when it has listed nothing. */
  private readonly good = new Map<AgentProvider, { models: AgentModel[]; failingSince: number | null }>()
  private catalogAttemptAt = 0
  private catalogHadError = false
  private classified: { raw: ProviderCatalog[]; signals: ModelSignals; result: ProviderCatalog[] } | null = null

  providerOff(provider: AgentProvider): boolean {
    return !providerEnabled(this.host.preferences()?.providerBinaries, provider)
  }

  /**
   * Every provider's models. A refresh waits for the providers; any other read is answered from the last discovery while
   * a new one runs, so one slow provider does not hold up the models of the rest.
   */
  async discoverCatalog(refresh: boolean): Promise<ProviderCatalog[]> {
    if (process.env.RAMU_FAKE_AGENT === '1') return this.classify(fakeCatalogs())
    const age = Date.now() - this.catalogAttemptAt
    if (
      refresh ||
      (this.catalogs && age > CATALOG_REFRESH_MS) ||
      (this.catalogHadError && age > FAILED_DISCOVERY_RETRY_MS)
    ) {
      this.catalogs = null
      this.catalogHadError = false
    }
    this.catalogs ??= this.discover()
    if (!refresh && this.settled?.some((catalog) => catalog.models.length)) return this.classify(this.settled)
    return this.classify(await this.catalogs)
  }

  private discover(): Promise<ProviderCatalog[]> {
    this.catalogAttemptAt = Date.now()
    const discovery: Promise<ProviderCatalog[]> = discoverCatalogs({
      providerOff: (provider) => this.providerOff(provider),
      providerQuery: (args) => this.host.providerQuery(args),
      providerConfiguration: () => this.host.preferences()?.providerBinaries,
    }).then(
      (found) => {
        // One a newer discovery or a changed login replaced says nothing about what is offered now.
        if (this.catalogs !== discovery) return found
        this.catalogHadError = found.some(
          (catalog) =>
            !this.providerOff(catalog.provider) &&
            (!!catalog.error || (!catalog.models.length && this.good.has(catalog.provider))),
        )
        this.settled = found.map((catalog) => this.withLastGood(catalog))
        return this.settled
      },
      (error: unknown) => {
        if (this.catalogs === discovery) this.catalogHadError = true
        throw error
      },
    )
    // Read by whoever asked, or by nobody when the last discovery answered them.
    discovery.catch(() => {})
    return discovery
  }

  /** A provider that lists nothing for a while, as when its command is slow, keeps what it last listed. */
  private withLastGood(catalog: ProviderCatalog): ProviderCatalog {
    if (this.providerOff(catalog.provider)) return catalog
    if (catalog.models.length) {
      this.good.set(catalog.provider, { models: catalog.models, failingSince: null })
      return catalog
    }
    const good = this.good.get(catalog.provider)
    if (!good) return catalog
    good.failingSince ??= Date.now()
    if (Date.now() - good.failingSince < LAST_GOOD_KEPT_MS) return { provider: catalog.provider, models: good.models }
    this.good.delete(catalog.provider)
    return catalog
  }

  /**
   * Signals apply on read, so a fresh download shows up without asking each provider again; the result is reused until
   * the catalog or the signals change.
   */
  private classify(catalogs: ProviderCatalog[]): ProviderCatalog[] {
    const signals = this.host.modelSignals?.() ?? EMPTY
    if (this.classified?.raw !== catalogs || this.classified.signals !== signals) {
      const news = this.host.modelNews?.()
      // Each discovery is observed once: a model a known provider did not offer before is announced.
      if (this.classified?.raw !== catalogs) news?.observe(catalogs)
      this.classified = {
        raw: catalogs,
        signals,
        result: catalogs.map((catalog) => {
          const dated = applyModelSignals(catalog, signals)
          return classifyLegacyCatalog(news ? news.tag(dated) : dated)
        }),
      }
    }
    return this.classified.result
  }

  /** The models last discovered, without asking any provider; empty before the first discovery. */
  knownCatalogs(): ProviderCatalog[] {
    return this.classified?.result.filter((entry) => !this.providerOff(entry.provider)) ?? []
  }

  /** The setup or login of these providers changed (all of them when none is named): what they listed no longer counts. */
  invalidateCatalog(...providers: AgentProvider[]) {
    this.catalogs = null
    this.settled = null
    if (!providers.length) this.good.clear()
    for (const provider of providers) this.good.delete(provider)
  }

  /**
   * Whether these settings may start a process at all: the provider and its login are turned on, and the installed
   * runtime is one Ramu can launch. A thread resuming on its recorded model checks only this, since its model may have
   * left today's catalog.
   */
  async validateLaunch(settings: AgentSettings): Promise<void> {
    if (this.providerOff(settings.provider))
      throw new Error(`${providerName(settings.provider)} is turned off in Settings → Providers.`)
    const account =
      settings.accountId && settings.accountId !== 'default'
        ? this.host
            .preferences()
            ?.providerBinaries[settings.provider]?.accounts?.find((entry) => entry.id === settings.accountId)
        : undefined
    const prefs = this.host.preferences()?.providerBinaries[settings.provider]
    // A login the settings do not name is chosen when the thread starts: the first one on. Only a thread that names the
    // default login, or a provider with no login on, is refused.
    if (
      prefs?.defaultAccountEnabled === false &&
      (settings.accountId === 'default' ||
        (!settings.accountId &&
          !usableAccountId(this.host.preferences()?.providerBinaries, settings.provider, undefined)))
    )
      throw new Error(`The default ${providerName(settings.provider)} login is turned off in Settings → Providers.`)
    if (account?.enabled === false)
      throw new Error(
        `The ${providerName(settings.provider)} account "${account.name || account.id}" is turned off in Settings → Providers.`,
      )
    // One decision at every new process boundary: main threads, helpers, advisors, background work and fallback targets.
    if (launchCompatibility.applies(settings.provider) && process.env.RAMU_FAKE_AGENT !== '1')
      await launchCompatibility.assertLaunchable(settings.provider)
  }

  /** `validateLaunch`, and the model, effort and service tier exist in the provider's catalog. */
  async validateSettings(settings: AgentSettings): Promise<void> {
    await this.validateLaunch(settings)
    let catalog = (await this.host.catalog()).find((c) => c.provider === settings.provider)
    // A retained chat may belong to a different profile than today's default.
    if (
      process.env.RAMU_FAKE_AGENT !== '1' &&
      settings.accountId &&
      settings.accountId !== providerAccountId(settings.provider) &&
      (settings.provider === 'codex' ||
        settings.provider === 'opencode' ||
        settings.provider === 'claude-code' ||
        // Two Grok Build logins list the same models unless one of them connects through the `grok` command.
        (settings.provider === 'cursor' &&
          grokCommandLogin(settings.accountId) !== grokCommandLogin(providerAccountId('cursor'))))
    ) {
      try {
        const models =
          settings.provider === 'codex'
            ? await codexModels(settings.accountId)
            : settings.provider === 'opencode'
              ? await acpModels('opencode', settings.accountId)
              : settings.provider === 'cursor'
                ? await grokBuildModels(settings.accountId)
                : await claudeModels(
                    this.host.providerQuery,
                    settings.accountId,
                    this.host.preferences()?.providerBinaries,
                  )
        catalog = { provider: settings.provider, models }
      } catch (error) {
        catalog = { provider: settings.provider, models: [], error: errorMessage(error) }
      }
    }
    const model = settings.model
      ? catalog?.models.find((m) => m.id === settings.model)
      : (catalog?.models.find((m) => m.isDefault) ?? catalog?.models[0])
    if (!model) {
      if (catalog?.error) throw new Error(catalog.error)
      if (settings.model && catalog?.models.length)
        throw new Error(
          `Model "${settings.model}" is not available on this ${providerName(settings.provider)} login right now. Check your subscription or switch logins/models.`,
        )
      throw new Error('This model is not available')
    }
    if (
      settings.provider === 'codex' &&
      settings.serviceTier === 'fast' &&
      !model.serviceTiers?.some((tier) => tier === 'fast' || tier === 'priority')
    )
      throw new Error('Fast mode is not available for this Codex model.')
    if (settings.effort && !model.efforts.includes(settings.effort))
      throw new Error('This model does not support that reasoning effort')
    if (model.contextWindow)
      this.host.rememberModelContext?.(
        settings,
        Math.min(model.contextWindow, this.host.modelContextWindow?.(settings) ?? Infinity),
      )
  }
}
