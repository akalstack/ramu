// New models as a person meets them: the host remembers which models each provider offers and, when a provider it
// already knew starts offering another, tags that model as New in the model list for two weeks when no public release
// date says otherwise. Models a provider offers only because its login or plan changed are learned quietly: moving from
// a Free login back to a paid one shows models that are not new.
import type { AgentModel, ProviderCatalog } from '@ramu/shared/types'

const SEEN_KEY = 'models:first-seen:v1'
/** When each model was announced: only these, not the ones learned quietly, can read as New from a sighting. */
const ANNOUNCED_KEY = 'models:announced:v1'
/** Providers whose login or plan changed: their next catalog read is learned quietly. Kept across restarts. */
const QUIET_KEY = 'models:quiet:v1'
/** How long a model first seen here, with no public release date, reads as New. */
const NEW_FOR_MS = 14 * 24 * 60 * 60_000
const keyOf = (provider: string, model: string) => `${provider}:${model}`

type State = {
  get<T>(key: string, fallback: T): T
  set(key: string, value: unknown): void
}

export class ModelNews {
  constructor(
    private readonly state: State,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Records the models a catalog read offers. A provider seen for the first time is learned quietly, so turning one on
   * or the host's first run does not announce every model it has.
   */
  observe(catalogs: readonly ProviderCatalog[]): void {
    const seen = { ...this.state.get<Record<string, number>>(SEEN_KEY, {}) }
    const known = new Set(Object.keys(seen).map((key) => key.slice(0, key.indexOf(':'))))
    const quiet = this.state.get<string[]>(QUIET_KEY, [])
    // A failed or empty read says nothing about the new login, so the provider stays quiet until a read lists models.
    const learned = new Set<string>(
      catalogs
        .filter((catalog) => quiet.includes(catalog.provider) && !catalog.error && catalog.models.length)
        .map((catalog) => catalog.provider),
    )
    const at = this.now()
    const added: { provider: string; model: string; at: number }[] = []
    for (const catalog of catalogs)
      for (const model of catalog.models) {
        const key = keyOf(catalog.provider, model.id)
        if (key in seen) continue
        seen[key] = at
        if (known.has(catalog.provider) && !learned.has(catalog.provider) && !model.isLegacy)
          added.push({ provider: catalog.provider, model: model.id, at })
      }
    if (Object.keys(seen).length !== Object.keys(this.state.get(SEEN_KEY, {})).length) this.state.set(SEEN_KEY, seen)
    if (learned.size)
      this.state.set(
        QUIET_KEY,
        quiet.filter((provider) => !learned.has(provider)),
      )
    if (!added.length) return
    this.state.set(ANNOUNCED_KEY, {
      ...this.state.get<Record<string, number>>(ANNOUNCED_KEY, {}),
      ...Object.fromEntries(added.map((entry) => [keyOf(entry.provider, entry.model), entry.at])),
    })
  }

  /** The provider's login or plan changed: the models its next catalog adds are learned without an announcement. */
  accessChanged(provider: string): void {
    const quiet = this.state.get<string[]>(QUIET_KEY, [])
    if (!quiet.includes(provider)) this.state.set(QUIET_KEY, [...quiet, provider])
  }

  /** A model with no public release date reads as New for two weeks after it appeared beside the ones already known. */
  tag(catalog: ProviderCatalog): ProviderCatalog {
    const seen = this.state.get<Record<string, number>>(ANNOUNCED_KEY, {})
    const now = this.now()
    return {
      ...catalog,
      models: catalog.models.map((model): AgentModel => {
        const first = seen[keyOf(catalog.provider, model.id)]
        return model.releasedAt || first === undefined || now - first > NEW_FOR_MS
          ? model
          : { ...model, releasedAt: new Date(first).toISOString().slice(0, 10) }
      }),
    }
  }
}
