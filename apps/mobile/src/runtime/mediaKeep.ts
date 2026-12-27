import { Directory, File, Paths } from 'expo-file-system'
import { pictureId } from '@ramu/shared/accountCrypto'
import { mediaTypeOfName } from '@ramu/shared/mediaFile'
import type { MediaChunk } from '@ramu/shared/types'
import { copyInParts, FileChangedError, stopped } from './mediaCopy'
import type { CopyOf } from './mediaSource'
import { openShareSheet } from './shareSheet'

// Each copy has a folder of its own under `ramu-media`, named after the file it is of, that file's size and when it was
// last changed, and holding the file under its own name (the share sheet shows it). Until the last byte is written the
// folder's name ends in `.part`, so a copy that was cut off never passes for a whole one, not even after a restart.

/** The kept copies together stay under this; the ones opened longest ago go first. */
export const KEPT_BYTES = 500 * 1024 * 1024

const PART = '.part'

interface Entry {
  directory: Directory
  owner: string
  /** The size and the time of change of the file it is of. */
  stamp: string
  size: number
  partial: boolean
}

/** When a copy was last opened while the app runs; before that, the time it was made stands in. */
const opened = new Map<string, number>()
const busy = new Map<string, Promise<void>>()
let made = 0

const safeName = (name: string) => name.replace(/[^\w.-]+/g, '_').slice(-100) || 'file'
const ownerOf = (id: string) => pictureId(new TextEncoder().encode(id)).slice(0, 32)
/** A stamp nothing else gets, for a file whose host does not say when it changed: its copy is never used again. */
const once = (size: number) => `${size}.once-${Date.now().toString(36)}-${++made}`

const root = () => {
  const directory = new Directory(Paths.cache, 'ramu-media')
  if (!directory.exists) directory.create({ idempotent: true })
  return directory
}

function entries(): Entry[] {
  return root()
    .list()
    .flatMap((directory) => {
      // Loose files are copies an earlier version of the app kept, whole or not.
      if (directory instanceof File) {
        directory.delete()
        return []
      }
      const partial = directory.name.endsWith(PART)
      const [owner = '', size = '', ...rest] = directory.name.slice(0, partial ? -PART.length : undefined).split('.')
      return [{ directory, owner, stamp: [size, ...rest].join('.'), size: Number(size) || 0, partial }]
    })
}

/** Runs one copy of a file at a time: two at once wrote to, and removed, the same file. */
async function inTurn<T>(owner: string, run: () => Promise<T>): Promise<T> {
  const before = busy.get(owner) ?? Promise.resolve()
  const work = before.then(run)
  const done = work.then(
    () => {},
    () => {},
  )
  busy.set(owner, done)
  try {
    return await work
  } finally {
    if (busy.get(owner) === done) busy.delete(owner)
  }
}

/** Removes the copies opened longest ago until `size` more bytes fit, never one being made. */
function makeRoom(size: number) {
  const kept = entries()
    .filter((entry) => !busy.has(entry.owner))
    .map((entry) => ({ ...entry, at: opened.get(entry.owner) ?? entry.directory.info().modificationTime ?? 0 }))
    .sort((a, b) => a.at - b.at)
  let total = kept.reduce((sum, entry) => sum + entry.size, size)
  for (const { directory, size: freed } of kept) {
    if (total <= KEPT_BYTES) return
    directory.delete()
    total -= freed
  }
}

/** Gives a finished copy its final name, which is what makes it count, and returns the file's address. */
function finish(part: Directory, owner: string, stamp: string, name: string): string {
  const whole = new Directory(root(), `${owner}.${stamp}`)
  if (whole.exists) whole.delete()
  part.rename(`${owner}.${stamp}`)
  opened.set(owner, Date.now())
  return new File(whole, safeName(name)).uri
}

/** A copy of the file that is all there: the system may have cleared it, or part of it, since it was made. */
function wholeCopy(kept: Entry[], name: string) {
  const entry = kept.find((each) => !each.partial)
  const file = entry && new File(entry.directory, safeName(name))
  return entry && file?.exists && file.size === entry.size ? { ...entry, uri: file.uri } : undefined
}

/**
 * Brings a host file to this phone's storage in parts and returns its address there, for a player, a viewer or the
 * share sheet to open. A copy made earlier is opened at once while the file on the host is still the one it was made
 * from. A copy that was left or cut off carries on from the bytes already here the next time the file is opened.
 */
export async function keepMedia({
  name,
  copyOf,
  read,
  onProgress,
  signal,
}: {
  name: string
  copyOf: CopyOf
  read: (offset: number) => Promise<MediaChunk>
  onProgress?: (copied: number, size: number) => void
  signal?: AbortSignal
}): Promise<string> {
  const owner = ownerOf(copyOf.id)
  let refused: unknown
  const ask = (offset: number) =>
    read(offset).catch((error: unknown) => {
      refused = error
      throw error
    })
  return inTurn(owner, async () => {
    try {
      if (signal?.aborted) throw stopped()
      const kept = entries().filter((entry) => entry.owner === owner)
      const whole = wholeCopy(kept, name)
      const open = (uri: string) => {
        opened.set(owner, Date.now())
        return uri
      }
      if (whole && copyOf.fixed) return open(whole.uri)
      const begun = whole ? undefined : kept.find((entry) => entry.partial)
      const begunFile = begun && new File(begun.directory, safeName(name))
      let from = whole?.size ?? (begunFile?.exists ? begunFile.size : 0)
      let first: MediaChunk | undefined = await ask(from)
      const known = copyOf.fixed || first.modifiedAt !== undefined
      const stamp = known ? `${first.size}.${copyOf.fixed ? 0 : first.modifiedAt}` : once(first.size)
      if (whole?.stamp === stamp) return open(whole.uri)
      const size = first.size
      if (begun?.stamp !== stamp || from > size) {
        if (from) first = undefined
        from = 0
      }
      for (const old of kept) if (from === 0 || old !== begun) old.directory.delete()
      if (signal?.aborted) throw stopped()
      makeRoom(size)
      const part = new Directory(root(), `${owner}.${stamp}${PART}`)
      if (!part.exists) part.create()
      const file = new File(part, safeName(name))
      if (!file.exists) file.create()
      if (from < size || size === 0) {
        const handle = file.open()
        try {
          handle.offset = from
          await copyInParts({ read: ask, append: (bytes) => handle.writeBytes(bytes), onProgress, signal, from, first })
        } catch (error) {
          handle.close()
          // Parts of a file that has changed, or cannot be told to have, are of no use to the next copy.
          if (!known || error instanceof FileChangedError) part.delete()
          throw error
        }
        handle.close()
      }
      // Every byte was handed over, yet they are not here: the system cleared the folder meanwhile.
      if (!file.exists || file.size !== size) throw new Error('The copy is not whole.')
      return finish(part, owner, stamp, name)
    } catch (error) {
      if (error === refused || error instanceof FileChangedError || signal?.aborted) throw error
      throw notKept(error)
    }
  })
}

/** This phone could not write the file, or not download it; its own words name functions, not what to do. */
const notKept = (cause: unknown) =>
  new Error('This file could not be copied to this device. Check the connection and the free space, then try again.', {
    cause,
  })

/** Keeps a file that arrives whole, written by `write` into the file it is given. */
function keepWhole(name: string, copyOf: CopyOf, write: (file: File) => Promise<unknown>): Promise<string> {
  const owner = ownerOf(copyOf.id)
  return inTurn(owner, async () => {
    for (const old of entries()) if (old.owner === owner) old.directory.delete()
    const part = new Directory(root(), `${owner}.${once(0)}${PART}`)
    part.create()
    const file = new File(part, safeName(name))
    try {
      await write(file)
    } catch (error) {
      part.delete()
      throw notKept(error)
    }
    const size = file.size
    makeRoom(size)
    return finish(part, owner, copyOf.fixed ? `${size}.0` : once(size), name)
  })
}

/** A file a host before the part-by-part calls could only hand over as a `data:` address, written out as a kept file. */
export const keepDataUrl = (name: string, copyOf: CopyOf, dataUrl: string): Promise<string> =>
  keepWhole(name, copyOf, async (file) => {
    file.create()
    await file.write(dataUrl.slice(dataUrl.indexOf(',') + 1), { encoding: 'base64' })
  })

/** A single-file address, downloaded to a kept file: how a host without the part-by-part calls hands over a file. */
export const keepDownload = (name: string, copyOf: CopyOf, url: string): Promise<string> =>
  keepWhole(name, copyOf, (file) => File.downloadFileAsync(url, file, { idempotent: true }))

/** Whether a copy is still there: the system clears an app's cache when the phone runs low on space. */
export const stillKept = (uri: string): boolean => new File(uri).exists

/** Opens the system share sheet on a kept file, which also offers Save to Files, Photos and the other apps. */
export function shareMedia(uri: string, name: string): Promise<boolean> {
  const mimeType = mediaTypeOfName(name) ?? undefined
  return openShareSheet(uri, { dialogTitle: name, ...(mimeType ? { mimeType } : {}) })
}
