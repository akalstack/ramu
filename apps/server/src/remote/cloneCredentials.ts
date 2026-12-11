import { parseForgeRemote } from '@ramu/shared/forgeRemote'
import type { ForgeAccountStore } from '../workspace/forgeAccounts'
import { savedGitlabCredential } from '../workspace/forge/gitlabCredentials'
import { azureCredential } from '../workspace/forge/azureCredentials'
import type { CloneTransports } from './hostFolders'
import { httpsAuthEnvironment, type CloneTransport } from './cloneTransport'

const TRANSPORTS_KEY = 'clone-transports'

/**
 * The host's side of a clone's fallback: the token of the account Ramu is signed in with for that server (GitHub,
 * GitLab, Azure DevOps), and the transport that last worked per server, kept in the host's app state. Without a saved
 * token the host's own credential helpers answer, as they would for a clone typed in a terminal.
 */
export function hostCloneTransports(
  state: {
    get: <T>(key: string, fallback: T) => T
    set: (key: string, value: unknown) => void
  },
  forgeAccounts: () => ForgeAccountStore | null,
): CloneTransports {
  const saved = () => state.get<Record<string, CloneTransport>>(TRANSPORTS_KEY, {})
  return {
    remembered: (server) => {
      const value = saved()[server]
      return value === 'ssh' || value === 'https' ? value : undefined
    },
    remember: (server, transport) => {
      const current = saved()
      if (current[server] !== transport) state.set(TRANSPORTS_KEY, { ...current, [server]: transport })
    },
    httpsCredentials: async (url) => {
      const remote = parseForgeRemote(url)
      if (!remote) return null
      if (remote.origin === 'dev.azure.com' || remote.origin.endsWith('.visualstudio.com')) {
        const azure = await azureCredential().catch(() => null)
        return azure ? httpsAuthEnvironment(url, 'pat', azure.token) : null
      }
      const gitlab = await savedGitlabCredential(remote.origin).catch(() => null)
      if (gitlab?.kind === 'saved') return httpsAuthEnvironment(url, 'oauth2', gitlab.value.token)
      const github = await forgeAccounts()
        ?.resolve(remote.origin, remote.owner, remote.repo)
        .catch(() => null)
      if (github?.kind === 'saved' && github.token) return httpsAuthEnvironment(url, 'x-access-token', github.token)
      return null
    },
  }
}
