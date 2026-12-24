// The phone's own side of the optional Ramu account: sign-in by code in the browser, the backup key kept in the
// phone's secure store, approving a new host's request for that key after both screens show the same number, the
// phone's own preferences backed up sealed in a slot of their own, and asking a listed host to pair.
// Device tokens, paired hosts' credentials and drafts never go into a backup.
import * as SecureStore from 'expo-secure-store'
import type { RamuTheme } from '@ramu/shared/theme'
import { syncThemeLibrary, type SyncedLibrary } from '@ramu/shared/themeSync'
import {
  ACCOUNT_LIMITS,
  ACCOUNT_URL,
  type AccountUser,
  type BackupSlotInfo,
  type KeyRequestInfo,
  type ListedHostInfo,
} from '@ramu/shared/account'
import {
  KEY_EXCHANGE_VERSION,
  KeyApprover,
  KeyRequester,
  fromBase64,
  newBackupKey,
  open,
  recoveryKey,
  seal,
  toBase64,
  type Random,
} from '@ramu/shared/accountCrypto'
import { AccountSession, SESSION_RENEWAL, type SavedSession } from '@ramu/shared/accountSession'
import { secureRandom } from './secureRandom'
import { showError } from './toast'

const SESSION = 'ramu-account-session'
const KEY = 'ramu-account-backup-key'
const SLOT = 'ramu-account-phone-slot'
/** Set after the first backup of this phone: later changes then back up on their own. */
const AUTO = 'ramu-account-phone-backup'
/** When the account signed this phone out, until the next sign-in or a sign-out here. */
const ENDED = 'ramu-account-ended'
/** With it, set when another copy of the sign-in had renewed it. */
const ENDED_BY_COPY = 'ramu-account-ended-by-copy'
/** Who signed in, as last read, so an offline phone still shows its account. */
const USER = 'ramu-account-user'

/** What a phone backup carries: its look and its layout choices, nothing that grants access. */
export interface PhonePreferences {
  appearance: string
  textSize: string
  language: string
  /** Kept themes, and the one selected (null for Ramu Default). */
  themes: RamuTheme[]
  selectedTheme: string | null
  /** Device-only view choices kept as `pref-device:` drafts, such as the thread list's layout. */
  layout: Record<string, string>
}

/** The renewal of `SESSION`, for the token it names; anything saved for another token is of a sign-in that is over. */
const RENEWAL = 'ramu-account-renewal'

async function readSession(): Promise<SavedSession | null> {
  const token = await SecureStore.getItemAsync(SESSION)
  if (!token) return null
  const saved = await SecureStore.getItemAsync(RENEWAL)
  const renewal = saved ? (JSON.parse(saved) as { of: string; savedAt?: number; next?: string }) : null
  if (renewal?.of !== token) return { token }
  return {
    token,
    ...(renewal.savedAt ? { savedAt: renewal.savedAt } : {}),
    ...(renewal.next ? { next: renewal.next } : {}),
  }
}

/** The token goes first: stopped in between, the phone has the new one and only forgets when it was made. */
async function writeSession({ token, savedAt, next }: SavedSession) {
  if ((await SecureStore.getItemAsync(SESSION)) !== token) await SecureStore.setItemAsync(SESSION, token)
  await SecureStore.setItemAsync(RENEWAL, JSON.stringify({ of: token, savedAt, next }))
}

const listeners = new Set<() => void>()
/** Runs `listener` when this phone signs in, signs out or is signed out by the account. */
export function onAccountChanged(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const changed = () => listeners.forEach((listener) => listener())

/** When the account signed this phone out; null while signed in, or after signing out here. */
export async function accountEndedAt(): Promise<number | null> {
  return Number(await SecureStore.getItemAsync(ENDED)) || null
}

/** Whether that was because another copy of the sign-in, such as on a restored phone, had renewed it. */
export const accountEndedByCopy = async () => !!(await SecureStore.getItemAsync(ENDED_BY_COPY))

async function request(method: string, path: string, token: string | null, body?: unknown, signal?: AbortSignal) {
  return fetch(`${ACCOUNT_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  })
}

const session = new AccountSession({
  read: readSession,
  write: writeSession,
  ended: async (byCopy) => {
    if (byCopy) await SecureStore.setItemAsync(ENDED_BY_COPY, '1')
    await SecureStore.setItemAsync(ENDED, String(Date.now()))
    for (const key of [SESSION, RENEWAL, USER]) await SecureStore.deleteItemAsync(key)
    changed()
    showError('The Ramu account signed this phone out. Sign in again in Settings.', { again: true })
  },
  send: async (method, path, token, body) => {
    const given = new AbortController()
    const timer = setTimeout(() => given.abort(), SESSION_RENEWAL.requestMs)
    try {
      const response = await request(method, path, token, body, given.signal)
      // Read within the time given too, since what the answer says decides which token is kept.
      return new Response(await response.text(), { status: response.status })
    } finally {
      clearTimeout(timer)
    }
  },
  random: async (bytes) => (await secureRandom())?.(bytes) ?? null,
  warn: (message) => console.warn(message),
})

/** Renews this phone's sign-in when it is due. */
export const renewSession = () => session.renew()

async function call<T>(method: string, path: string, body?: unknown, using?: string): Promise<T> {
  const token = using ?? (await session.token())
  let response = await request(method, path, token, body)
  if (response.status === 401 && token && !using) {
    const now = await session.refused(token)
    if (now.ended) throw new Error('The Ramu account signed this phone out. Sign in again in Settings.')
    if (now.token) response = await request(method, path, now.token, body)
  }
  const parsed = (await response.json().catch(() => ({}))) as { error?: string; message?: string }
  if (response.status === 401 && token)
    throw new Error('The Ramu account did not accept this request. Try again in a moment.')
  if (!response.ok)
    throw new Error(parsed.error ?? parsed.message ?? `The account service answered ${response.status}.`)
  return parsed as T
}

const signedIn = async () => !!(await SecureStore.getItemAsync(SESSION))

/**
 * Who is signed in on this phone, or null when nobody is. Offline it is the account as last read; it throws only when
 * the phone is signed in and has never read who that is, so no answer is never taken for being signed out.
 */
export async function accountUser(): Promise<AccountUser | null> {
  if (!(await signedIn())) return null
  try {
    const user = await call<AccountUser>('GET', '/api/me')
    if (await signedIn()) await SecureStore.setItemAsync(USER, JSON.stringify(user))
    return user
  } catch (error) {
    if (!(await signedIn())) return null
    const saved = await SecureStore.getItemAsync(USER)
    if (saved) return JSON.parse(saved) as AccountUser
    throw error
  }
}

export const hasBackupKey = async () => !!(await SecureStore.getItemAsync(KEY))

/** Starts the code sign-in; `wait` resolves once the code is approved in the browser, or with false when it is not. */
export async function startSignIn(): Promise<{
  userCode: string
  url: string
  wait: () => Promise<boolean>
}> {
  const started = await call<{
    device_code: string
    user_code: string
    verification_uri: string
    verification_uri_complete?: string
    expires_in: number
    interval?: number
  }>('POST', '/api/auth/device/code', { client_id: 'ramu-phone' })
  const wait = async () => {
    const until = Date.now() + started.expires_in * 1000
    while (Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, Math.max(5, started.interval ?? 5) * 1000))
      const response = await fetch(`${ACCOUNT_URL}/api/auth/device/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          device_code: started.device_code,
          client_id: 'ramu-phone',
        }),
      }).catch(() => null)
      const body = (await response?.json().catch(() => ({}))) as { access_token?: string; error?: string }
      if (body?.access_token) {
        const token = body.access_token
        await session.change(async () => {
          await SecureStore.deleteItemAsync(USER)
          await writeSession({ token, savedAt: Date.now() })
          for (const key of [ENDED, ENDED_BY_COPY]) await SecureStore.deleteItemAsync(key)
        })
        changed()
        return true
      }
      if (body?.error && !['authorization_pending', 'slow_down'].includes(body.error)) return false
    }
    return false
  }
  return {
    userCode: started.user_code,
    url: started.verification_uri_complete ?? `${started.verification_uri}?user_code=${started.user_code}`,
    wait,
  }
}

/** Whether this phone backs its preferences up after a change: signed in, and backed up once by hand. */
export async function autoBackup(): Promise<boolean> {
  return !!(await SecureStore.getItemAsync(AUTO)) && (await signedIn())
}

/** Forgets the session here, with nothing left to say about it; resolves with what it was. */
const forgetSession = () =>
  session.change(async () => {
    // Signing out works even when what is saved cannot be read.
    const saved = await readSession().catch(() => null)
    for (const key of [SESSION, RENEWAL, USER, ENDED, ENDED_BY_COPY]) await SecureStore.deleteItemAsync(key)
    changed()
    return saved
  })

export async function signOut() {
  await SecureStore.deleteItemAsync(AUTO)
  // Forgotten here first, so a request refused meanwhile is not taken for the account ending the sign-in.
  const saved = await forgetSession()
  await SecureStore.deleteItemAsync(KEY)
  const token = saved && (await session.lastToken(saved))
  if (token) await call('POST', '/api/auth/sign-out', {}, token).catch(() => {})
}

/** Deletes the account and everything the service keeps for it, then forgets this phone's session and key. */
export async function deleteAccount() {
  await call('DELETE', '/api/me')
  await SecureStore.deleteItemAsync(AUTO)
  await forgetSession()
  await SecureStore.deleteItemAsync(KEY)
  await SecureStore.deleteItemAsync(SLOT)
}

async function backupKey(): Promise<Uint8Array | null> {
  const saved = await SecureStore.getItemAsync(KEY)
  return saved ? fromBase64(saved) : null
}

// ---- New devices asking for the key ----

const answering = new Map<string, KeyApprover>()

export async function keyRequests(): Promise<{ id: string; name: string; code: string | null }[]> {
  if (!(await backupKey())) return []
  const requests = await call<KeyRequestInfo[]>('GET', '/api/key-requests')
  return requests.flatMap((request) => {
    const exchange = answering.get(request.id)
    try {
      const code = exchange ? exchange.code(request) : null
      return [{ id: request.id, name: request.name, code }]
    } catch {
      // Changed on the way: it is turned down, and the other requests still show.
      answering.delete(request.id)
      void denyKeyRequest(request.id).catch(() => {})
      return []
    }
  })
}

export async function answerKeyRequest(id: string, random: Random) {
  const request = (await call<KeyRequestInfo[]>('GET', '/api/key-requests')).find((entry) => entry.id === id)
  if (!request) throw new Error('That request expired. Ask again from the new device.')
  const exchange = new KeyApprover(request, random)
  answering.set(id, exchange)
  await call('POST', `/api/key-requests/${id}/offer`, {
    approverKey: exchange.publicKey,
    version: KEY_EXCHANGE_VERSION,
  })
}

export async function approveKeyRequest(id: string, random: Random) {
  const exchange = answering.get(id)
  const key = await backupKey()
  if (!exchange || !key) throw new Error('Answer the request first.')
  await call('POST', `/api/key-requests/${id}/approve`, {
    envelope: toBase64(exchange.seal(key, random)),
  })
  answering.delete(id)
}

export async function denyKeyRequest(id: string) {
  await call('DELETE', `/api/key-requests/${id}`)
  answering.delete(id)
}

/** This phone asks a device that has the backup key for it; `onCode` shows the number to compare there. */
export async function requestKey(name: string, random: Random, onCode: (code: string) => void): Promise<void> {
  const exchange = new KeyRequester(random)
  const answer = await call<{ id: string; version?: number }>('POST', '/api/key-requests', {
    name: name.slice(0, 60),
    commit: exchange.commit,
    version: KEY_EXCHANGE_VERSION,
  })
  const { id } = answer
  try {
    exchange.begun(answer)
  } catch (error) {
    await call('DELETE', `/api/key-requests/${id}`).catch(() => {})
    throw error
  }
  const until = Date.now() + ACCOUNT_LIMITS.requestMs
  while (Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    const request = await call<KeyRequestInfo>('GET', `/api/key-requests/${id}`)
    if (request.approverKey && !exchange.code) {
      await call('POST', `/api/key-requests/${id}/reveal`, exchange.reveal(request.approverKey))
      onCode(exchange.show())
    }
    if (request.envelope && exchange.code) {
      await SecureStore.setItemAsync(KEY, toBase64(exchange.open(fromBase64(request.envelope))))
      return
    }
  }
  throw new Error('No device answered in ten minutes. Try again.')
}

export async function useRecoveryCode(code: string) {
  const { sealed } = await call<{ sealed: string | null }>('GET', '/api/recovery')
  if (!sealed) throw new Error('This account has no recovery copy of a backup key.')
  await SecureStore.setItemAsync(KEY, toBase64(open(recoveryKey(code), fromBase64(sealed), 'recovery').plaintext))
}

// ---- This phone's preferences ----

async function slot(random: Random): Promise<string> {
  const saved = await SecureStore.getItemAsync(SLOT)
  if (saved) return saved
  const made = Array.from(random(16), (byte) => byte.toString(16).padStart(2, '0')).join('')
  await SecureStore.setItemAsync(SLOT, made)
  return made
}

/** Seals the phone's preferences under the backup key and keeps them in the account; makes a key if there is none. */
export async function backUpPhone(preferences: PhonePreferences, name: string, random: Random) {
  let key = await backupKey()
  if (!key) {
    key = newBackupKey(random)
    await SecureStore.setItemAsync(KEY, toBase64(key))
  }
  const id = await slot(random)
  await SecureStore.setItemAsync(AUTO, '1')
  const encode = (text: string) => new TextEncoder().encode(text)
  await call('PUT', `/api/backups/${id}`, {
    kind: 'phone',
    label: toBase64(seal(key, encode(name), random, `${id}:label`)),
    ciphertext: toBase64(seal(key, encode(JSON.stringify(preferences)), random, id)),
  })
}

/** A phone backup this person's phones made, newest first, opened here. */
export async function phoneBackups(): Promise<{ slot: string; name: string; version: string; createdAt: number }[]> {
  const key = await backupKey()
  if (!key) return []
  const slots = await call<BackupSlotInfo[]>('GET', '/api/backups')
  return slots
    .filter((entry) => entry.kind === 'phone' && entry.versions.length)
    .map((entry) => {
      let name = 'A phone'
      try {
        name = new TextDecoder().decode(open(key, fromBase64(entry.label), `${entry.slot}:label`).plaintext)
      } catch {
        // Sealed under another key: listed without its name.
      }
      return { slot: entry.slot, name, version: entry.versions[0]!.id, createdAt: entry.versions[0]!.createdAt }
    })
}

export async function readPhoneBackup(slotId: string, version: string): Promise<PhonePreferences> {
  const key = await backupKey()
  if (!key) throw new Error('Get the backup key first.')
  const { ciphertext } = await call<{ ciphertext: string }>('GET', `/api/backups/${slotId}/${version}`)
  return JSON.parse(new TextDecoder().decode(open(key, fromBase64(ciphertext), slotId).plaintext)) as PhonePreferences
}

// ---- Your hosts ----

export const listedHosts = () => call<ListedHostInfo[]>('GET', '/api/hosts')

/** One pairing message to a listed host through the account; resolves with the host's answer. */
export async function relay(hostId: string, path: string, body: unknown, signal: AbortSignal) {
  const { id } = await call<{ id: string }>('POST', `/api/hosts/${hostId}/relay`, { path, body })
  const until = Date.now() + ACCOUNT_LIMITS.requestMs
  while (Date.now() < until && !signal.aborted) {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    const answer = await call<{ waiting: boolean; reply?: { status: number; body: unknown } }>(
      'GET',
      `/api/relay/${id}`,
    )
    if (!answer.waiting && answer.reply) return answer.reply
  }
  return { status: 408, body: { error: 'The host did not answer in time. Check that it is running.' } }
}

/**
 * One round of sharing this phone's kept themes through the account, sealed here with the backup key: the merged
 * library and the pictures that arrived, or null when this phone is not signed in with the key.
 */
export async function syncPhoneThemes(
  local: SyncedLibrary,
  pictures: { has: (id: string) => boolean; bytes: (id: string) => Uint8Array | null },
  random: Random,
): Promise<{ library: SyncedLibrary; arrived: Record<string, Uint8Array> } | null> {
  const key = await backupKey()
  if (!key || !(await signedIn())) return null
  return syncThemeLibrary(
    {
      list: () => call<BackupSlotInfo[]>('GET', '/api/backups'),
      get: async (slot, version) =>
        fromBase64((await call<{ ciphertext: string }>('GET', `/api/backups/${slot}/${version}`)).ciphertext),
      put: async (slot, sealed, label) => {
        await call('PUT', `/api/backups/${slot}`, {
          kind: 'host',
          label: toBase64(label),
          ciphertext: toBase64(sealed),
        })
      },
    },
    key,
    random,
    local,
    pictures,
  )
}
