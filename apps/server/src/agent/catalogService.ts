import { classifyLegacyCatalog } from '../providers/modelLifecycle'
import { applyModelSignals, type ModelSignals } from '../providers/modelSignals'
import type { ModelNews } from '../providers/modelNews'
import { grokCommandLogin, providerAccountId } from '../providers/providerBinaries'
import { acpModels } from '../providers/acp'
import { launchCompatibility } from '../providers/launchCompatibility'
import { providerName, providerEnabled, usableAccountId } from '@ramu/shared/providers/providers'
import type { AppPreferences, AgentSettings, AgentProvider, ProviderCatalog } from '@ramu/shared/types'
import { codexModels } from '../providers/codex'
import type { QueryFn } from './types'
import { fakeCatalogs, discoverCatalogs, claudeModels, grokBuildModels } from './catalog'
import type { ContextUsageTracker } from './contextUsage'
import { errorMessage } from './util'

/** How long a catalog with a discovery error stays cached before an automatic retry. */
const FAILED_DISCOVERY_RETRY_MS = 30_000
/** How long a successful catalog read stays cached before the next read asks providers again for new models. */
export const CATALOG_REFRESH_MS = 6 * 60 * 60_000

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
  private catalogAttemptAt = 0
  private catalogHadError = false
  private classified: { raw: ProviderCatalog[]; signals: ModelSignals; result: ProviderCatalog[] } | null = null

  providerOff(provider: AgentProvider): boolean {
    return !providerEnabled(this.host.preferences()?.providerBinaries, provider)
  }

  discoverCatalog(refresh: boolean): Promise<ProviderCatalog[]> {
    const age = Date.now() - this.catalogAttemptAt
    if (
      refresh ||
      (this.catalogs && age > CATALOG_REFRESH_MS) ||
      (this.catalogHadError && age > FAILED_DISCOVERY_RETRY_MS)
    ) {
      this.catalogs = null
      this.catalogHadError = false
    }
    // Signals apply on read, so a fresh download shows up without asking each provider again; the result is reused
    // until the catalog or the signals change.
    const classify = (catalogs: ProviderCatalog[]) => {
      this.catalogHadError = catalogs.some((catalog) => !!catalog.error && !this.providerOff(catalog.provider))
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
    if (process.env.RAMU_FAKE_AGENT === '1') return Promise.resolve(classify(fakeCatalogs()))
    if (!this.catalogs) {
      this.catalogAttemptAt = Date.now()
      this.catalogs = discoverCatalogs({
        providerOff: (provider) => this.providerOff(provider),
        providerQuery: (args) => this.host.providerQuery(args),
        providerConfiguration: () => this.host.preferences()?.providerBinaries,
      })
    }
    return this.catalogs.then(classify)
  }

  /** The models last discovered, without asking any provider; empty before the first discovery. */
  knownCatalogs(): ProviderCatalog[] {
    return this.classified?.result.filter((entry) => !this.providerOff(entry.provider)) ?? []
  }

  invalidateCatalog() {
    this.catalogs = null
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
