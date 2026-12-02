import { useEffect, useState, type ReactNode } from 'react'
import type { AgentSettings, AppPreferences, ModelPreferences, ProviderCatalog } from '@ramu/shared/types'
import { ModelBar } from '../../../models/ModelBar'
import { ModelSetsOverride, recommendedSets } from '../../../models/ModelSets'
import { AppSettingsOverride, useAppSettings } from '../../../settings/AppSettings'
import { HostProvider } from '../../../workspace/HostProvider'
import { invokeOn } from '../../../ipc'

interface Catalog {
  preferences: ModelPreferences
  catalogs: ProviderCatalog[]
  app: AppPreferences
}

/**
 * The composer's model bar on another host's own models, model sets and favorites, for a thread that will run there.
 * Edits to that host's sets or favorites made here stay in this picker.
 */
export function HostModelBar({
  hostId,
  settings,
  onChange,
  disabled,
  fallback,
  children,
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
  const app = useAppSettings()
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  useEffect(() => {
    let live = true
    void Promise.all([
      invokeOn(hostId, 'settings.models.get'),
      invokeOn(hostId, 'agent.catalog'),
      invokeOn(hostId, 'settings.app.get'),
    ]).then(
      ([saved, catalogs, there]) => {
        // A host that never saved its sets uses the recommended ones, as its own composer does.
        if (live) setCatalog({ preferences: saved ?? recommendedSets(catalogs), catalogs, app: there })
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [hostId])
  if (!catalog) return fallback
  const update = (next: Partial<Catalog>) => setCatalog((current) => current && { ...current, ...next })
  return (
    <HostProvider hostId={hostId}>
      <AppSettingsOverride
        value={{
          ...app,
          // That host's own favorites and visible models; its logins are its own, so the bar offers none to pick.
          preferences: {
            ...app.preferences,
            favoriteModels: catalog.app.favoriteModels,
            visibleModels: catalog.app.visibleModels,
            providerBinaries: {},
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
