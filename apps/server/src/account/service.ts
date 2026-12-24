// This host's side of the optional Ramu account: sign-in by device code, settings backups sealed here before they go
// to the account or to the person's own GitHub, the recovery code, handing the backup key to a new device after both
// screens show the same number, restore, and listing this host under Your hosts so a signed-in device can ask to pair
// without a code. The account grants nothing: a person approves every device and host it relays, so neither its
// sign-in nor the service itself is a way into this host.
import { randomBytes } from 'node:crypto'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { z } from 'zod'
import {
  ACCOUNT_LIMITS,
  ACCOUNT_PROVIDERS,
  ACCOUNT_URL,
  type AccountProvider,
  type AccountSignIn,
  type AccountStatus,
  type AccountUser,
  type BackupSlotInfo,
  type KeyRequestInfo,
  type ListedHostInfo,
  type RelayMessage,
  type RestoreChoice,
} from '@ramu/shared/account'
import {
  SEALED_DEFLATE,
  SealError,
  KEY_EXCHANGE_VERSION,
  KeyApprover,
  KeyRequester,
  fromBase64,
  newBackupKey,
  newRecoveryCode,
  open,
  recoveryKey,
  seal,
  toBase64,
} from '@ramu/shared/accountCrypto'
import { AccountSession, SESSION_RENEWAL, type SavedSession } from '@ramu/shared/accountSession'
import { settingsExportSchema, type SettingsExport } from '@ramu/shared/settingsTransfer'
import {
  isThemeSyncSlot,
  pictureDataUrl,
  readLibrary,
  syncThemeLibrary,
  type SyncedLibrary,
} from '@ramu/shared/themeSync'
import { HostCredentialStore } from '../credentials/store'
import { SavedCredential } from '../workspace/forge/savedCredential'

const STATE_KEY = 'account:v1'
const random = (bytes: number) => new Uint8Array(randomBytes(bytes))
const GIST_FILE = 'ramu-settings.sealed'
const GIST_RECOVERY = 'ramu-recovery.sealed'

/** The account's linked sign-ins as the service lists them; only which provider each is matters here. */
const linkedAccountsSchema = z
  .array(z.object({ providerId: z.string().max(64), createdAt: z.union([z.string().max(64), z.number()]).optional() }))
  .max(20)

/** The known providers among the linked sign-ins, oldest first, so the one the account was made with leads. */
function linkedProviders(body: unknown): AccountProvider[] {
  const parsed = linkedAccountsSchema.safeParse(body)
  if (!parsed.success) return []
  const time = (value: string | number | undefined) => (value === undefined ? 0 : new Date(value).getTime() || 0)
  const ordered = [...parsed.data].sort((a, b) => time(a.createdAt) - time(b.createdAt))
  const known = ordered
    .map((entry) => entry.providerId)
    .filter((id): id is AccountProvider => (ACCOUNT_PROVIDERS as readonly string[]).includes(id))
  return [...new Set(known)]
}

interface State {
  user: AccountUser | null
  providers: AccountProvider[]
  /** This host's backup slot: random, so the service learns nothing from it. */
  slot: string
  account: boolean
  github: boolean
  gistId: string | null
  lastBackupAt: number | null
  error: string | null
  listedId: string | null
  /** The name the account was last told; null when listed by a version that did not keep it. */
  listedName: string | null
  /** What the account was last told this host does when asked. Older versions could tell it to connect devices. */
  trust: 'ask' | 'viewer' | 'owner'
  /** Whether hosts signed in to the same account may ask to link here for their agents. On by default. */
  hostLinks: boolean
  /** When the last backup to the person's GitHub was made, which can go on while the account's cannot. */
  githubBackupAt: number | null
  /** When the account ended this host's sign-in, until the next one; never set by signing out here. */
  endedAt: number | null
  /** Whether it ended because another copy of it had renewed it. Means nothing without `endedAt`. */
  endedByCopy: boolean
  /** The account to list this host in again once it is signed in there: it was listed when that sign-in ended. */
  relistFor: string | null
  /**
   * Whether this version knows if the host is meant to be listed. A version before it forgot that with a sign-in the
   * account ended, so the account, which keeps the listing, is asked once.
   */
  listingKnown: boolean
}

export interface AccountHost {
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
  hostName(): string
  /** This host's id, which a listed host is known by. */
  hostId: string
  /** Every portable settings group, as Export settings writes them. */
  exportSettings(): Promise<SettingsExport>
  githubToken(): Promise<string | null>
  /** A relayed pairing message, answered as the host answers a nearby device's. */
  pairing(peer: string, path: string, body: unknown): Promise<{ status: number; body: unknown }>
  changed(): void
  credentials?: HostCredentialStore
  fetch?: typeof fetch
  url?: string
}

/** A request the account service turned down, with its status, so a refusal can be told from a network failure. */
class ServiceRefusal extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

/** What signing out here leaves: nothing of the sign-in, and nothing to say about it. */
const SIGNED_OUT = {
  user: null,
  providers: [],
  listedId: null,
  endedAt: null,
  relistFor: null,
  listingKnown: true,
} satisfies Partial<State>

export class AccountService {
  private closed = false
  /** Where the sign-in is kept. `session` is the one that writes it, one change after another. */
  private readonly kept: SavedCredential<SavedSession>
  private readonly session: AccountSession
  private readonly key: SavedCredential<{ token: string }>
  private readonly fetcher: typeof fetch
  private readonly url: string
  private signing: { started: AccountSignIn; deviceCode: string; interval: number; client: string } | null = null
  private backupTimer: ReturnType<typeof setTimeout> | null = null
  private relistTimer: ReturnType<typeof setTimeout> | null = null
  private renewTimer: ReturnType<typeof setInterval> | null = null
  /** The running check loop; a new one replaces it. */
  private polling: { stop: boolean } | null = null
  /** Relayed messages being answered, so a check while one waits does not answer it twice. */
  private inFlight = new Set<string>()
  /** This host asking another device for the backup key. */
  private listingError: string | null = null
  private asking: { id: string; exchange: KeyRequester; done: boolean; error: string | null } | null = null
  /** Requests this host is answering, with its half of each exchange. */
  private answering = new Map<string, KeyApprover>()

  constructor(private readonly host: AccountHost) {
    const credentials = host.credentials ?? new HostCredentialStore()
    const get = (key: string, fallback: unknown) => host.getState(key, fallback) as never
    const set = (key: string, value: unknown) => host.setState(key, value)
    this.kept = new SavedCredential({ key: 'account-session', connectionId: 'account-session' }, get, set, credentials)
    this.key = new SavedCredential(
      { key: 'account-backup-key', connectionId: 'account-backup-key' },
      get,
      set,
      credentials,
    )
    this.fetcher = host.fetch ?? fetch
    this.url = (host.url ?? process.env.RAMU_ACCOUNT_URL ?? ACCOUNT_URL).replace(/\/$/, '')
    this.session = new AccountSession({
      read: () => this.kept.read(),
      write: (session) => this.kept.update(session),
      ended: (byCopy) => this.sessionEnded(byCopy),
      send: (method, path, token, body) => this.request(method, path, token, body, SESSION_RENEWAL.requestMs),
      random: async (bytes) => random(bytes),
      warn: (message) => console.warn(message),
    })
  }

  private state(): State {
    const saved = this.host.getState<Partial<State> | null>(STATE_KEY, null)
    const state: State = {
      user: saved?.user ?? null,
      providers: saved?.providers ?? [],
      slot: saved?.slot ?? Buffer.from(random(16)).toString('hex'),
      account: saved?.account ?? false,
      github: saved?.github ?? false,
      gistId: saved?.gistId ?? null,
      lastBackupAt: saved?.lastBackupAt ?? null,
      error: saved?.error ?? null,
      listedId: saved?.listedId ?? null,
      listedName: saved?.listedName ?? null,
      trust: saved?.trust ?? 'ask',
      hostLinks: saved?.hostLinks ?? true,
      githubBackupAt: saved?.githubBackupAt ?? null,
      endedAt: saved?.endedAt ?? null,
      endedByCopy: saved?.endedByCopy ?? false,
      relistFor: saved?.relistFor ?? null,
      listingKnown: saved?.listingKnown ?? false,
    }
    if (!saved?.slot) this.host.setState(STATE_KEY, state)
    return state
  }

  private save(patch: Partial<State>) {
    this.host.setState(STATE_KEY, { ...this.state(), ...patch })
    this.host.changed()
  }

  async status(): Promise<AccountStatus> {
    const state = this.state()
    return {
      signedIn: !!state.user,
      user: state.user,
      providers: state.user ? state.providers : [],
      endedAt: this.endedAt(),
      endedByCopy: this.endedByCopy(),
      backup: {
        account: state.account,
        github: state.github,
        lastBackupAt: state.lastBackupAt,
        githubBackupAt: state.githubBackupAt,
        error: state.error,
        hasKey: !!this.key.savedField(),
      },
      listed: !!state.listedId,
      ...(this.listingError ? { listingError: this.listingError } : {}),
      trust: 'ask',
      hostAgents: state.hostLinks,
      pendingSignIn: this.signing?.started ?? null,
    }
  }

  /** When the account signed this host out, until it is signed in again; null after signing out here. */
  endedAt(): number | null {
    const state = this.state()
    return state.user ? null : state.endedAt
  }

  /** Whether that was because a copy of the sign-in, such as on a restored or cloned computer, had renewed it. */
  endedByCopy(): boolean {
    return this.endedAt() !== null && this.state().endedByCopy
  }

  /**
   * The account session, for Ramu Link's relay, which checks it with the account service; null when signed out. Throws
   * when it cannot be read or told just now, which is not being signed out.
   */
  async bearer(): Promise<string | null> {
    return this.state().user ? this.session.token() : null
  }

  // ---- Talking to the service ----

  private async call<T>(method: string, path: string, body?: unknown, token?: string, timeoutMs = 20_000): Promise<T> {
    const bearer = token ?? (await this.session.token())
    let response = await this.request(method, path, bearer, body, timeoutMs)
    if (response.status === 401 && bearer && token === undefined) {
      const now = await this.session.refused(bearer)
      if (now.ended) throw new Error('The Ramu account signed this host out. Sign in again.')
      if (now.token) response = await this.request(method, path, now.token, body, timeoutMs)
    }
    const parsed = (await response.json().catch(() => ({}))) as { error?: string; message?: string }
    if (response.status === 401 && bearer)
      throw new ServiceRefusal(401, 'The Ramu account did not accept this request. Try again in a moment.')
    if (!response.ok)
      throw new ServiceRefusal(
        response.status,
        parsed.error ?? parsed.message ?? `The account service answered ${response.status}.`,
      )
    return parsed as T
  }

  private request(method: string, path: string, bearer: string | null, body: unknown, timeoutMs: number) {
    return this.fetcher(`${this.url}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
  }

  /** Forgets the session the account ended and keeps when, for the notice. */
  private async sessionEnded(byCopy: boolean) {
    const state = this.state()
    const removed = this.kept.remove()
    if (state.user) {
      this.stopPolling()
      this.save({
        user: null,
        providers: [],
        listedId: null,
        endedAt: Date.now(),
        endedByCopy: byCopy,
        relistFor: state.listedId ? state.user.id : state.relistFor,
        // A host that was not listed and never asked still has to ask.
        listingKnown: state.listingKnown || !!state.listedId,
      })
    }
    await removed
  }

  // ---- Sign-in ----

  /** Starts the device code sign-in: show the code, open the page; the host waits for the person to approve it. */
  async signIn(client = 'ramu-host'): Promise<AccountSignIn> {
    const started = await this.call<{
      device_code: string
      user_code: string
      verification_uri_complete?: string
      verification_uri: string
      expires_in: number
      interval?: number
    }>('POST', '/api/auth/device/code', { client_id: client }, '')
    const signIn: AccountSignIn = {
      userCode: started.user_code,
      verificationUri:
        started.verification_uri_complete ?? `${started.verification_uri}?user_code=${started.user_code}`,
      expiresAt: Date.now() + started.expires_in * 1000,
    }
    this.signing = {
      started: signIn,
      deviceCode: started.device_code,
      // As often as the account service allows, so an approval shows here within moments; 5 seconds when it does not say.
      interval: Math.max(2, started.interval ?? 5),
      client,
    }
    this.host.changed()
    void this.waitForSignIn()
    return signIn
  }

  private async waitForSignIn() {
    const pending = this.signing
    while (pending && this.signing === pending && Date.now() < pending.started.expiresAt) {
      await new Promise((resolve) => setTimeout(resolve, pending.interval * 1000))
      if (this.signing !== pending) return
      const response = await this.fetcher(`${this.url}/api/auth/device/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          device_code: pending.deviceCode,
          client_id: pending.client,
        }),
      }).catch(() => null)
      const body = (await response?.json().catch(() => ({}))) as { access_token?: string; error?: string }
      if (body?.access_token) {
        const signedIn = { token: body.access_token, savedAt: Date.now() }
        await this.session.change(() => this.kept.save(signedIn))
        // The code is spent once approved, so a failed profile read is tried again rather than leaving the sign-in
        // showing its code with nothing left to wait for.
        let profile: Awaited<ReturnType<AccountService['profile']>> | null = null
        for (let attempt = 0; attempt < 3 && !profile; attempt++) {
          if (attempt) await new Promise((resolve) => setTimeout(resolve, attempt * 1000))
          profile = await this.profile().catch(() => null)
        }
        this.signing = null
        if (profile) this.signedIn(profile)
        else {
          // Back to Sign in, which starts over, rather than a session the host cannot name.
          await this.session.change(() => this.kept.remove()).catch(() => {})
          this.save({ user: null })
        }
        return
      }
      if (body?.error && !['authorization_pending', 'slow_down'].includes(body.error)) break
    }
    if (this.signing === pending) this.signing = null
    this.host.changed()
  }

  /** Takes a finished sign-in: the notice goes, and what the ended one had here goes on, for the same account only. */
  private signedIn(profile: { user: AccountUser; providers: AccountProvider[] }) {
    const { relistFor, account } = this.state()
    this.save({ ...profile, endedAt: null, relistFor: relistFor === profile.user.id ? relistFor : null })
    void this.relist()
    if (account) void this.backupNow().catch(() => {})
  }

  /** Lists this host again when its sign-in ended while it was listed; tried again until the account answers. */
  private async relist() {
    if (this.relistTimer) clearTimeout(this.relistTimer)
    this.relistTimer = null
    const { user } = this.state()
    if (!user) return
    try {
      await this.askListing(user.id)
      if (this.state().user?.id === user.id && this.state().relistFor === user.id) await this.setListed(true)
    } catch (error) {
      // Refused outright: asked again on the next start, not every half minute.
      const refused = error instanceof ServiceRefusal && [400, 403, 404].includes(error.status)
      if (this.closed || refused) return
      this.relistTimer = setTimeout(() => void this.relist(), ACCOUNT_LIMITS.hostRetryMs)
      this.relistTimer.unref?.()
    }
  }

  /** Finds out from the account, once, whether it still lists this host, when a version before this one forgot. */
  private async askListing(userId: string) {
    const unknown = () => {
      const state = this.state()
      return state.user?.id === userId && !state.listedId && !state.listingKnown
    }
    if (!unknown()) return
    const hosts = await this.call<ListedHostInfo[]>('GET', '/api/hosts')
    // The person may have chosen, or signed out, meanwhile.
    if (!unknown()) return
    const listed = hosts.some((host) => host.hostKey === this.host.hostId)
    this.save({ listingKnown: true, ...(listed ? { relistFor: userId } : {}) })
  }

  /** Who is signed in and with which providers; a failed provider list leaves the providers unknown, not the user. */
  private async profile(): Promise<{ user: AccountUser; providers: AccountProvider[] }> {
    const [user, linked] = await Promise.all([
      this.call<AccountUser>('GET', '/api/me'),
      this.call<unknown>('GET', '/api/auth/list-accounts').catch(() => null),
    ])
    return { user, providers: linked === null ? this.state().providers : linkedProviders(linked) }
  }

  cancelSignIn() {
    this.signing = null
    this.host.changed()
  }

  /**
   * GitHub backups need no account, so while they stay on, this host keeps the key that seals them; otherwise they
   * would stay ticked and silently stop.
   */
  private async forgetKeyUnlessGithub() {
    if (!this.state().github) await this.key.remove()
  }

  /** Signs this host out: its session and, unless GitHub backups use it, its copy of the backup key go. */
  async signOut() {
    // Forgotten here first, so a request refused meanwhile is not taken for the account ending the sign-in.
    const saved = await this.session.change(async () => {
      const session = await this.kept.read().catch(() => null)
      await this.kept.remove()
      return session
    })
    await this.forgetKeyUnlessGithub()
    this.stopPolling()
    this.save({ ...SIGNED_OUT, account: false })
    const token = saved && (await this.session.lastToken(saved))
    if (token) await this.call('POST', '/api/auth/sign-out', {}, token).catch(() => {})
  }

  async deleteAccount() {
    await this.call('DELETE', '/api/me')
    await this.session.change(() => this.kept.remove())
    await this.forgetKeyUnlessGithub()
    this.stopPolling()
    this.save({ ...SIGNED_OUT, account: false, lastBackupAt: null })
  }

  // ---- Backups ----

  private async backupKey(): Promise<Uint8Array | null> {
    const saved = await this.key.read()
    return saved ? fromBase64(saved.token) : null
  }

  /**
   * Turns a destination on or off. The first time either is turned on, the host makes the backup key and a recovery
   * code, which is returned once to be kept in a password manager.
   */
  async setBackup(destinations: { account?: boolean; github?: boolean }): Promise<{ recoveryCode: string | null }> {
    const state = this.state()
    if (destinations.account && !state.user) throw new Error('Sign in to the Ramu account first.')
    if (destinations.github && !(await this.host.githubToken()))
      throw new Error('Sign in to GitHub on this host first.')
    const next = { account: destinations.account ?? state.account, github: destinations.github ?? state.github }
    const turningOn = (['account', 'github'] as const).filter((where) => destinations[where] && !state[where])
    let recoveryCode: string | null = null
    let key = await this.backupKey()
    if (!key && (next.account || next.github)) {
      // A new key would replace the recovery copy that the backups of this person's other devices open with.
      for (const where of ['account', 'github'] as const)
        if (next[where] && (await this.recoveryCopy(where)))
          throw new Error(
            'Your backups already have a key. Get it first under Restore your settings: approve on another device, or use the recovery code.',
          )
      key = newBackupKey(random)
      await this.key.save({ token: toBase64(key) })
      recoveryCode = newRecoveryCode(random)
      await this.keepRecovery(key, recoveryCode, next)
    } else if (key && turningOn.length) {
      // The recovery code already saved must open backups at the new destination too.
      const missing: ('account' | 'github')[] = []
      for (const where of turningOn) if (!(await this.recoveryCopy(where))) missing.push(where)
      if (missing.length) {
        const others = (['account', 'github'] as const).filter((where) => !missing.includes(where) && next[where])
        let copy: string | null = null
        for (const where of others) copy ??= await this.recoveryCopy(where)
        if (copy) for (const where of missing) await this.putRecovery(where, copy)
        else {
          recoveryCode = newRecoveryCode(random)
          await this.keepRecovery(key, recoveryCode, next)
        }
      }
    }
    this.save({ ...next, error: null })
    await this.backupNow().catch(() => {})
    return { recoveryCode }
  }

  /** A new recovery code; the old one stops opening the backup key. */
  async newRecoveryCode(): Promise<string> {
    const key = await this.backupKey()
    if (!key) throw new Error('Turn on backups first.')
    const code = newRecoveryCode(random)
    const state = this.state()
    await this.keepRecovery(key, code, { account: state.account, github: state.github })
    return code
  }

  private async keepRecovery(key: Uint8Array, code: string, where: { account: boolean; github: boolean }) {
    const sealed = toBase64(seal(recoveryKey(code), key, random, 'recovery'))
    if (where.account) await this.putRecovery('account', sealed)
    if (where.github) await this.putRecovery('github', sealed)
  }

  private async putRecovery(where: 'account' | 'github', sealed: string) {
    if (where === 'account' && this.state().user) await this.call('PUT', '/api/recovery', { sealed })
    if (where === 'github') await this.gist({ [GIST_RECOVERY]: sealed })
  }

  /** The sealed recovery copy of the backup key kept at a destination, if any. */
  private async recoveryCopy(where: 'account' | 'github'): Promise<string | null> {
    if (where === 'github') return (await this.findGist())?.recovery ?? null
    if (!this.state().user) return null
    return (await this.call<{ sealed: string | null }>('GET', '/api/recovery')).sealed ?? null
  }

  /** Called when a setting changes: backs up after a short delay, at most once a minute. */
  settingsChanged() {
    const state = this.state()
    if (!state.account && !state.github) return
    if (this.backupTimer) clearTimeout(this.backupTimer)
    const last = Math.max(state.lastBackupAt ?? 0, state.githubBackupAt ?? 0)
    const wait = Math.max(5_000, last + ACCOUNT_LIMITS.uploadEveryMs - Date.now())
    this.backupTimer = setTimeout(() => void this.backupNow().catch(() => {}), wait)
    this.backupTimer.unref?.()
  }

  /**
   * Backs up to each chosen destination. It counts as a backup only when every one of them has it; otherwise the reason
   * is kept, with what was still made, so a signed-out host never reports the account as up to date.
   */
  async backupNow() {
    const state = this.state()
    const key = await this.backupKey()
    if (!key || (!state.account && !state.github)) return
    try {
      const file = await this.host.exportSettings()
      const plain = deflateRawSync(Buffer.from(JSON.stringify(file)))
      const sealed = seal(key, plain, random, state.slot, SEALED_DEFLATE)
      let missing: string | null = null
      if (state.account && !state.user)
        missing = 'Not backed up to your Ramu account: this host is signed out of it. Sign in again.'
      else if (state.account) {
        const label = seal(key, new TextEncoder().encode(this.host.hostName()), random, `${state.slot}:label`)
        await this.call('PUT', `/api/backups/${state.slot}`, {
          kind: 'host',
          label: toBase64(label),
          ciphertext: toBase64(sealed),
        }).catch((error: unknown) => {
          missing = `Not backed up to your Ramu account: ${(error as Error).message}`
        })
      }
      if (state.github) {
        await this.gist({ [GIST_FILE]: `${state.slot}\n${toBase64(sealed)}` }).catch((error: unknown) => {
          throw missing ? new Error(`${missing} ${(error as Error).message}`, { cause: error }) : error
        })
        this.save({ githubBackupAt: Date.now() })
        if (missing) missing += ' Your GitHub has this backup.'
      }
      if (missing) throw new Error(missing)
      this.save({ lastBackupAt: Date.now(), error: null })
    } catch (error) {
      this.save({ error: (error as Error).message.slice(0, 300) })
      throw error
    }
  }

  /** Writes files to this person's private settings gist, making it the first time. */
  private async gist(files: Record<string, string>) {
    const token = await this.host.githubToken()
    if (!token) throw new Error('Sign in to GitHub on this host first.')
    const state = this.state()
    const body = {
      description: 'Ramu settings backup (sealed; only your devices can open it)',
      public: false,
      files: Object.fromEntries(Object.entries(files).map(([name, content]) => [name, { content }])),
    }
    const response = await this.fetcher(`https://api.github.com/gists${state.gistId ? `/${state.gistId}` : ''}`, {
      method: state.gistId ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok)
      throw new Error(`GitHub refused the backup gist (${response.status}). Check the token has the gist scope.`)
    if (!state.gistId) this.save({ gistId: ((await response.json()) as { id: string }).id })
  }

  async deleteBackups(destination: 'account' | 'github') {
    const state = this.state()
    if (destination === 'account' && state.user) await this.call('DELETE', `/api/backups/${state.slot}`)
    if (destination === 'github' && state.gistId) {
      const token = await this.host.githubToken()
      if (token)
        await this.fetcher(`https://api.github.com/gists/${state.gistId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
        })
      this.save({ gistId: null })
    }
  }

  // ---- Restore ----

  /** Backups this person's devices made, from the account and from a settings gist on their GitHub. */
  async restoreChoices(): Promise<RestoreChoice[]> {
    const key = await this.backupKey()
    if (!key) throw new Error('Get the backup key first: approve on another device, or use the recovery code.')
    const choices: RestoreChoice[] = []
    if (this.state().user)
      for (const slot of await this.call<BackupSlotInfo[]>('GET', '/api/backups')) {
        // The shared theme library lives beside the backups but is not one to restore.
        if (isThemeSyncSlot(key, slot.slot, fromBase64(slot.label))) continue
        let name = slot.kind === 'phone' ? 'A phone' : 'A host'
        try {
          name = new TextDecoder().decode(open(key, fromBase64(slot.label), `${slot.slot}:label`).plaintext)
        } catch {
          // Sealed under another key: listed by kind only.
        }
        choices.push({ source: 'account', slot: slot.slot, name, kind: slot.kind, versions: slot.versions })
      }
    const gist = await this.findGist()
    if (gist?.settings) {
      const [slot] = gist.settings.split('\n')
      choices.push({
        source: 'github',
        slot: slot!,
        name: 'Your GitHub',
        kind: 'host',
        versions: [{ id: 'latest', createdAt: gist.updatedAt, size: gist.settings.length }],
      })
    }
    return choices
  }

  /**
   * One round of syncing this device's kept themes with the account's shared library, sealed here with the backup key.
   * `have` lists the pictures the device holds and `pictures` carries those it may upload. Null when this host is not
   * signed in with a backup key, so nothing is shared.
   */
  async syncThemes(
    local: SyncedLibrary,
    have: string[],
    pictures: Record<string, string>,
  ): Promise<{ library: SyncedLibrary; arrived: Record<string, string> } | null> {
    const key = await this.backupKey()
    if (!key || !this.state().user) return null
    const owned = new Set(have)
    const { library, arrived } = await syncThemeLibrary(
      {
        list: () => this.call<BackupSlotInfo[]>('GET', '/api/backups'),
        get: async (slot, version) =>
          fromBase64((await this.call<{ ciphertext: string }>('GET', `/api/backups/${slot}/${version}`)).ciphertext),
        put: async (slot, sealed, label) => {
          await this.call('PUT', `/api/backups/${slot}`, {
            kind: 'host',
            label: toBase64(label),
            ciphertext: toBase64(sealed),
          })
        },
      },
      key,
      random,
      readLibrary(local),
      {
        has: (id) => owned.has(id),
        bytes: (id) => {
          const data = /^data:image\/[a-z+]+;base64,([A-Za-z0-9+/=]+)$/.exec(pictures[id] ?? '')
          return data ? fromBase64(data[1]!) : null
        },
      },
    )
    const urls: Record<string, string> = {}
    for (const [id, bytes] of Object.entries(arrived)) {
      const url = pictureDataUrl(bytes)
      if (url) urls[id] = url
    }
    return { library, arrived: urls }
  }

  /** The settings in one backup, opened here, for the same review as Import settings. */
  async restoreFile(choice: { source: 'account' | 'github'; slot: string; version: string }): Promise<SettingsExport> {
    const key = await this.backupKey()
    if (!key) throw new Error('Get the backup key first.')
    let sealed: Uint8Array
    if (choice.source === 'account') {
      const { ciphertext } = await this.call<{ ciphertext: string }>(
        'GET',
        `/api/backups/${choice.slot}/${choice.version}`,
      )
      sealed = fromBase64(ciphertext)
    } else {
      const gist = await this.findGist()
      if (!gist?.settings) throw new Error('No settings backup is on your GitHub.')
      sealed = fromBase64(gist.settings.split('\n')[1] ?? '')
    }
    const opened = open(key, sealed, choice.slot)
    const plain = opened.flags & SEALED_DEFLATE ? inflateRawSync(opened.plaintext) : Buffer.from(opened.plaintext)
    return settingsExportSchema.parse(JSON.parse(plain.toString('utf8')))
  }

  private async findGist(): Promise<{
    id: string
    settings: string | null
    recovery: string | null
    updatedAt: number
  } | null> {
    const token = await this.host.githubToken()
    if (!token) return null
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' }
    const list = await this.fetcher('https://api.github.com/gists?per_page=100', { headers }).then((response) =>
      response.ok
        ? (response.json() as Promise<{ id: string; updated_at: string; files: Record<string, unknown> }[]>)
        : [],
    )
    const found = list.find((gist) => GIST_FILE in gist.files || GIST_RECOVERY in gist.files)
    if (!found) return null
    const full = (await this.fetcher(`https://api.github.com/gists/${found.id}`, { headers }).then((response) =>
      response.json(),
    )) as {
      files: Record<string, { content?: string }>
    }
    if (!this.state().gistId) this.save({ gistId: found.id })
    return {
      id: found.id,
      settings: full.files[GIST_FILE]?.content ?? null,
      recovery: full.files[GIST_RECOVERY]?.content ?? null,
      updatedAt: Date.parse(found.updated_at),
    }
  }

  /** Opens the backup key with the recovery code, from the account or from the GitHub gist. */
  async useRecoveryCode(code: string, source: 'account' | 'github') {
    const sealed =
      source === 'account'
        ? (await this.call<{ sealed: string | null }>('GET', '/api/recovery')).sealed
        : (await this.findGist())?.recovery
    if (!sealed)
      throw new Error(
        source === 'account'
          ? 'This account has no recovery copy of a backup key.'
          : 'No recovery copy is on your GitHub.',
      )
    let key: Uint8Array
    try {
      key = open(recoveryKey(code), fromBase64(sealed), 'recovery').plaintext
    } catch (error) {
      throw new Error(
        error instanceof SealError
          ? 'That recovery code does not open this backup. Check it and try again.'
          : (error as Error).message,
        { cause: error },
      )
    }
    await this.key.save({ token: toBase64(key) })
    this.host.changed()
  }

  // ---- Approve on another device ----

  /** This host asks the person's other devices for the backup key. */
  async requestKey() {
    const exchange = new KeyRequester(random)
    const answer = await this.call<{ id: string; version?: number }>('POST', '/api/key-requests', {
      name: this.host.hostName().slice(0, 60),
      commit: exchange.commit,
      version: KEY_EXCHANGE_VERSION,
    })
    try {
      exchange.begun(answer)
    } catch (error) {
      await this.call('DELETE', `/api/key-requests/${answer.id}`).catch(() => {})
      throw error
    }
    const { id } = answer
    this.asking = { id, exchange, done: false, error: null }
    this.host.changed()
    void this.followRequest()
    return { id }
  }

  keyRequestState() {
    const asking = this.asking
    return asking ? { code: asking.exchange.code, done: asking.done, error: asking.error } : null
  }

  private async followRequest() {
    const asking = this.asking
    const until = Date.now() + ACCOUNT_LIMITS.requestMs
    while (asking && this.asking === asking && !asking.done && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 1_000))
      try {
        const { id, exchange } = asking
        const request = await this.call<KeyRequestInfo>('GET', `/api/key-requests/${id}`)
        if (request.approverKey && !exchange.code) {
          await this.call('POST', `/api/key-requests/${id}/reveal`, exchange.reveal(request.approverKey))
          exchange.show()
          this.host.changed()
        }
        if (request.envelope && exchange.code) {
          await this.key.save({ token: toBase64(exchange.open(fromBase64(request.envelope))) })
          asking.done = true
          this.host.changed()
        }
      } catch (error) {
        asking.error = (error as Error).message
        this.host.changed()
        return
      }
    }
  }

  /** Requests from the person's other devices this host can answer, with the number to compare once there is one. */
  async keyRequests(): Promise<{ id: string; name: string; code: string | null; expiresAt: number }[]> {
    if (!(await this.backupKey())) return []
    const requests = await this.call<KeyRequestInfo[]>('GET', '/api/key-requests')
    return requests.flatMap((request) => {
      const exchange = this.answering.get(request.id)
      try {
        const code = exchange ? exchange.code(request) : null
        return [{ id: request.id, name: request.name, code, expiresAt: request.expiresAt }]
      } catch {
        // Changed on the way: it is turned down, and the other requests still show.
        this.answering.delete(request.id)
        void this.denyKeyRequest(request.id).catch(() => {})
        return []
      }
    })
  }

  /** Begins answering a request; both screens then show the same number. */
  async answerKeyRequest(id: string) {
    const request = (await this.call<KeyRequestInfo[]>('GET', '/api/key-requests')).find((entry) => entry.id === id)
    if (!request) throw new Error('That request expired. Ask again from the new device.')
    const exchange = new KeyApprover(request, random)
    this.answering.set(id, exchange)
    await this.call('POST', `/api/key-requests/${id}/offer`, {
      approverKey: exchange.publicKey,
      version: KEY_EXCHANGE_VERSION,
    })
  }

  /** Sends the backup key, sealed to the new device, once the person saw the numbers match. */
  async approveKeyRequest(id: string) {
    const exchange = this.answering.get(id)
    const backup = await this.backupKey()
    if (!exchange || !backup) throw new Error('Start answering this request first.')
    await this.call('POST', `/api/key-requests/${id}/approve`, {
      envelope: toBase64(exchange.seal(backup, random)),
    })
    this.answering.delete(id)
  }

  async denyKeyRequest(id: string) {
    await this.call('DELETE', `/api/key-requests/${id}`)
    this.answering.delete(id)
  }

  // ---- Your hosts ----

  /**
   * List in my account: the account learns this host's name and id, and when it was last seen; never an address. The
   * account's devices can then ask to pair, and a person approves each one.
   */
  async setListed(listed: boolean) {
    const state = this.state()
    if (listed) {
      if (!state.user) throw new Error('Sign in to the Ramu account first.')
      const name = this.host.hostName().slice(0, 80)
      const { id } = await this.list(name)
      this.save({ listedId: id, listedName: name, trust: 'ask', relistFor: null, listingKnown: true })
      this.startPolling()
    } else {
      if (state.listedId) await this.call('DELETE', `/api/hosts/${state.listedId}`).catch(() => {})
      this.stopPolling()
      this.save({ listedId: null, relistFor: null, listingKnown: true })
    }
  }

  private list(name: string) {
    // Older apps read `trust` to decide what to tell the person while they connect; this host always asks.
    return this.call<{ id: string }>('PUT', '/api/hosts', { name, hostKey: this.host.hostId, trust: 'ask' })
  }

  /** Tells the account this listed host's name now. It never lists a host taken off the list meanwhile. */
  private async renameListing() {
    const name = this.host.hostName().slice(0, 80)
    const { id } = await this.list(name)
    if (this.state().listedId) this.save({ listedId: id, listedName: name, trust: 'ask' })
    else await this.call('DELETE', `/api/hosts/${id}`)
  }

  /** Turns asking by the account's other hosts on or off. Links already made are removed one by one. */
  setHostAgents(on: boolean) {
    this.save({ hostLinks: on })
  }

  /**
   * Why a relayed request from another host may not ask to link itself here for its agents, or null when it may: only
   * while listed and signed in with the setting on.
   */
  hostLinkRefusal(peer: string): string | null {
    const state = this.state()
    if (!peer.startsWith('account:') || !state.listedId || !state.user)
      return 'That host is not listed in your Ramu account.'
    if (!state.hostLinks)
      return 'That host does not let your account’s hosts ask to link. On it, turn on “Let hosts on my Ramu account ask to link” under Settings → Hosts and phones → Linked hosts, or link it from a device connected to both.'
    return null
  }

  /** Checks for relayed pairing requests while it runs, and refreshes who is signed in. */
  start() {
    this.closed = false
    // First, so the requests below wait for a renewal a stop interrupted.
    void this.session.renew()
    if (this.renewTimer) clearInterval(this.renewTimer)
    this.renewTimer = setInterval(() => void this.session.renew(), SESSION_RENEWAL.checkMs)
    this.renewTimer.unref?.()
    void this.relist()
    if (this.state().listedId && this.state().user) {
      this.startPolling()
      // Listed under another name, such as one a VPN gave this computer, or as connecting devices without asking.
      if (this.state().listedName !== this.host.hostName().slice(0, 80) || this.state().trust !== 'ask')
        void this.renameListing().catch(() => {})
    }
    // The name, picture and linked providers can change at the account; offline, the saved ones stay.
    if (this.state().user)
      void this.profile().then(
        (profile) => {
          if (this.state().user) this.save(profile)
        },
        () => {},
      )
  }

  /**
   * One loop per host: each check waits at the service until a request arrives (or `hostWaitMs` passes), so a request
   * reaches this host in a second or two; after a failure it rests `hostRetryMs`.
   */
  private startPolling() {
    this.stopPolling()
    const loop = { stop: false }
    this.polling = loop
    void (async () => {
      while (!loop.stop && this.state().listedId && this.state().user) {
        const ok = await this.checkRelay(true).then(
          () => (this.setListingError(null), true),
          (error: unknown) => {
            // Another sign-in holds this host, or the service will not have it: the person is told. A dropped
            // connection is not; the next check finds out.
            if (error instanceof ServiceRefusal && (error.status === 403 || error.status === 409))
              this.setListingError(error.message)
            return false
          },
        )
        if (!ok && !loop.stop) await new Promise((resolve) => setTimeout(resolve, ACCOUNT_LIMITS.hostRetryMs).unref?.())
      }
      if (this.polling === loop) this.polling = null
    })()
  }

  private setListingError(error: string | null) {
    if (this.listingError === error) return
    this.listingError = error
    this.host.changed()
  }

  private stopPolling() {
    this.listingError = null
    if (this.polling) this.polling.stop = true
    this.polling = null
  }

  /** Answers the waiting relayed messages; a message that holds (a pairing wait) is answered without holding the rest. */
  async checkRelay(wait = false) {
    const state = this.state()
    const listed = state.listedId
    if (!listed || !state.user) return
    const messages = await this.call<RelayMessage[]>(
      'GET',
      `/api/hosts/${listed}/messages${wait ? `?wait=1&except=${[...this.inFlight].slice(0, 20).join(',')}` : ''}`,
      undefined,
      undefined,
      ACCOUNT_LIMITS.hostWaitMs + 10_000,
    )
    const answers = messages
      .filter((message) => !this.inFlight.has(message.id))
      .map(async (message) => {
        this.inFlight.add(message.id)
        try {
          // The service only carries a listed host's messages from its own account; checked here as well.
          const reply =
            message.account === state.user!.id
              ? await this.host.pairing(`account:${message.from}`, message.path, message.body)
              : { status: 403, body: { error: 'This host is listed under another Ramu account.' } }
          await this.call('POST', `/api/hosts/${listed}/messages/${message.id}`, { reply })
        } finally {
          this.inFlight.delete(message.id)
        }
      })
    if (!wait) await Promise.all(answers)
    else for (const answer of answers) void answer.catch(() => {})
  }

  /** Hosts listed in this person's account, for **Add a host → Your hosts**. */
  async hosts(): Promise<ListedHostInfo[]> {
    if (!this.state().user) return []
    const listed = this.state().listedId
    return (await this.call<ListedHostInfo[]>('GET', '/api/hosts')).filter(
      (host) => host.id !== listed && host.hostKey !== this.host.hostId,
    )
  }

  /**
   * One pairing message from this device to a listed host, carried by the account: posted, then waited for until the
   * host answers (it is waiting at the service, so within a second or two). Used as `requestPairing`'s `post`, so the exchange is the nearby one.
   */
  async relay(
    hostId: string,
    path: string,
    body: unknown,
    signal?: AbortSignal,
  ): Promise<{ status: number; body: unknown }> {
    const { id } = await this.call<{ id: string }>('POST', `/api/hosts/${hostId}/relay`, { path, body })
    const until = Date.now() + ACCOUNT_LIMITS.requestMs
    while (Date.now() < until && !signal?.aborted) {
      await new Promise((resolve) => setTimeout(resolve, 2_000))
      const answer = await this.call<{ waiting: boolean; reply?: { status: number; body: unknown } }>(
        'GET',
        `/api/relay/${id}`,
      )
      if (!answer.waiting && answer.reply) return answer.reply
    }
    return { status: 408, body: { error: 'The host did not answer in time. Check that it is running.' } }
  }

  close() {
    this.closed = true
    if (this.renewTimer) clearInterval(this.renewTimer)
    this.stopPolling()
    if (this.relistTimer) clearTimeout(this.relistTimer)
    if (this.backupTimer) clearTimeout(this.backupTimer)
  }
}
