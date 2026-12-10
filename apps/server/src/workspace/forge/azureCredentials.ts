// The Azure DevOps personal access tokens a host uses, each with the organization it was saved for, several at once (a
// work and a personal account). Saved in the host credential store; ordinary state keeps only references and each
// token's organization.
import { serviceAccountGroup } from '@ramu/shared/forgeStatus'
import { HostCredentialStore } from '../../credentials/store'
import { SavedAccounts, type AccountPick } from './savedAccounts'

export interface AzureCredential {
  token: string
  /** Where repositories are browsed and created; a checkout's own remote names its organization. */
  organization?: string
}

export class AzureCredentials extends SavedAccounts<AzureCredential> {
  constructor(
    getState: ConstructorParameters<typeof SavedAccounts>[1],
    setState: ConstructorParameters<typeof SavedAccounts>[2],
    credentials = new HostCredentialStore(),
  ) {
    super(
      {
        id: 'azure',
        key: 'azure-credential',
        connectionId: 'azure',
        shown: 'organization',
        // A token may be made for all accessible organizations, so one saved for another organization may still work.
        reachesAll: true,
      },
      getState,
      setState,
      credentials,
    )
  }
}

let store: AzureCredentials | null = null

export function configureAzureCredentials(value: AzureCredentials | null): void {
  store = value
}

/**
 * The token a call uses: among the saved ones for `organization` (any saved one when none is for it), the one `cwd`'s
 * project identity may use, else the chosen or only one; else `AZURE_DEVOPS_EXT_PAT` (the Azure CLI's) with
 * `AZURE_DEVOPS_ORG`. Several saved accounts with no choice are ambiguous rather than a silent pick.
 */
export async function azurePick(
  options: { organization?: string; cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<AccountPick<AzureCredential>> {
  const saved = store
    ? await store.credential({
        ...(options.organization ? { group: serviceAccountGroup('azure', options.organization) } : {}),
        ...(options.cwd ? { cwd: options.cwd } : {}),
      })
    : ({ kind: 'none', held: false } as const)
  if (saved.kind === 'saved') return { kind: 'found', credential: saved.value, source: 'saved', id: saved.id }
  if (saved.kind === 'ambiguous') return saved
  const env = options.env ?? process.env
  if (env.AZURE_DEVOPS_EXT_PAT)
    return {
      kind: 'found',
      credential: {
        token: env.AZURE_DEVOPS_EXT_PAT,
        ...(env.AZURE_DEVOPS_ORG ? { organization: env.AZURE_DEVOPS_ORG } : {}),
      },
      source: 'environment',
      id: null,
    }
  return saved
}

/** The token `azurePick` finds, or null when there is none or several need a choice. */
export async function azureCredential(
  env: NodeJS.ProcessEnv = process.env,
): Promise<(AzureCredential & { source: 'saved' | 'environment' }) | null> {
  const pick = await azurePick({ env })
  return pick.kind === 'found' ? { ...pick.credential, source: pick.source } : null
}

/** Every Azure DevOps account saved in Settings, with its token. */
export async function savedAzureCredentials(): Promise<(AzureCredential & { id: string })[]> {
  return ((await store?.all().catch(() => [])) ?? []).map(({ id, value }) => ({ ...value, id }))
}
