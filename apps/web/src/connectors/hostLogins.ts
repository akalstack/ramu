import { useCallback, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { DEFAULT_APP_PREFERENCES, type AgentProvider, type AppPreferences } from '@ramu/shared/types'
import { mcpLogins } from '@ramu/shared/toolSync'
import { AGENT_PROVIDERS, providerAccountRows, providerName } from '@ramu/shared/providers/providers'
import type { McpLoginChoice } from '@ramu/shared/mcpUse'
import { useAccountLabel } from '../settings/accountNames'
import { useAccountLogins } from '../settings/Usage'
import { ipcQueryKeyOn } from '../dataQueries'
import { ownHostId } from '../hosts'
import { useOptionalAppSettings } from '../settings/AppSettings'
import { useHost } from '../workspace/HostProvider'

/**
 * The agent preferences of the host this part of the window shows. Logins differ between hosts, so a server turned on
 * over there takes that host's, never this computer's.
 */
export function useHostPreferences(): AppPreferences {
  const { id, invoke } = useHost()
  const own = useOptionalAppSettings()?.preferences ?? DEFAULT_APP_PREFERENCES
  const remote = id !== ownHostId()
  const { data } = useQuery({
    queryKey: ipcQueryKeyOn(id, 'settings.app.get'),
    queryFn: () => invoke('settings.app.get'),
    enabled: remote,
  })
  return remote ? { ...DEFAULT_APP_PREFERENCES, ...data } : own
}

/** Every signed-in login, on the shown host, of each agent a server is offered to; read when it is turned on. */
export function useHostLogins() {
  const { id, invoke } = useHost()
  const own = useOptionalAppSettings()?.preferences ?? DEFAULT_APP_PREFERENCES
  return useCallback(
    async (connection: { providers: AgentProvider[]; logins?: McpLoginChoice }) =>
      mcpLogins(
        id === ownHostId() ? own : { ...DEFAULT_APP_PREFERENCES, ...(await invoke('settings.app.get')) },
        connection,
      ),
    [id, invoke, own],
  )
}

/** The logins a person can choose between, named as every login picker names them; agents with one login are left out. */
export type LoginNames = Partial<Record<AgentProvider, { id: string; name: string }[]>>

export function useLoginNames(): LoginNames {
  const config = useHostPreferences().providerBinaries
  const several = useMemo(
    () => AGENT_PROVIDERS.filter((provider) => providerAccountRows(config, provider).length > 1),
    [config],
  )
  const signedIn = useAccountLogins(several.length > 0)
  const label = useAccountLabel('picker')
  return Object.fromEntries(
    several.map((provider) => [
      provider,
      providerAccountRows(config, provider).map((id) => ({
        id,
        name: label(provider, id, signedIn[provider]?.[id], config) ?? providerName(provider),
      })),
    ]),
  )
}
