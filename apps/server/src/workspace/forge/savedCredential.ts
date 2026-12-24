// A hosting credential saved for one service on this host. The secret stays in the host credential store; ordinary
// state keeps only a reference and, for a service that names one, a non-secret field Settings may show (an account
// email, an organization).
import { randomUUID } from 'node:crypto'
import { HostCredentialStore, type HostCredentialScope } from '../../credentials/store'

/** The shown field is stored under its own name, e.g. `email`. */
interface Index {
  hostId: string
  reference?: string
  [shown: string]: string | undefined
}

export class SavedCredential<T extends { token: string }> {
  private cached?: T | null
  constructor(
    /**
     * App-state key for the index, and the credential store's connection id. `shown` is kept in ordinary state in plain
     * text, so it never names the secret itself.
     */
    private readonly service: { key: string; connectionId: string; shown?: Exclude<keyof T & string, 'token'> },
    private readonly getState: (key: string, fallback: Index | null) => Index | null,
    private readonly setState: (key: string, value: Index) => void,
    private readonly credentials = new HostCredentialStore(),
  ) {}

  private index(): Index {
    const index = this.getState(this.service.key, null)
    if (index?.hostId) return index
    const created = { hostId: randomUUID() }
    this.setState(this.service.key, created)
    return created
  }

  private scope(index: Index): HostCredentialScope {
    return { hostId: index.hostId, integration: 'forge', connectionId: this.service.connectionId, accountId: 'host' }
  }

  /** Whether one is saved, with its shown field, without reading the secret. */
  savedField(): { shown: string | null } | null {
    const index = this.index()
    const { shown } = this.service
    return index.reference ? { shown: (shown && index[shown]) ?? null } : null
  }

  async read(): Promise<T | null> {
    if (this.cached !== undefined) return this.cached
    const index = this.index()
    if (!index.reference) return (this.cached = null)
    const value = JSON.parse(await this.credentials.read(this.scope(index), index.reference)) as T
    // Saved, replaced or removed while this read waited: that is the newer word.
    return this.cached !== undefined ? this.cached : (this.cached = value)
  }

  async save(value: T): Promise<void> {
    const index = this.index()
    const reference = await this.credentials.put(this.scope(index), JSON.stringify(value))
    const field = this.service.shown
    const shown = field && value[field]
    this.setState(this.service.key, {
      hostId: index.hostId,
      reference,
      ...(field && typeof shown === 'string' && shown ? { [field]: shown } : {}),
    })
    this.cached = value
    if (index.reference) await this.credentials.remove(this.scope(index), index.reference).catch(() => {})
  }

  /**
   * Replaces the saved value in place and resolves once the store has it. Ordinary state does not change, so a crash
   * or power loss cannot leave it pointing at another value.
   */
  async update(value: T): Promise<void> {
    const index = this.index()
    if (!index.reference) throw new Error('There is no saved credential to replace.')
    await this.credentials.update(this.scope(index), index.reference, JSON.stringify(value))
    this.cached = value
  }

  async remove(): Promise<void> {
    const index = this.index()
    this.setState(this.service.key, { hostId: index.hostId })
    this.cached = null
    if (index.reference) await this.credentials.remove(this.scope(index), index.reference).catch(() => {})
  }
}
