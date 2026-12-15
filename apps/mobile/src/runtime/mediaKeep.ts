import { Directory, File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { mediaTypeOfName } from '@ramu/shared/mediaFile'
import type { MediaChunk } from '@ramu/shared/types'
import { copyInParts } from './mediaCopy'

/** The copies kept for opening; the oldest go first once there are more than this. */
const KEPT = 6

const folder = () => {
  const directory = new Directory(Paths.cache, 'ramu-media')
  if (!directory.exists) directory.create({ idempotent: true })
  return directory
}

const safeName = (name: string) => name.replace(/[^\w.-]+/g, '_').slice(-100) || 'file'

/**
 * Brings a host file to this phone's storage in parts and returns its address there, for a player, a viewer or the
 * share sheet to open. A copy made earlier under the same `key` of the same size is used as it is; a file that may
 * change on the host passes a `key` that changes with it, or none to copy it every time.
 */
export async function keepMedia({
  name,
  key,
  read,
  onProgress,
  signal,
}: {
  name: string
  key?: string
  read: (offset: number) => Promise<MediaChunk>
  onProgress?: (copied: number, size: number) => void
  signal?: AbortSignal
}): Promise<string> {
  const directory = folder()
  const file = new File(directory, `${key ?? 'file'}-${safeName(name)}`)
  if (key && file.exists) {
    const first = await read(0)
    if (file.size === first.size && first.size > 0) return file.uri
  }
  prune(directory, file)
  if (file.exists) file.delete()
  file.create()
  const handle = file.open()
  try {
    await copyInParts({ read, append: (bytes) => handle.writeBytes(bytes), onProgress, signal })
  } catch (error) {
    handle.close()
    file.delete()
    throw error
  }
  handle.close()
  return file.uri
}

/** Removes the oldest kept copies so the folder holds at most `KEPT`, never the one about to be written. */
function prune(directory: Directory, except: File) {
  const files = directory
    .list()
    .filter((entry): entry is File => entry instanceof File && entry.uri !== except.uri)
    .sort((a, b) => (a.info().modificationTime ?? 0) - (b.info().modificationTime ?? 0))
  for (const old of files.slice(0, Math.max(0, files.length - (KEPT - 1)))) old.delete()
}

/** Opens the system share sheet on a kept file, which also offers Save to Files, Photos and the other apps. */
export async function shareMedia(uri: string, name: string): Promise<boolean> {
  if (!(await Sharing.isAvailableAsync())) return false
  const mimeType = mediaTypeOfName(name) ?? undefined
  await Sharing.shareAsync(uri, { dialogTitle: name, ...(mimeType ? { mimeType } : {}) })
  return true
}

/** A file a host before the part-by-part calls could only hand over as a `data:` address, written out as a kept file. */
export async function keepDataUrl(name: string, dataUrl: string): Promise<string> {
  const file = new File(folder(), `data-${safeName(name)}`)
  if (file.exists) file.delete()
  file.create()
  await file.write(dataUrl.slice(dataUrl.indexOf(',') + 1), { encoding: 'base64' })
  return file.uri
}

/** A single-file address, downloaded to a kept file: how a host without the part-by-part calls hands over a file. */
export async function keepDownload(name: string, url: string): Promise<string> {
  const file = new File(folder(), `download-${safeName(name)}`)
  if (file.exists) file.delete()
  return (await File.downloadFileAsync(url, file, { idempotent: true })).uri
}
