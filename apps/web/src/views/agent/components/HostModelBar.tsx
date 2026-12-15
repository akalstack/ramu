import { useEffect, useState, type ReactNode } from 'react'
import type { AgentSettings, AppPreferences, ModelPreferences, ProviderCatalog } from '@ramu/shared/types'
import { ModelBar } from '../../../models/ModelBar'
import { ModelSetsOverride, recommendedSets } from '../../../models/ModelSets'
import { AppSettingsOverride, useAppSettings } from '../../../settings/AppSettings'
import { HostProvider } from '../../../workspace/HostProvider'
import { invokeOn } from '../../../ipc'

export interface HostModelCatalog {
  preferences: ModelPreferences
  catalogs: ProviderCatalog[]
  app: AppPreferences
}

/** Reads a host's model sets, catalogs and app settings, as its own composer starts from. */
export async function loadHostModelCatalog(hostId: string): Promise<HostModelCatalog> {
  const [saved, catalogs, app] = await Promise.all([
    invokeOn(hostId, 'settings.models.get'),
    invokeOn(hostId, 'agent.catalog'),
    invokeOn(hostId, 'settings.app.get'),
  ])
  // A host that never saved its sets uses the recommended ones, as its own composer does.
  return { preferences: saved ?? recommendedSets(catalogs), catalogs, app }
}

/**
 * The composer's model bar on another host's own models, model sets and favorites, for a thread that will run there.
 * Edits to that host's sets or favorites made here stay in this picker.
 */
export function HostModelBar({
  hostId,
  fallback,
  ...props
}: {
  hostId: string
  settings: AgentSettings
  onChange: (settings: AgentSettings) => void
  disabled: boolean
  /** Shown until that host answers, or when it cannot. */
  fallback: ReactNode
  /** Shown after the bar once it is there. */
  children?: ReactNode
}) {
  const [catalog, setCatalog] = useState<HostModelCatalog | null>(null)
  useEffect(() => {
    let live = true
    void loadHostModelCatalog(hostId).then(
      (loaded) => live && setCatalog(loaded),
      () => {},
    )
    return () => {
      live = false
    }
  }, [hostId])
  if (!catalog) return fallback
  return <HostCatalogModelBar hostId={hostId} catalog={catalog} onCatalog={setCatalog} {...props} />
}

/**
 * The bar on a catalog already read from that host. `ownLogins` offers that host's own logins too, for changing the
 * login of a thread that already runs there.
 */
export function HostCatalogModelBar({
  hostId,
  catalog,
  onCatalog,
  settings,
  onChange,
  disabled,
  ownLogins = false,
  children,
}: {
  hostId: string
  catalog: HostModelCatalog
  onCatalog: (catalog: HostModelCatalog) => void
  settings: AgentSettings
  onChange: (settings: AgentSettings) => void
  disabled: boolean
  ownLogins?: boolean
  children?: ReactNode
}) {
  const app = useAppSettings()
  const update = (next: Partial<HostModelCatalog>) => onCatalog({ ...catalog, ...next })
  return (
    <HostProvider hostId={hostId}>
      <AppSettingsOverride
        value={{
          ...app,
          // That host's own favorites and visible models. Its logins are its own: offered only where they apply there.
          preferences: {
            ...app.preferences,
            favoriteModels: catalog.app.favoriteModels,
            visibleModels: catalog.app.visibleModels,
            providerBinaries: ownLogins ? catalog.app.providerBinaries : {},
          },
          save: async (value) =>
            update({
              app: { ...catalog.app, favoriteModels: value.favoriteModels, visibleModels: value.visibleModels },
            }),
        }}
      >
        <ModelSetsOverride
          value={{
            preferences: catalog.preferences,
            catalogs: catalog.catalogs,
            error: null,
            initialSettings: settings,
            save: async (preferences) => update({ preferences }),
            reload: async ({ rediscover = true } = {}) =>
              update({
                catalogs: rediscover
                  ? await invokeOn(hostId, 'agent.catalog', true)
                  : await invokeOn(hostId, 'agent.catalog'),
              }),
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <ModelBar settings={settings} onChange={onChange} disabled={disabled} settingsHost={hostId} />
            {children}
          </div>
        </ModelSetsOverride>
      </AppSettingsOverride>
    </HostProvider>
  )
}
