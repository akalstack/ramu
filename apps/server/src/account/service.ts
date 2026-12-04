// This host's side of the optional Ramu account: sign-in by device code, settings backups sealed here before they go
// to the account or to the person's own GitHub, the recovery code, handing the backup key to a new device after both
// screens show the same number, restore, and listing this host under Your hosts so a signed-in device can pair without
// a code. The account grants nothing itself: this host asks the person here, or, if they chose it here, pairs devices
// signed in to the same account straight away with the access they picked.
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
  type AccountTrust,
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
  exchangeCommit,
  exchangeKeys,
  exchangeSecrets,
  fromBase64,
  newBackupKey,
  newRecoveryCode,
  open,
  recoveryKey,
  seal,
  toBase64,
  type ExchangeKeys,
} from '@ramu/shared/accountCrypto'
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
  trust: AccountTrust
  /**
   * Devices this host paired on its own: device id to the relay's name for the asking device. Once that device is no
   * longer paired (removed here, from the CLI, or expired), the same asking device asks the person here again.
   */
  accountDevices: Record<string, string>
  /** Whether hosts signed in to the same account link themselves here for their agents without asking. On by default. */
  hostLinks: boolean
  /**
   * Host pairings made that way: device id to the relay's name for the asking host. Once one is gone, that host is
   * refused until the person here turns the setting on again.
   */
  accountHosts: Record<string, string>
}

/** The account pairings remembered; the oldest are forgotten first. */
const ACCOUNT_DEVICES_KEPT = 500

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

export class AccountService {
  private readonly session: SavedCredential<{ token: string }>
  private readonly key: SavedCredential<{ token: string }>
  private readonly fetcher: typeof fetch
  private readonly url: string
  private signing: { started: AccountSignIn; deviceCode: string; interval: number; client: string } | null = null
  private backupTimer: ReturnType<typeof setTimeout> | null = null
  /** The running check loop; a new one replaces it. */
  private polling: { stop: boolean } | null = null
  /** Relayed messages being answered, so a check while one waits does not answer it twice. */
  private inFlight = new Set<string>()
  /** This host asking another device for the backup key. */
  private asking: { id: string; keys: ExchangeKeys; code: string | null; done: boolean; error: string | null } | null =
    null
  /** Requests this host is answering, with its half of each exchange. */
  private answering = new Map<string, ExchangeKeys>()

  constructor(private readonly host: AccountHost) {
    const credentials = host.credentials ?? new HostCredentialStore()
    const get = (key: string, fallback: unknown) => host.getState(key, fallback) as never
    const set = (key: string, value: unknown) => host.setState(key, value)
    this.session = new SavedCredential(
      { key: 'account-session', connectionId: 'account-session', shown: 'token' },
      get,
      set,
      credentials,
    )
    this.key = new SavedCredential(
      { key: 'account-backup-key', connectionId: 'account-backup-key', shown: 'token' },
      get,
      set,
      credentials,
    )
    this.fetcher = host.fetch ?? fetch
    this.url = (host.url ?? process.env.RAMU_ACCOUNT_URL ?? ACCOUNT_URL).replace(/\/$/, '')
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
      trust: saved?.trust ?? 'owner',
      accountDevices: saved?.accountDevices ?? {},
      // Hosts on one account belong to one person, so their agents link without a second step unless turned off here.
      hostLinks: saved?.hostLinks ?? true,
      accountHosts: saved?.accountHosts ?? {},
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
      backup: {
        account: state.account,
        github: state.github,
        lastBackupAt: state.lastBackupAt,
        error: state.error,
        hasKey: !!this.key.savedField(),
      },
      listed: !!state.listedId,
      trust: state.trust,
      hostAgents: state.hostLinks,
      pendingSignIn: this.signing?.started ?? null,
    }
  }

  /** The account session, for Ramu Link's relay, which checks it with the account service; null when signed out. */
  async bearer(): Promise<string | null> {
    if (!this.state().user) return null
    return (await this.session.read().catch(() => null))?.token ?? null
  }

  // ---- Talking to the service ----

  private async call<T>(method: string, path: string, body?: unknown, token?: string, timeoutMs = 20_000): Promise<T> {
    const bearer = token ?? (await this.session.read())?.token
    const response = await this.fetcher(`${this.url}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const parsed = (await response.json().catch(() => ({}))) as { error?: string; message?: string }
    if (response.status === 401 && bearer) {
      await this.session.remove()
      this.save({ user: null, listedId: null })
      throw new Error('The Ramu account signed this host out. Sign in again.')
    }
    if (!response.ok)
      throw new Error(parsed.error ?? parsed.message ?? `The account service answered ${response.status}.`)
    return parsed as T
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
        await this.session.save({ token: body.access_token })
        // The code is spent once approved, so a failed profile read is tried again rather than leaving the sign-in
        // showing its code with nothing left to wait for.
        let profile: Awaited<ReturnType<AccountService['profile']>> | null = null
        for (let attempt = 0; attempt < 3 && !profile; attempt++) {
          if (attempt) await new Promise((resolve) => setTimeout(resolve, attempt * 1000))
          profile = await this.profile().catch(() => null)
        }
        this.signing = null
        if (profile) this.save(profile)
        else {
          // Back to Sign in, which starts over, rather than a session the host cannot name.
          await this.session.remove().catch(() => {})
          this.save({ user: null })
        }
        return
      }
      if (body?.error && !['authorization_pending', 'slow_down'].includes(body.error)) break
    }
    if (this.signing === pending) this.signing = null
    this.host.changed()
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
    await this.call('POST', '/api/auth/sign-out', {}).catch(() => {})
    await this.session.remove()
    await this.forgetKeyUnlessGithub()
    this.stopPolling()
    this.save({ user: null, providers: [], account: false, listedId: null })
  }

  async deleteAccount() {
    await this.call('DELETE', '/api/me')
    await this.session.remove()
    await this.forgetKeyUnlessGithub()
    this.stopPolling()
    this.save({ user: null, providers: [], account: false, listedId: null, lastBackupAt: null })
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
    const wait = Math.max(5_000, (state.lastBackupAt ?? 0) + ACCOUNT_LIMITS.uploadEveryMs - Date.now())
    this.backupTimer = setTimeout(() => void this.backupNow().catch(() => {}), wait)
    this.backupTimer.unref?.()
  }

  async backupNow() {
    const state = this.state()
    const key = await this.backupKey()
    if (!key || (!state.account && !state.github)) return
    try {
      const file = await this.host.exportSettings()
      const plain = deflateRawSync(Buffer.from(JSON.stringify(file)))
      const sealed = seal(key, plain, random, state.slot, SEALED_DEFLATE)
      if (state.account && state.user) {
        const label = seal(key, new TextEncoder().encode(this.host.hostName()), random, `${state.slot}:label`)
        await this.call('PUT', `/api/backups/${state.slot}`, {
          kind: 'host',
          label: toBase64(label),
          ciphertext: toBase64(sealed),
        })
      }
      if (state.github) await this.gist({ [GIST_FILE]: `${state.slot}\n${toBase64(sealed)}` })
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
    const keys = exchangeKeys(random)
    const { id } = await this.call<{ id: string }>('POST', '/api/key-requests', {
      name: this.host.hostName().slice(0, 60),
      commit: exchangeCommit(keys.publicKey),
    })
    this.asking = { id, keys, code: null, done: false, error: null }
    this.host.changed()
    void this.followRequest()
    return { id }
  }

  keyRequestState() {
    return this.asking ? { code: this.asking.code, done: this.asking.done, error: this.asking.error } : null
  }

  private async followRequest() {
    const asking = this.asking
    const until = Date.now() + ACCOUNT_LIMITS.requestMs
    while (asking && this.asking === asking && !asking.done && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 1_000))
      try {
        const request = await this.call<KeyRequestInfo>('GET', `/api/key-requests/${asking.id}`)
        if (request.approverKey && !request.requesterKey) {
          await this.call('POST', `/api/key-requests/${asking.id}/reveal`, { requesterKey: asking.keys.publicKey })
          asking.code = exchangeSecrets(asking.keys.secret, request.approverKey, {
            requestId: asking.id,
            commit: request.commit,
            requesterKey: asking.keys.publicKey,
            approverKey: request.approverKey,
          }).code
          this.host.changed()
        }
        if (request.envelope && request.approverKey) {
          const { key } = exchangeSecrets(asking.keys.secret, request.approverKey, {
            requestId: asking.id,
            commit: request.commit,
            requesterKey: asking.keys.publicKey,
            approverKey: request.approverKey,
          })
          const backup = open(key, fromBase64(request.envelope), `key:${asking.id}`).plaintext
          await this.key.save({ token: toBase64(backup) })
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
    return requests.map((request) => {
      const keys = this.answering.get(request.id)
      const code =
        keys && request.requesterKey
          ? exchangeSecrets(keys.secret, request.requesterKey, {
              requestId: request.id,
              commit: request.commit,
              requesterKey: request.requesterKey,
              approverKey: keys.publicKey,
            }).code
          : null
      return { id: request.id, name: request.name, code, expiresAt: request.expiresAt }
    })
  }

  /** Begins answering a request; both screens then show the same number. */
  async answerKeyRequest(id: string) {
    const keys = exchangeKeys(random)
    await this.call('POST', `/api/key-requests/${id}/offer`, { approverKey: keys.publicKey })
    this.answering.set(id, keys)
  }

  /** Sends the backup key, sealed to the new device, once the person saw the numbers match. */
  async approveKeyRequest(id: string) {
    const keys = this.answering.get(id)
    const backup = await this.backupKey()
    if (!keys || !backup) throw new Error('Start answering this request first.')
    const request = (await this.call<KeyRequestInfo[]>('GET', '/api/key-requests')).find((entry) => entry.id === id)
    if (!request?.requesterKey) throw new Error('The new device has not shown its number yet.')
    const { key } = exchangeSecrets(keys.secret, request.requesterKey, {
      requestId: id,
      commit: request.commit,
      requesterKey: request.requesterKey,
      approverKey: keys.publicKey,
    })
    await this.call('POST', `/api/key-requests/${id}/approve`, {
      envelope: toBase64(seal(key, backup, random, `key:${id}`)),
    })
    this.answering.delete(id)
  }

  async denyKeyRequest(id: string) {
    await this.call('DELETE', `/api/key-requests/${id}`)
    this.answering.delete(id)
  }

  // ---- Your hosts ----

  /**
   * List in my account: the account learns this host's name and id, what it does when the same account's devices ask,
   * and when it was last seen; never an address. `trust` is chosen here only, by the person at this host.
   */
  async setListed(listed: boolean, trust?: AccountTrust) {
    const state = this.state()
    if (listed) {
      if (!state.user) throw new Error('Sign in to the Ramu account first.')
      const next = trust ?? state.trust
      const name = this.host.hostName().slice(0, 80)
      const { id } = await this.call<{ id: string }>('PUT', '/api/hosts', {
        name,
        hostKey: this.host.hostId,
        trust: next,
      })
      this.save({ listedId: id, listedName: name, trust: next })
      this.startPolling()
    } else {
      if (state.listedId) await this.call('DELETE', `/api/hosts/${state.listedId}`).catch(() => {})
      this.stopPolling()
      this.save({ listedId: null })
    }
  }

  /** Tells the account this listed host's name now. It never lists a host taken off the list meanwhile. */
  private async renameListing() {
    const name = this.host.hostName().slice(0, 80)
    const { id } = await this.call<{ id: string }>('PUT', '/api/hosts', {
      name,
      hostKey: this.host.hostId,
      trust: this.state().trust,
    })
    if (this.state().listedId) this.save({ listedId: id, listedName: name })
    else await this.call('DELETE', `/api/hosts/${id}`)
  }

  /** What this host does when a device on the same account asks; saved, and told to the account while listed. */
  async setTrust(trust: AccountTrust) {
    if (this.state().listedId) await this.setListed(true, trust)
    else this.save({ trust })
  }

  /**
   * The access to pair a relayed request with on its own, or null to ask the person here. Only while listed and signed
   * in, and never for an asking device whose earlier pairing here is gone, so removing a device sticks.
   */
  trustFor(peer: string, stillPaired: (deviceId: string) => boolean): 'owner' | 'viewer' | null {
    const state = this.state()
    if (!peer.startsWith('account:') || !state.listedId || !state.user || state.trust === 'ask') return null
    const from = peer.slice('account:'.length)
    const removed = Object.entries(state.accountDevices).some(([id, asker]) => asker === from && !stillPaired(id))
    return removed ? null : state.trust
  }

  /**
   * Turns linking by the account's other hosts on or off. Turning it on starts afresh: a host whose earlier link was
   * removed here may link again. Turning it off leaves existing links, which are removed one by one.
   */
  setHostAgents(on: boolean) {
    this.save(on ? { hostLinks: true, accountHosts: {} } : { hostLinks: false })
  }

  /**
   * Why a relayed request from another host may not link itself here for its agents, or null when it may: only while
   * listed and signed in with the setting on, and never for a host whose earlier link here is gone, so removing it
   * sticks. The relay's account was already checked against this host's own (`checkRelay`).
   */
  hostLinkRefusal(peer: string, stillPaired: (deviceId: string) => boolean): string | null {
    const state = this.state()
    if (!peer.startsWith('account:') || !state.listedId || !state.user)
      return 'That host is not listed in your Ramu account.'
    if (!state.hostLinks)
      return 'That host does not let your account’s hosts link without asking. On it, turn on “Hosts on my Ramu account link without asking” under Settings → Hosts and phones → Linked hosts, or link it from a device connected to both.'
    const from = peer.slice('account:'.length)
    if (Object.entries(state.accountHosts).some(([id, asker]) => asker === from && !stillPaired(id)))
      return 'That host removed the earlier link for your host’s agents. To link again, turn “Hosts on my Ramu account link without asking” off and on there, or link it from a device connected to both.'
    return null
  }

  /** Remembers which asking host a host pairing made through the account belongs to. */
  hostLinked(peer: string, deviceId: string) {
    const entries = Object.entries({ ...this.state().accountHosts, [deviceId]: peer.slice('account:'.length) })
    this.save({ accountHosts: Object.fromEntries(entries.slice(-ACCOUNT_DEVICES_KEPT)) })
  }

  /** The account this host is signed in to, for telling the person here which account paired a device. */
  email(): string | null {
    return this.state().user?.email ?? null
  }

  /** Remembers which asking device a pairing this host made on its own belongs to. */
  pairedOnItsOwn(peer: string, deviceId: string) {
    const entries = Object.entries({ ...this.state().accountDevices, [deviceId]: peer.slice('account:'.length) })
    this.save({ accountDevices: Object.fromEntries(entries.slice(-ACCOUNT_DEVICES_KEPT)) })
  }

  /** Checks for relayed pairing requests while it runs, and refreshes who is signed in. */
  start() {
    if (this.state().listedId && this.state().user) {
      this.startPolling()
      // Listed under another name, such as one a VPN gave this computer: the account learns the one it has now.
      if (this.state().listedName !== this.host.hostName().slice(0, 80)) void this.renameListing().catch(() => {})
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
          () => true,
          () => false,
        )
        if (!ok && !loop.stop) await new Promise((resolve) => setTimeout(resolve, ACCOUNT_LIMITS.hostRetryMs).unref?.())
      }
      if (this.polling === loop) this.polling = null
    })()
  }

  private stopPolling() {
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
    return (await this.call<ListedHostInfo[]>('GET', '/api/hosts')).filter((host) => host.id !== listed)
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
    this.stopPolling()
    if (this.backupTimer) clearTimeout(this.backupTimer)
  }
}
