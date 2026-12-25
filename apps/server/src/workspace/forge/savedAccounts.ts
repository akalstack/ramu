// Hosting accounts saved on this host for GitLab, Bitbucket Cloud and Azure DevOps, several per service (a work and a
// personal account). Secrets stay in the host credential store; ordinary state keeps opaque references and the one
// non-secret field Settings shows (a server, an account email, an organization).
import { randomUUID } from 'node:crypto'
import { serviceAccountGroup } from '@ramu/shared/forgeStatus'
import { accountKey } from '@ramu/shared/identities'
import type { ForgeServiceAccount, ForgeTokenService } from '@ramu/shared/types'
import { HostCredentialStore, type HostCredentialScope } from '../../credentials/store'

interface StoredAccount {
  id: string
  /** The credential store's connection id. The account carried over from a single saved credential keeps the service's. */
  slot: string
  reference: string
  /** The shown field: a server, an account email or an organization. */
  name: string | null
  login: string | null
}

interface Index {
  hostId: string
  accounts: StoredAccount[]
  /** Per group (see `group`): the account used there when several are saved and no identity decides. */
  selected: Record<string, string>
}

const MAX_ACCOUNTS = 20

/** Which saved account a call uses. `held` means accounts are saved there but all belong to other identities. */
export type SavedChoice =
  { kind: 'saved'; id: string } | { kind: 'none'; held: boolean } | { kind: 'ambiguous'; count: number }

/** A saved account or a credential from the environment, or why neither can be used. */
export type AccountPick<C> =
  | { kind: 'found'; credential: C; source: 'saved' | 'environment'; id: string | null }
  | Exclude<SavedChoice, { kind: 'saved' }>

/** Why a call has no account to use when accounts are saved: several need a choice, or all are other identities'. */
export function unpickedText(service: string, place: string, pick: Exclude<SavedChoice, { kind: 'saved' }>): string {
  return pick.kind === 'ambiguous'
    ? `Several ${service} accounts are saved for ${place}. Put each in its identity, or choose the one to use by default, in Settings → Git.`
    : `The ${service} accounts saved for ${place} belong to other identities. Put one in this repository’s identity, or share one with every identity, in Settings → Git.`
}

export class SavedAccounts<T extends { token: string }> {
  private readonly cache = new Map<string, T>()

  /**
   * The account keys a checkout's project identity may use, its own first (see `accountsFor`), or null when identities
   * do not decide there. Wired to the identity service, so a work repository uses the work account without a choice.
   */
  forIdentity: (cwd: string, keys: string[]) => string[] | null = () => null

  constructor(
    private readonly service: {
      id: ForgeTokenService
      /** App-state key for the index; it held the single saved credential of earlier versions too. */
      key: string
      /** The credential store's connection id of that single credential. */
      connectionId: string
      shown: keyof T & string
      /** A token that may reach every group, so a group with no account of its own may use any. */
      reachesAll?: boolean
    },
    private readonly getState: (key: string, fallback: unknown) => unknown,
    private readonly setState: (key: string, value: Index) => void,
    private readonly credentials = new HostCredentialStore(),
  ) {}

  /** Accounts in one group compete for a call there; see `serviceAccountGroup`. */
  private group(name: string | null): string {
    return serviceAccountGroup(this.service.id, name)
  }

  /** The index, after moving a single credential saved by an earlier version into the first account in place. */
  private index(): Index {
    const raw = this.getState(this.service.key, null)
    const stored = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
    const hostId = typeof stored?.hostId === 'string' && stored.hostId ? stored.hostId : null
    if (hostId && Array.isArray(stored?.accounts))
      return {
        hostId,
        accounts: stored.accounts as StoredAccount[],
        selected: (stored.selected as Record<string, string> | undefined) ?? {},
      }
    const created: Index = { hostId: hostId ?? randomUUID(), accounts: [], selected: {} }
    if (hostId && typeof stored?.reference === 'string') {
      const shown = stored[this.service.shown]
      const name = typeof shown === 'string' && shown ? shown : null
      // Same credential store entry, so the secret is neither read nor copied to move it.
      const account = {
        id: randomUUID(),
        slot: this.service.connectionId,
        reference: stored.reference,
        name,
        login: null,
      }
      created.accounts.push(account)
      created.selected[this.group(name)] = account.id
    }
    this.setState(this.service.key, created)
    return created
  }

  private scope(index: Index, account: Pick<StoredAccount, 'slot'>): HostCredentialScope {
    return { hostId: index.hostId, integration: 'forge', connectionId: account.slot, accountId: 'host' }
  }

  /** The identity key of a saved account, `forge:<service>:<id>`. */
  keyOf(id: string): string {
    return accountKey('forge', this.service.id, id)
  }

  /** Every saved account, first saved first, without reading any secret. */
  list(): ForgeServiceAccount[] {
    const index = this.index()
    return index.accounts.map((account) => ({
      id: account.id,
      name: account.name,
      login: account.login,
      selected: index.selected[this.group(account.name)] === account.id,
      state: 'unchecked',
    }))
  }

  async read(id: string): Promise<T | null> {
    const cached = this.cache.get(id)
    if (cached) return cached
    const index = this.index()
    const account = index.accounts.find((entry) => entry.id === id)
    if (!account) return null
    const value = JSON.parse(await this.credentials.read(this.scope(index, account), account.reference)) as T
    this.cache.set(id, value)
    return value
  }

  /**
   * Saves a checked credential: a new account, or the one `replace` names (`first` for the single-account calls of
   * earlier clients). Saving the same account again replaces its token instead of adding a second. Returns its id.
   */
  async save(value: T, login: string | null, replace?: string): Promise<string> {
    const before = this.index()
    const shown = value[this.service.shown]
    const name = typeof shown === 'string' && shown ? shown : null
    const group = this.group(name)
    const target =
      replace === 'first'
        ? before.accounts[0]
        : replace
          ? before.accounts.find((account) => account.id === replace)
          : login
            ? before.accounts.find((account) => this.group(account.name) === group && account.login === login)
            : undefined
    if (replace && replace !== 'first' && !target) throw new Error('That account is no longer saved.')
    if (replace && replace !== 'first' && target && this.group(target.name) !== group)
      throw new Error('A token is bound to its server or organization. Add the other one as another account.')
    if (!target && before.accounts.length >= MAX_ACCOUNTS)
      throw new Error(`Remove an account first: at most ${MAX_ACCOUNTS} can be saved.`)
    const id = target?.id ?? randomUUID()
    const slot = target?.slot ?? `${this.service.connectionId}:${id}`
    const reference = await this.credentials.put(this.scope(before, { slot }), JSON.stringify(value))
    // Re-read: the credential write awaited, and other changes may have landed meanwhile.
    const next = this.index()
    const stored: StoredAccount = { id, slot, reference, name, login }
    const accounts = next.accounts.some((account) => account.id === id)
      ? next.accounts.map((account) => (account.id === id ? stored : account))
      : [...next.accounts, stored]
    // An account moved to another server or organization stops being chosen in the one it left.
    const selected = Object.fromEntries(
      Object.entries(next.selected).filter(([key, chosen]) => chosen !== id || key === group),
    )
    if (!selected[group]) selected[group] = id
    this.setState(this.service.key, { ...next, accounts, selected })
    this.cache.set(id, value)
    if (target) await this.credentials.remove(this.scope(next, target), target.reference).catch(() => {})
    return id
  }

  /** Records who a saved credential belongs to after a check, for the names Settings and identities show. */
  recordLogin(id: string, login: string): void {
    const index = this.index()
    if (!index.accounts.some((account) => account.id === id && account.login !== login)) return
    this.setState(this.service.key, {
      ...index,
      accounts: index.accounts.map((account) => (account.id === id ? { ...account, login } : account)),
    })
  }

  /** Chooses the account its group uses when several are saved there and no identity decides. */
  select(id: string): void {
    const index = this.index()
    const account = index.accounts.find((entry) => entry.id === id)
    if (!account) throw new Error('That account is no longer saved.')
    this.setState(this.service.key, {
      ...index,
      selected: { ...index.selected, [this.group(account.name)]: id },
    })
  }

  /** Removes one saved account (`first` for the single-account calls of earlier clients) and its token. */
  async remove(id: string): Promise<void> {
    const index = this.index()
    const account = id === 'first' ? index.accounts[0] : index.accounts.find((entry) => entry.id === id)
    if (!account) return
    // The reference is dropped first, so a locked store never leaves an account that looks usable.
    this.setState(this.service.key, {
      ...index,
      accounts: index.accounts.filter((entry) => entry.id !== account.id),
      selected: Object.fromEntries(Object.entries(index.selected).filter(([, chosen]) => chosen !== account.id)),
    })
    this.cache.delete(account.id)
    await this.credentials.remove(this.scope(index, account), account.reference).catch(() => {})
  }

  /**
   * The account a call uses: among those of its group (every account outside a checkout), the ones the checkout's
   * project identity may use; then the group's chosen account, else the only one. Several with no choice are
   * ambiguous, never a silent pick.
   */
  choose(scope: { group?: string; cwd?: string } = {}): SavedChoice {
    const index = this.index()
    let usable = index.accounts
    if (scope.group !== undefined) {
      usable = usable.filter((account) => this.group(account.name) === scope.group)
      if (!usable.length && this.service.reachesAll) usable = index.accounts
    }
    if (!usable.length) return { kind: 'none', held: false }
    const allowed = scope.cwd
      ? this.forIdentity(
          scope.cwd,
          usable.map((account) => this.keyOf(account.id)),
        )
      : null
    const candidates = allowed ? usable.filter((account) => allowed.includes(this.keyOf(account.id))) : usable
    if (!candidates.length) return { kind: 'none', held: true }
    if (candidates.length === 1) return { kind: 'saved', id: candidates[0]!.id }
    const chosen = candidates.filter((account) => index.selected[this.group(account.name)] === account.id)
    if (chosen.length === 1) return { kind: 'saved', id: chosen[0]!.id }
    return { kind: 'ambiguous', count: candidates.length }
  }

  /** `choose` with the chosen account's credential. A credential that cannot be read counts as none saved. */
  async credential(
    scope: { group?: string; cwd?: string } = {},
  ): Promise<{ kind: 'saved'; id: string; value: T } | Exclude<SavedChoice, { kind: 'saved' }>> {
    const choice = this.choose(scope)
    if (choice.kind !== 'saved') return choice
    const value = await this.read(choice.id).catch(() => null)
    return value ? { kind: 'saved', id: choice.id, value } : { kind: 'none', held: false }
  }

  /** Every saved account with its credential, for searches across all of them; unreadable ones are left out. */
  async all(): Promise<{ id: string; value: T }[]> {
    const read = await Promise.all(
      this.index().accounts.map(async (account) => {
        const value = await this.read(account.id).catch(() => null)
        return value ? [{ id: account.id, value }] : []
      }),
    )
    return read.flat()
  }
}
