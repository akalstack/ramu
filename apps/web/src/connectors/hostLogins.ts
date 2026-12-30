import { useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { DEFAULT_APP_PREFERENCES, type AgentProvider, type AppPreferences } from '@ramu/shared/types'
import { mcpLogins } from '@ramu/shared/toolSync'
import type { McpLoginChoice } from '@ramu/shared/mcpUse'
import { ipcQueryKeyOn } from '../dataQueries'
import { ownHostId } from '../hosts'
import { invokeForQueryOn } from '../ipc'
import { useOptionalAppSettings } from '../settings/AppSettings'
import { useHost, useHostId } from '../workspace/HostProvider'

/**
 * The agent preferences of the host this part of the window shows. Logins differ between hosts, so a server turned on
 * over there takes that host's, never this computer's.
 */
export function useHostPreferences(): AppPreferences {
  const id = useHostId()
  const own = useOptionalAppSettings()?.preferences ?? DEFAULT_APP_PREFERENCES
  const remote = id !== ownHostId()
  const { data } = useQuery({
    queryKey: ipcQueryKeyOn(id, 'settings.app.get'),
    queryFn: () => invokeForQueryOn(id, 'settings.app.get'),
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
