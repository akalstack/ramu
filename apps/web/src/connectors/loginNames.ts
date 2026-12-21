import { useMemo } from 'react'
import type { AgentProvider } from '@ramu/shared/types'
import { AGENT_PROVIDERS, providerAccountRows, providerName } from '@ramu/shared/providers/providers'
import { useAccountLabel } from '../settings/accountNames'
import { useAccountLogins } from '../settings/Usage'
import { useHostPreferences } from './hostLogins'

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
