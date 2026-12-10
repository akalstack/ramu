// The Bitbucket Cloud credentials a host uses: Atlassian API tokens with their account email, or workspace, project or
// repository access tokens, several at once (a work and a personal account). Saved in the host credential store;
// ordinary state keeps only references and each token's email.
import { serviceAccountGroup } from '@ramu/shared/forgeStatus'
import { HostCredentialStore } from '../../credentials/store'
import { SavedAccounts, type AccountPick } from './savedAccounts'

export interface BitbucketCredential {
  /** Present for an API token (Basic auth); absent for an access token (Bearer). */
  email?: string
  token: string
}

export class BitbucketCredentials extends SavedAccounts<BitbucketCredential> {
  constructor(
    getState: ConstructorParameters<typeof SavedAccounts>[1],
    setState: ConstructorParameters<typeof SavedAccounts>[2],
    credentials = new HostCredentialStore(),
  ) {
    super(
      { id: 'bitbucket', key: 'bitbucket-credential', connectionId: 'bitbucket', shown: 'email' },
      getState,
      setState,
      credentials,
    )
  }
}

let store: BitbucketCredentials | null = null

export function configureBitbucketCredentials(value: BitbucketCredentials | null): void {
  store = value
}

/**
 * The credential a call uses: the saved account `cwd`'s project identity may use, else the chosen or only saved one,
 * else `BITBUCKET_EMAIL` with `BITBUCKET_API_TOKEN`, else `BITBUCKET_ACCESS_TOKEN`. Several saved accounts with no
 * choice are ambiguous rather than a silent pick.
 */
export async function bitbucketPick(
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<AccountPick<BitbucketCredential>> {
  const saved = store
    ? await store.credential({
        group: serviceAccountGroup('bitbucket', null),
        ...(options.cwd ? { cwd: options.cwd } : {}),
      })
    : ({ kind: 'none', held: false } as const)
  if (saved.kind === 'saved') return { kind: 'found', credential: saved.value, source: 'saved', id: saved.id }
  if (saved.kind === 'ambiguous') return saved
  const env = options.env ?? process.env
  const found = (credential: BitbucketCredential) =>
    ({ kind: 'found', credential, source: 'environment', id: null }) as const
  if (env.BITBUCKET_EMAIL && env.BITBUCKET_API_TOKEN)
    return found({ email: env.BITBUCKET_EMAIL, token: env.BITBUCKET_API_TOKEN })
  if (env.BITBUCKET_ACCESS_TOKEN) return found({ token: env.BITBUCKET_ACCESS_TOKEN })
  return saved
}

/** The credential `bitbucketPick` finds, or null when there is none or several need a choice. */
export async function bitbucketCredential(
  env: NodeJS.ProcessEnv = process.env,
): Promise<(BitbucketCredential & { source: 'saved' | 'environment' }) | null> {
  const pick = await bitbucketPick({ env })
  return pick.kind === 'found' ? { ...pick.credential, source: pick.source } : null
}

/** Every Bitbucket account saved in Settings, with its credential. */
export async function savedBitbucketCredentials(): Promise<(BitbucketCredential & { id: string })[]> {
  return ((await store?.all().catch(() => [])) ?? []).map(({ id, value }) => ({ ...value, id }))
}
