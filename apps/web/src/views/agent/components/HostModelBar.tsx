import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { AgentSettings, AppPreferences } from '@ramu/shared/types'
import { ModelBar } from '../../../models/ModelBar'
import { AskerModels } from '../../../models/ModelSets'
import { ipcQueryKeyOn, queryClient } from '../../../dataQueries'
import { AppSettingsOverride, useAppSettings } from '../../../settings/AppSettings'
import { HostProvider } from '../../../workspace/HostProvider'
import { invokeForQueryOn } from '../../../ipc'

export interface HostModelCatalog {
  app: AppPreferences
}

const appSettingsQuery = (hostId: string) => ({
  queryKey: ipcQueryKeyOn(hostId, 'settings.app.get'),
  queryFn: () => invokeForQueryOn(hostId, 'settings.app.get'),
  retry: 3,
  retryDelay: (attempt: number) => 1_000 * 3 ** attempt,
})

/** Reads a host's app settings, as its own composer starts from. */
export const loadHostModelCatalog = async (hostId: string): Promise<HostModelCatalog> => ({
  app: await queryClient.fetchQuery(appSettingsQuery(hostId)),
})

/**
 * The composer's model bar on another host's own models, model sets and favorites, for a thread that will run there.
 * Edits to that host's favorites made here stay in this picker.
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
  /** Shown until that host answers. */
  fallback: ReactNode
  /** Shown after the bar once it is there. */
  children?: ReactNode
}) {
  const [edited, setEdited] = useState<{ host: string; catalog: HostModelCatalog } | null>(null)
  // A read that failed is made again when the host connects, like every query on it (`retryFailedOn`).
  const { data: app } = useQuery(appSettingsQuery(hostId), queryClient)
  const catalog = edited?.host === hostId ? edited.catalog : app && { app }
  if (!catalog) return fallback
  return (
    <HostCatalogModelBar
      hostId={hostId}
      catalog={catalog}
      onCatalog={(next) => setEdited({ host: hostId, catalog: next })}
      {...props}
    />
  )
}

/**
 * The bar on that host's models, which `useModelSets` follows by itself, and its settings already read. `ownLogins` offers that host's own logins too, for changing the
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
  asks = false,
  children,
}: {
  hostId: string
  catalog: HostModelCatalog
  onCatalog: (catalog: HostModelCatalog) => void
  settings: AgentSettings
  onChange: (settings: AgentSettings) => void
  disabled: boolean
  ownLogins?: boolean
  /** The thread answers someone who may only ask; see `AskerModels`. */
  asks?: boolean
  children?: ReactNode
}) {
  const app = useAppSettings()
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
            onCatalog({
              app: { ...catalog.app, favoriteModels: value.favoriteModels, visibleModels: value.visibleModels },
            }),
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <AskerModels asks={asks}>
            <ModelBar settings={settings} onChange={onChange} disabled={disabled} settingsHost={hostId} />
          </AskerModels>
          {children}
        </div>
      </AppSettingsOverride>
    </HostProvider>
  )
}
