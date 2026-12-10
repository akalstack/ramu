// GitLab tokens saved in Settings, for hosts without `glab` or for a second account beside it: several per server (a
// work and a personal account). Saved in the host credential store; ordinary state keeps only references and each
// token's server.
import { serviceAccountGroup } from '@ramu/shared/forgeStatus'
import { HostCredentialStore } from '../../credentials/store'
import { SavedAccounts, type SavedChoice } from './savedAccounts'

export interface GitlabCredential {
  /** `gitlab.com` or a self-managed server, as `host[:port]`. */
  origin: string
  token: string
}

export class GitlabCredentials extends SavedAccounts<GitlabCredential> {
  constructor(
    getState: ConstructorParameters<typeof SavedAccounts>[1],
    setState: ConstructorParameters<typeof SavedAccounts>[2],
    credentials = new HostCredentialStore(),
  ) {
    super(
      { id: 'gitlab', key: 'gitlab-credential', connectionId: 'gitlab', shown: 'origin' },
      getState,
      setState,
      credentials,
    )
  }
}

let store: GitlabCredentials | null = null

export function configureGitlabCredentials(value: GitlabCredentials | null): void {
  store = value
}

/** The saved account a call on `origin` uses, picked by `cwd`'s project identity when the call is for a checkout. */
export async function savedGitlabCredential(
  origin: string,
  cwd?: string,
): Promise<{ kind: 'saved'; id: string; value: GitlabCredential } | Exclude<SavedChoice, { kind: 'saved' }>> {
  if (!store) return { kind: 'none', held: false }
  return store.credential({ group: serviceAccountGroup('gitlab', origin), ...(cwd ? { cwd } : {}) })
}

/** Every GitLab account saved in Settings, with its token. */
export async function savedGitlabCredentials(): Promise<(GitlabCredential & { id: string })[]> {
  return ((await store?.all().catch(() => [])) ?? []).map(({ id, value }) => ({ ...value, id }))
}
