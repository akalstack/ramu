/**
 * The kept-theme library shared by a person's devices through their account. The library is sealed with the backup key
 * every device of theirs holds, in a slot whose id is derived from that key, so the service sees neither the themes
 * nor which slot holds them. Each device keeps choosing its own active theme; only the library travels.
 *
 * Pictures travel beside it, each sealed in small parts under their own derived slots, up to a size where syncing stays
 * cheap. A device without a picture shows the theme's colors and the built-in icons until the picture arrives.
 */
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'
import type { BackupSlotInfo } from './account'
import { open, pictureId, seal, toBase64, type Random } from './accountCrypto'
import { parseTheme, themeAssets, type RamuTheme } from './theme'

/** What a synced theme slot's label opens to, so restore lists can leave theme slots out. */
export const THEME_SYNC_LABEL = 'ramu:themes'
/** Themes kept in the shared library, as on each device. */
export const SYNCED_THEMES_MAX = 20
/** Removals remembered, so a theme removed on one device is not brought back by another. */
const REMOVALS_MAX = 200
/** One sealed part of a picture: well inside the service's limit for a sealed slot. */
export const PICTURE_PART_BYTES = 180 * 1024
/** The largest picture synced; larger ones travel in an exported theme package. */
export const SYNCED_PICTURE_MAX_BYTES = 2 * 1024 * 1024

export interface SyncedLibrary {
  /** Kept themes with when each was last kept or renamed, newest first. */
  themes: { theme: RamuTheme; at: number }[]
  /** Themes removed, with when. */
  removed: { id: string; at: number }[]
  /** Synced pictures: how many parts each has. */
  pictures: Record<string, { parts: number }>
}

export const EMPTY_LIBRARY: SyncedLibrary = { themes: [], removed: [], pictures: {} }

const derive = (key: Uint8Array, info: string) => bytesToHex(hkdf(sha256, key, undefined, utf8ToBytes(info), 16))

/** The slot holding the library, the same on every device with this key. */
export const librarySlot = (key: Uint8Array) => derive(key, 'ramu-themes:1')
/** The slot holding one part of a picture. */
export const pictureSlot = (key: Uint8Array, id: string, part: number) =>
  derive(key, `ramu-theme-picture:1:${id}:${part}`)

/**
 * Combines two copies of the library: every theme either has, the newer copy of each, without those removed after they
 * were last kept. Merging is order-independent, so devices that sync in any order end up with the same library.
 */
export function mergeLibraries(a: SyncedLibrary, b: SyncedLibrary): SyncedLibrary {
  const removed = new Map<string, number>()
  for (const entry of [...a.removed, ...b.removed])
    removed.set(entry.id, Math.max(removed.get(entry.id) ?? 0, entry.at))
  const themes = new Map<string, { theme: RamuTheme; at: number }>()
  for (const entry of [...a.themes, ...b.themes]) {
    const held = themes.get(entry.theme.id)
    // Equal times keep the copy whose text sorts first, so both sides pick the same one.
    if (
      !held ||
      entry.at > held.at ||
      (entry.at === held.at && JSON.stringify(entry.theme) < JSON.stringify(held.theme))
    )
      themes.set(entry.theme.id, entry)
  }
  const kept = [...themes.values()]
    .filter((entry) => (removed.get(entry.theme.id) ?? -1) < entry.at)
    .sort((x, y) => y.at - x.at || x.theme.id.localeCompare(y.theme.id))
    .slice(0, SYNCED_THEMES_MAX)
  const used = new Set(kept.flatMap((entry) => themeAssets(entry.theme)))
  const pictures: SyncedLibrary['pictures'] = {}
  for (const [id, info] of [...Object.entries(a.pictures), ...Object.entries(b.pictures)])
    if (used.has(id)) pictures[id] = info
  return {
    themes: kept,
    removed: [...removed.entries()]
      .filter(([id, at]) => !kept.some((entry) => entry.theme.id === id && entry.at > at))
      .map(([id, at]) => ({ id, at }))
      .sort((x, y) => y.at - x.at)
      .slice(0, REMOVALS_MAX),
    pictures,
  }
}

/** Reads a library opened from the account, keeping only valid themes and well-formed entries. */
export function readLibrary(value: unknown): SyncedLibrary {
  if (!value || typeof value !== 'object') return EMPTY_LIBRARY
  const raw = value as Record<string, unknown>
  const time = (at: unknown) => (typeof at === 'number' && Number.isFinite(at) && at >= 0 ? at : null)
  const themes = (Array.isArray(raw.themes) ? raw.themes : []).flatMap((entry) => {
    const at = time((entry as { at?: unknown })?.at)
    const parsed = parseTheme((entry as { theme?: unknown })?.theme)
    return at !== null && parsed.ok ? [{ theme: parsed.theme, at }] : []
  })
  const removed = (Array.isArray(raw.removed) ? raw.removed : []).flatMap((entry) => {
    const { id, at } = (entry ?? {}) as { id?: unknown; at?: unknown }
    return typeof id === 'string' && id.length <= 120 && time(at) !== null ? [{ id, at: time(at)! }] : []
  })
  const pictures: SyncedLibrary['pictures'] = {}
  for (const [id, info] of Object.entries((raw.pictures ?? {}) as Record<string, unknown>)) {
    const parts = (info as { parts?: unknown })?.parts
    if (/^[0-9a-f]{64}$/.test(id) && Number.isInteger(parts) && (parts as number) > 0 && (parts as number) <= 12)
      pictures[id] = { parts: parts as number }
  }
  return mergeLibraries({ themes, removed, pictures }, EMPTY_LIBRARY)
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export const sealLibrary = (key: Uint8Array, library: SyncedLibrary, random: Random) =>
  seal(key, encoder.encode(JSON.stringify(library)), random, librarySlot(key))

export function openLibrary(key: Uint8Array, sealed: Uint8Array): SyncedLibrary {
  return readLibrary(JSON.parse(decoder.decode(open(key, sealed, librarySlot(key)).plaintext)))
}

/** The label every theme slot carries, sealed like a backup's name. */
export const sealSyncLabel = (key: Uint8Array, slot: string, random: Random) =>
  seal(key, encoder.encode(THEME_SYNC_LABEL), random, `${slot}:label`)

/** A picture's bytes cut into sealed parts, each for its own slot. */
export function sealPicture(
  key: Uint8Array,
  id: string,
  bytes: Uint8Array,
  random: Random,
): { slot: string; sealed: Uint8Array }[] {
  const parts: { slot: string; sealed: Uint8Array }[] = []
  for (let at = 0, part = 0; at < bytes.length; at += PICTURE_PART_BYTES, part++) {
    const slot = pictureSlot(key, id, part)
    parts.push({ slot, sealed: seal(key, bytes.subarray(at, at + PICTURE_PART_BYTES), random, slot) })
  }
  return parts
}

/** Joins a picture's opened parts; null when they do not make the picture its id names. */
export function openPicture(key: Uint8Array, id: string, sealed: Uint8Array[]): Uint8Array | null {
  const parts = sealed.map((part, index) => open(key, part, pictureSlot(key, id, index)).plaintext)
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let at = 0
  for (const part of parts) {
    bytes.set(part, at)
    at += part.length
  }
  return pictureId(bytes) === id ? bytes : null
}

/** How a device reaches its account's sealed slots. */
export interface SlotTransport {
  list(): Promise<BackupSlotInfo[]>
  get(slot: string, version: string): Promise<Uint8Array>
  put(slot: string, sealed: Uint8Array, label: Uint8Array): Promise<void>
}

/**
 * One round of sync: the account's library merged with this device's, this device's pictures the account lacks
 * uploaded, and the pictures this device lacks downloaded. Returns the merged library to keep here, with the pictures
 * that arrived. The library is written back only when it changed, so idle devices make no uploads.
 */
export async function syncThemeLibrary(
  transport: SlotTransport,
  key: Uint8Array,
  random: Random,
  local: SyncedLibrary,
  pictures: {
    /** Whether this device has a picture. */
    has: (id: string) => boolean
    /** This device's copy of a picture to upload, or null when it is not at hand. */
    bytes: (id: string) => Uint8Array | null
  },
): Promise<{ library: SyncedLibrary; arrived: Record<string, Uint8Array> }> {
  const slots = new Map((await transport.list()).map((entry) => [entry.slot, entry.versions[0]?.id]))
  const slot = librarySlot(key)
  const version = slots.get(slot)
  const remote = version ? openLibrary(key, await transport.get(slot, version)) : EMPTY_LIBRARY
  const merged = mergeLibraries(local, remote)

  for (const id of new Set(merged.themes.flatMap((entry) => themeAssets(entry.theme)))) {
    if (merged.pictures[id]) continue
    const bytes = pictures.bytes(id)
    if (!bytes || bytes.length > SYNCED_PICTURE_MAX_BYTES) continue
    const parts = sealPicture(key, id, bytes, random)
    for (const part of parts) await transport.put(part.slot, part.sealed, sealSyncLabel(key, part.slot, random))
    merged.pictures[id] = { parts: parts.length }
  }
  if (!version || JSON.stringify(merged) !== JSON.stringify(remote))
    await transport.put(slot, sealLibrary(key, merged, random), sealSyncLabel(key, slot, random))

  const arrived: Record<string, Uint8Array> = {}
  for (const [id, { parts }] of Object.entries(merged.pictures)) {
    if (pictures.has(id)) continue
    try {
      const sealed: Uint8Array[] = []
      for (let part = 0; part < parts; part++) {
        const partVersion = slots.get(pictureSlot(key, id, part))
        if (!partVersion) throw new Error('missing part')
        sealed.push(await transport.get(pictureSlot(key, id, part), partVersion))
      }
      const bytes = openPicture(key, id, sealed)
      if (bytes) arrived[id] = bytes
    } catch {
      // A picture still uploading from another device, or damaged, arrives on a later round or not at all.
    }
  }
  return { library: merged, arrived }
}

/** Whether a backup slot is a synced theme slot rather than a device's settings backup. */
export function isThemeSyncSlot(key: Uint8Array, slot: string, label: Uint8Array): boolean {
  try {
    return decoder.decode(open(key, label, `${slot}:label`).plaintext) === THEME_SYNC_LABEL
  } catch {
    return false
  }
}

/** A synced picture as a data URL, its type read from its first bytes; null when it is not a picture Ramu draws. */
export function pictureDataUrl(bytes: Uint8Array): string | null {
  const starts = (...values: number[]) => values.every((value, index) => bytes[index] === value)
  const head = decoder.decode(bytes.subarray(0, 512))
  const type = starts(0x89, 0x50, 0x4e, 0x47)
    ? 'image/png'
    : starts(0xff, 0xd8, 0xff)
      ? 'image/jpeg'
      : starts(0x47, 0x49, 0x46, 0x38)
        ? 'image/gif'
        : starts(0x52, 0x49, 0x46, 0x46) && decoder.decode(bytes.subarray(8, 12)) === 'WEBP'
          ? 'image/webp'
          : /<svg[\s>]/.test(head)
            ? 'image/svg+xml'
            : null
  if (!type) return null
  return `data:${type};base64,${toBase64(bytes)}`
}
