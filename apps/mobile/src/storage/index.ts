import { Platform } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import { Directory, File, Paths } from 'expo-file-system'
import { readLocalCommit, localCommitWriter, type LocalCommitStorage } from './localCommit'
import { threadCopies } from './threadCopies'
import { readSavedPage, type SavedPage } from '../runtime/threadPages'

const key = 'ramu.mobile.v1'
const preferenceKey = 'ramu.mobile.appearance'
const commits: LocalCommitStorage = {
  read: (slot) => {
    const file = new File(Paths.document, `${key}.${slot}.json`)
    return file.exists ? file.textSync() : null
  },
  write: (slot, text) => new File(Paths.document, `${key}.${slot}.json`).writeSync(text),
}
const threadFolder = () => new Directory(Paths.document, `${key}.threads`)
let copyCount = 0
const copies = threadCopies(
  {
    read: (name) => {
      const file = new File(threadFolder(), name)
      return file.exists ? file.textSync() : null
    },
    write: async (name, text) => {
      threadFolder().create({ intermediates: true, idempotent: true })
      await new File(threadFolder(), name).write(text)
    },
    remove: (name) => new File(threadFolder(), name).delete(),
    list: () =>
      threadFolder().exists
        ? threadFolder()
            .list()
            .map((entry) => entry.name)
        : [],
  },
  () => `${Date.now().toString(36)}-${(copyCount++).toString(36)}.json`,
)
export function readAppearance(): 'system' | 'light' | 'dark' {
  try {
    const value =
      Platform.OS === 'web' ? localStorage.getItem(preferenceKey) : new File(Paths.document, preferenceKey).textSync()
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}
export function saveAppearance(value: string) {
  if (Platform.OS === 'web') localStorage.setItem(preferenceKey, value)
  else new File(Paths.document, preferenceKey).writeSync(value)
}
const textSizeKey = 'ramu-text-size'
export type TextSize = 'default' | 'large' | 'larger'
/** The interface text size chosen on this phone; absent means the OS setting alone decides. */
export function readTextSize(): TextSize {
  try {
    const value =
      Platform.OS === 'web' ? localStorage.getItem(textSizeKey) : new File(Paths.document, textSizeKey).textSync()
    return value === 'large' || value === 'larger' ? value : 'default'
  } catch {
    return 'default'
  }
}
export function saveTextSize(value: TextSize) {
  if (Platform.OS === 'web') localStorage.setItem(textSizeKey, value)
  else new File(Paths.document, textSizeKey).writeSync(value)
}
const themeLibraryKey = 'ramu-theme-library'
const themeSelectedKey = 'ramu-theme-selected'
const readSmall = (name: string): string | null => {
  try {
    return Platform.OS === 'web' ? localStorage.getItem(name) : new File(Paths.document, name).textSync()
  } catch {
    return null
  }
}
const writeSmall = (name: string, value: string) => {
  if (Platform.OS === 'web') localStorage.setItem(name, value)
  else new File(Paths.document, name).writeSync(value)
}
const draftsKey = 'ramu.mobile.drafts'
/**
 * Composer drafts in their own small file. They change with every keystroke, so saving them with the profile (which
 * holds every transcript) would block typing and taps while it serializes. Null when none were saved here yet.
 */
export function readDrafts(): Record<string, string> | null {
  try {
    const text = readSmall(draftsKey)
    if (!text) return null
    const value = JSON.parse(text) as unknown
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    return Object.fromEntries(
      Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    )
  } catch {
    return null
  }
}
export function writeDrafts(drafts: Record<string, string>) {
  writeSmall(draftsKey, JSON.stringify(drafts))
}
const outboxKey = 'ramu.mobile.outbox'
/**
 * Waiting messages in their own small file, so sending one never rewrites the profile (every transcript). Null when it
 * was never saved or cannot be read; the profile's older copy is used then, and the send journal keeps it safe.
 */
export function readOutbox<T>(): T[] | null {
  try {
    const value: unknown = JSON.parse(readSmall(outboxKey) ?? 'null')
    return Array.isArray(value) ? (value as T[]) : null
  } catch {
    return null
  }
}
export function writeOutbox(outbox: readonly unknown[]) {
  writeSmall(outboxKey, JSON.stringify(outbox))
}
const sendingKey = 'ramu.mobile.sending'
/** Outbox ids handed to the network but not yet recorded in the saved profile; see `sendJournal.ts`. */
export function readSendJournal(): string[] {
  try {
    const value = JSON.parse(readSmall(sendingKey) ?? '[]')
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}
export function writeSendJournal(ids: readonly string[]) {
  writeSmall(sendingKey, JSON.stringify(ids))
}
/** Themes kept on this phone, as stored text; callers validate each document before use. */
export const readThemeLibraryText = () => readSmall(themeLibraryKey)
export const saveThemeLibraryText = (text: string) => writeSmall(themeLibraryKey, text)
/** When each kept theme was last kept or renamed, which were removed, and which pictures are synced. */
export const readThemeSyncText = () => readSmall('ramu-theme-sync')
export const saveThemeSyncText = (text: string) => writeSmall('ramu-theme-sync', text)
/** The kept theme this phone shows; empty means Ramu Default. */
export const readSelectedThemeId = () => readSmall(themeSelectedKey) ?? ''
export const saveSelectedThemeId = (id: string) => writeSmall(themeSelectedKey, id)
/** What another tab of this browser changed: a token it renewed or removed, and the profile it saved. */
export interface OtherTabChanges {
  token(id: string, token: string | null): void
  profile(text: string): void
}
/** An app has one window and hears nothing. */
export function onOtherTab(changes: OtherTabChanges): () => void {
  if (Platform.OS !== 'web') return () => {}
  const changed = (event: StorageEvent) => {
    if (event.key === key && event.newValue) changes.profile(event.newValue)
    else if (event.key?.startsWith(TOKEN)) changes.token(event.key.slice(TOKEN.length), event.newValue)
  }
  window.addEventListener('storage', changed)
  return () => window.removeEventListener('storage', changed)
}
/** Runs `work` while no other tab of this browser runs work of the same name. An app has no other tab. */
export async function oneTabAtATime<T>(name: string, work: () => Promise<T>): Promise<T> {
  if (Platform.OS !== 'web' || !navigator.locks) return work()
  return (await navigator.locks.request(name, work)) as T
}
/** Serialize writes so a slower save cannot overwrite a newer draft or computer list. */
export function readLocal<T>(fallback: T): T {
  try {
    if (Platform.OS !== 'web') {
      const committed = readLocalCommit(commits)
      if (!committed) return fallback
      const chats = Array.isArray(committed.chats) ? copies.restore(committed.chats) : committed.chats
      return { ...fallback, ...committed, ...(chats ? { chats } : {}) }
    }
    const text = localStorage.getItem(key)
    return text ? { ...fallback, ...JSON.parse(text) } : fallback
  } catch {
    return fallback
  }
}
let pendingWrite: Promise<void> = Promise.resolve()
const profileFile = (slot: 0 | 1) => new File(Paths.document, `${key}.${slot}.json`)
const commitProfile = localCommitWriter({
  read: async (slot) => {
    const file = profileFile(slot)
    return file.exists ? file.text() : null
  },
  write: async (slot, text) => {
    await profileFile(slot).write(text)
  },
  size: async (slot) => {
    const file = profileFile(slot)
    return file.exists ? file.size : null
  },
})
/** Saves the profile, and the rows of the threads that changed; `rowsOf` gives them as they are to be saved. */
export function writeLocal<T extends { id: string; items?: readonly unknown[] }>(
  value: { chats: readonly T[] },
  rowsOf: (chat: T) => readonly unknown[],
  options?: { replaceBackups?: boolean },
): Promise<void> {
  // Freeze the snapshot at enqueue time; the store keeps changing while disk I/O is pending. A thread's rows are kept
  // as the array they were, which is never changed in place, and become text as their file is written.
  let snapshot: string
  let plan: ReturnType<typeof copies.plan<T>> | undefined
  try {
    // A browser keeps no conversation: it may be someone else's computer, its storage is small, and the host has it all.
    if (Platform.OS === 'web') snapshot = JSON.stringify({ ...value, chats: [] })
    else {
      plan = copies.plan(value.chats, rowsOf)
      snapshot = JSON.stringify({ ...value, chats: plan.chats })
    }
  } catch (error) {
    return Promise.reject(error)
  }
  const run = pendingWrite.then(async () => {
    if (!plan) {
      localStorage.setItem(key, snapshot)
      return
    }
    const save = async () => {
      await commitProfile(snapshot)
      if (options?.replaceBackups) await commitProfile(snapshot)
    }
    await copies.commit(plan, save, options?.replaceBackups)
  })
  // A failed save is reported to its caller and must not poison later retries.
  pendingWrite = run.catch(() => {})
  return run
}

const pageFolder = () => new Directory(Paths.document, `${key}.pages`)
const pageFile = (thread: string) => new File(pageFolder(), `${encodeURIComponent(thread)}.json`)
const pageFiles = () =>
  Platform.OS === 'web' || !pageFolder().exists
    ? []
    : pageFolder()
        .list()
        .filter((entry): entry is File => entry instanceof File)
/**
 * The newest turns of a thread as the app last held them, with where they stand, beside the profile and as protected as
 * it. They are only what its host gives again, so one that cannot be read is no loss. A browser keeps none.
 */
export async function readPageCopy(thread: string): Promise<SavedPage | null> {
  if (Platform.OS === 'web') return null
  try {
    const file = pageFile(thread)
    return file.exists ? readSavedPage(await file.text()) : null
  } catch {
    return null
  }
}
/** Writes one thread's page on its own, and keeps no more than `most` of them. */
export async function writePageCopy(thread: string, page: SavedPage, most: number): Promise<void> {
  if (Platform.OS === 'web') return
  pageFolder().create({ intermediates: true, idempotent: true })
  await pageFile(thread).write(JSON.stringify(page))
  const files = pageFiles()
  if (files.length <= most) return
  const age = (file: File) => file.modificationTime ?? 0
  for (const file of files.sort((a, b) => age(b) - age(a)).slice(most)) file.delete()
}
/** Removes the pages of threads `kept` does not name. */
export function dropPageCopies(kept: (thread: string) => boolean): void {
  for (const file of pageFiles()) if (!kept(decodeURIComponent(file.name.replace(/\.json$/, '')))) file.delete()
}

const TOKEN = 'ramu.token.'
const tokenKey = (id: string) => `${TOKEN}${id}`
export async function readToken(id: string): Promise<string | null> {
  return Platform.OS === 'web' ? localStorage.getItem(tokenKey(id)) : SecureStore.getItemAsync(tokenKey(id))
}
export async function saveToken(id: string, token: string) {
  if (Platform.OS === 'web') localStorage.setItem(tokenKey(id), token)
  else
    await SecureStore.setItemAsync(tokenKey(id), token, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    })
}
const renewedKey = (id: string) => `ramu.renewed.${id}`
/** When this phone last rotated its token for a host; absent means never. */
export async function readRenewedAt(id: string): Promise<number | null> {
  const value =
    Platform.OS === 'web' ? localStorage.getItem(renewedKey(id)) : await SecureStore.getItemAsync(renewedKey(id))
  return value && Number.isFinite(Number(value)) ? Number(value) : null
}
export async function saveRenewedAt(id: string, at: number) {
  if (Platform.OS === 'web') localStorage.setItem(renewedKey(id), String(at))
  else await SecureStore.setItemAsync(renewedKey(id), String(at))
}
const boundKey = (id: string) => `ramu.keyBound.${id}`
/** Whether a host bound this phone's token to its device key at the last renewal. */
export async function readKeyBound(id: string): Promise<boolean> {
  return (
    (Platform.OS === 'web' ? localStorage.getItem(boundKey(id)) : await SecureStore.getItemAsync(boundKey(id))) === '1'
  )
}
export async function saveKeyBound(id: string, bound: boolean) {
  if (Platform.OS === 'web') {
    if (bound) localStorage.setItem(boundKey(id), '1')
    else localStorage.removeItem(boundKey(id))
  } else if (bound) await SecureStore.setItemAsync(boundKey(id), '1')
  else await SecureStore.deleteItemAsync(boundKey(id))
}
export async function deleteToken(id: string) {
  if (Platform.OS === 'web') {
    localStorage.removeItem(tokenKey(id))
    localStorage.removeItem(renewedKey(id))
    localStorage.removeItem(boundKey(id))
  } else {
    await SecureStore.deleteItemAsync(tokenKey(id))
    await SecureStore.deleteItemAsync(renewedKey(id))
    await SecureStore.deleteItemAsync(boundKey(id))
  }
}
const visitKey = 'ramu.mobile.last-visit'
/** When the app was last left, for "since your last visit" in Needs you. */
export function readLastVisit(): number {
  try {
    const value = Platform.OS === 'web' ? localStorage.getItem(visitKey) : new File(Paths.document, visitKey).textSync()
    return Number(value) || 0
  } catch {
    return 0
  }
}
export function saveLastVisit(at: number) {
  try {
    if (Platform.OS === 'web') localStorage.setItem(visitKey, String(at))
    else new File(Paths.document, visitKey).writeSync(String(at))
  } catch {
    // Losing the marker only means Needs you counts a few more threads as finished since the last visit.
  }
}

const failuresKey = 'ramu.mobile.failures-seen'
/** Failures this phone has opened, each with the activity time it was seen at. */
export function readFailuresSeen(): Record<string, number> {
  try {
    const value =
      Platform.OS === 'web' ? localStorage.getItem(failuresKey) : new File(Paths.document, failuresKey).textSync()
    return value ? (JSON.parse(value) as Record<string, number>) : {}
  } catch {
    return {}
  }
}
export function saveFailuresSeen(seen: Record<string, number>) {
  try {
    const text = JSON.stringify(seen)
    if (Platform.OS === 'web') localStorage.setItem(failuresKey, text)
    else new File(Paths.document, failuresKey).writeSync(text)
  } catch {
    // Losing the marks only means a failure already opened shows in Needs you again.
  }
}

const statesKey = 'ramu.mobile.states-seen'
/** The finished states (a merged pull request, a thread marked done) this phone has shown or closed. */
export function readStatesSeen(): string[] {
  try {
    const value =
      Platform.OS === 'web' ? localStorage.getItem(statesKey) : new File(Paths.document, statesKey).textSync()
    const seen: unknown = value ? JSON.parse(value) : []
    return Array.isArray(seen) ? seen.filter((entry): entry is string => typeof entry === 'string') : []
  } catch {
    return []
  }
}
export function saveStatesSeen(seen: readonly string[]) {
  try {
    const text = JSON.stringify(seen)
    if (Platform.OS === 'web') localStorage.setItem(statesKey, text)
    else new File(Paths.document, statesKey).writeSync(text)
  } catch {
    // Losing the marks only means a finished state is said once more.
  }
}

const accountNamesKey = 'ramu.mobile.account-names'
/**
 * Whether account names show: `''` for the global setting, else a place with an eye toggle of its own. Undefined when
 * never chosen (or forgotten), so the place follows the global setting and that one its default.
 */
export function readAccountNames(place: string): boolean | undefined {
  const value = readSmall(place ? `${accountNamesKey}.${place}` : accountNamesKey)
  return value === 'shown' ? true : value === 'hidden' ? false : undefined
}
export function saveAccountNames(place: string, shown: boolean | undefined) {
  try {
    writeSmall(
      place ? `${accountNamesKey}.${place}` : accountNamesKey,
      shown === undefined ? '' : shown ? 'shown' : 'hidden',
    )
  } catch {
    // Not remembering it only means the choice is back to its default next time.
  }
}

const customizeHostKey = 'ramu.mobile.customize-host'
/** The host last chosen in Customize on this phone. */
export const readCustomizeHost = (): string | undefined => readSmall(customizeHostKey) || undefined
export function saveCustomizeHost(host: string) {
  try {
    writeSmall(customizeHostKey, host)
  } catch {
    // Customize opens on the browsing host then.
  }
}
const logWrapKey = 'ramu.mobile.log-wrap'
/** Whether logs wrap long lines on this phone; they scroll sideways until asked to. */
export function readLogWrap(): boolean {
  return readSmall(logWrapKey) === 'on'
}
export function saveLogWrap(wrap: boolean) {
  try {
    writeSmall(logWrapKey, wrap ? 'on' : 'off')
  } catch {
    // The choice still applies until the app closes.
  }
}

const usageSharingKey = 'ramu.mobile.usage-sharing'
/** This phone's anonymous usage sharing (`usageSharingModel.ts`), as saved text; null when never set. */
export function readUsageSharing(): string | null {
  return readSmall(usageSharingKey)
}
export function saveUsageSharing(text: string) {
  try {
    writeSmall(usageSharingKey, text)
  } catch {
    // Not saving it leaves sharing as it was; an install id that is not kept is made again next time.
  }
}

const lastPlaceKey = 'ramu-last-place'
/** The tab or thread on screen when the app last left it, for Open Ramu on: Where you left off. */
export const readLastPlace = () => readSmall(lastPlaceKey)
export function saveLastPlace(path: string) {
  try {
    writeSmall(lastPlaceKey, path)
  } catch {
    // Not kept, the app opens where it did before; nothing else depends on it.
  }
}

const inMemory = new Map<string, string>()
/**
 * A separate, bounded content cache; never rewrites account/draft storage. A browser may be someone else's computer, so
 * there it lasts only as long as the page.
 */
export const contentStorage = {
  getItem(key: string): string | null {
    try {
      return Platform.OS === 'web'
        ? (inMemory.get(key) ?? null)
        : new File(/\.states$/.test(key) ? Paths.document : Paths.cache, encodeURIComponent(key)).textSync()
    } catch {
      return null
    }
  },
  setItem(key: string, value: string) {
    if (Platform.OS === 'web') inMemory.set(key, value)
    else new File(/\.states$/.test(key) ? Paths.document : Paths.cache, encodeURIComponent(key)).writeSync(value)
  },
}
const crashesKey = 'ramu.mobile.crashes'
/** Crashes caught before they reached a host, as stored text; `problemReports.ts` reads and sends them. */
export const readPendingCrashesText = () => readSmall(crashesKey)
export const savePendingCrashesText = (text: string) => writeSmall(crashesKey, text)
